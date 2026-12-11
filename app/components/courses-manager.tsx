"use client";

import { useState, type FormEvent } from "react";
import { MAX_UPLOAD_MB, type CourseInfo, type UnitInfo } from "@/lib/course-types";
import { AlertIcon, ChevronIcon, ClipboardIcon, FileIcon, PlusIcon, SpinnerIcon, UploadIcon, XIcon } from "./icons";
import { api, btnGhost, btnIcon, btnPrimary, btnSecondary, Hint, inputBase } from "./ui";
import { Modal, UnitDetails } from "./unit-modal";

type CoursesResponse = { courses: CourseInfo[]; id?: string };

export function CoursesManager({ initialCourses }: { initialCourses: CourseInfo[] }) {
  const [courses, setCourses] = useState(initialCourses);
  const [creating, setCreating] = useState(initialCourses.length === 0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = courses.find((c) => c.id === openId);

  async function deleteCourse(course: CourseInfo) {
    if (!confirm(`Delete ${course.name} and all its units and uploaded assessments?`)) return;
    setError(null);
    try {
      const res = await api<CoursesResponse>(`/api/courses/${course.id}`, { method: "DELETE" });
      setCourses(res.courses);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the course.");
    }
  }

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-page">
      <div className="mx-auto w-full max-w-[1120px] px-6 py-8 sm:px-8">
        <div className="flex items-center gap-3">
          <h1 className="text-[24px] font-medium leading-8">Courses</h1>
          <span className="font-mono text-[12px] tabular-nums text-ink-3">{courses.length}</span>
          <button
            type="button"
            className={`${btnPrimary} ml-auto h-9 text-[13px]`}
            onClick={() => setCreating((c) => !c)}
            aria-expanded={creating}
          >
            <PlusIcon />
            New course
          </button>
        </div>

        {creating && (
          <NewCourseForm
            onCreated={(res) => {
              setCourses(res.courses);
              setCreating(false);
              if (res.id) setOpenId(res.id);
            }}
            onCancel={courses.length ? () => setCreating(false) : undefined}
          />
        )}

        {error && (
          <p role="alert" className="mt-4 flex items-start gap-2 text-[13px] text-negative">
            <AlertIcon className="mt-0.5 shrink-0" />
            {error}
          </p>
        )}

        {courses.length === 0 && !creating ? (
          <div className="mt-8">
            <Hint>No course yet. Create one, add its units, then upload each unit’s assessment</Hint>
          </div>
        ) : (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {courses.map((c) => {
              const ready = c.units.filter((u) => u.assessment).length;
              return (
                <li key={c.id} className="flex flex-col rounded-[12px] border border-line bg-card p-5">
                  <div className="font-mono text-[12px] text-ink-3">{c.code}</div>
                  <h2 className="mt-1 text-[17px] font-medium leading-6">{c.name}</h2>
                  <p className="mt-2 font-mono text-[12px] tabular-nums text-ink-3">
                    {c.units.length} {c.units.length === 1 ? "unit" : "units"} · {ready} with an assessment
                  </p>
                  <div className="mt-5 flex items-center gap-2 pt-1">
                    <button type="button" className={`${btnSecondary} flex-1`} onClick={() => setOpenId(c.id)}>
                      View units
                    </button>
                    <button type="button" className={btnGhost} onClick={() => void deleteCourse(c)}>
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {open && (
        <CourseUnitsModal key={open.id} course={open} onChange={setCourses} onClose={() => setOpenId(null)} />
      )}
    </main>
  );
}

function NewCourseForm({
  onCreated,
  onCancel,
}: {
  onCreated: (res: CoursesResponse) => void;
  onCancel?: () => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCreated(
        await api<CoursesResponse>("/api/courses", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, name }),
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the course.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rise mt-4 max-w-[560px] space-y-2 rounded-[12px] border border-line bg-card p-4">
      <input
        className={inputBase}
        aria-label="Course code"
        placeholder="Course code, e.g. CHC33021"
        value={code}
        maxLength={30}
        onChange={(e) => setCode(e.target.value)}
        autoFocus
      />
      <input
        className={inputBase}
        aria-label="Course name"
        placeholder="Course name"
        value={name}
        maxLength={150}
        onChange={(e) => setName(e.target.value)}
      />
      {error && <p className="text-[13px] text-negative">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={`${btnPrimary} h-9 flex-1 text-[13px]`} disabled={busy || !code.trim() || !name.trim()}>
          {busy && <SpinnerIcon />}
          Create course
        </button>
        {onCancel && (
          <button type="button" className={btnSecondary} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/** Popup listing a course's units (Unit 1, Unit 2, …) with an upload button on each. */
function CourseUnitsModal({
  course,
  onChange,
  onClose,
}: {
  course: CourseInfo;
  onChange: (courses: CourseInfo[]) => void;
  onClose: () => void;
}) {
  const [uploading, setUploading] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [listError, setListError] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = course.units.find((u) => u.id === detailId);
  const detailIndex = course.units.findIndex((u) => u.id === detailId);
  const ready = course.units.filter((u) => u.assessment).length;

  const setUnitError = (unitId: string, message: string | null) =>
    setErrors((prev) => {
      const next = { ...prev };
      if (message) next[unitId] = message;
      else delete next[unitId];
      return next;
    });

  async function upload(unit: UnitInfo, file: File) {
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setUnitError(unit.id, `This file is larger than ${MAX_UPLOAD_MB} MB. Save it without images or as a smaller PDF, then upload it again.`);
      return;
    }
    setUploading((prev) => new Set(prev).add(unit.id));
    setUnitError(unit.id, null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api<CoursesResponse>(`/api/courses/${course.id}/units/${unit.id}/assessment`, {
        method: "POST",
        body: form,
      });
      onChange(res.courses);
    } catch (err) {
      setUnitError(unit.id, err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading((prev) => {
        const next = new Set(prev);
        next.delete(unit.id);
        return next;
      });
    }
  }

  async function run(action: () => Promise<CoursesResponse>) {
    setListError(null);
    try {
      onChange((await action()).courses);
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Something went wrong.");
    }
  }

  return (
    <Modal
      eyebrow={detail ? `${course.code} / Unit ${detailIndex + 1}` : course.code}
      title={detail ? `${detail.code} · ${detail.title}` : course.name}
      onClose={onClose}
    >
      {detail ? (
        <div>
          <button type="button" className={`${btnGhost} -ml-2 mb-4`} onClick={() => setDetailId(null)}>
            <ChevronIcon className="rotate-90 text-ink-3" />
            All units
          </button>
          <UnitDetails
            course={course}
            unit={detail}
            busy={uploading.has(detail.id)}
            error={errors[detail.id]}
            onUpload={(file) => upload(detail, file)}
            onSaved={onChange}
          />
        </div>
      ) : (
        <div>
          <p className="mb-4 font-mono text-[12px] tabular-nums text-ink-3">
            {course.units.length} {course.units.length === 1 ? "unit" : "units"} · {ready} with an assessment
          </p>

          {listError && (
            <p role="alert" className="mb-3 flex items-start gap-2 text-[13px] text-negative">
              <AlertIcon className="mt-0.5 shrink-0" />
              {listError}
            </p>
          )}

          <div className="overflow-hidden rounded-[12px] border border-line">
            {course.units.length === 0 ? (
              <div className="px-5 py-8 text-center text-[14px] text-ink-3">No units yet. Add them below</div>
            ) : (
              <ul className="divide-y divide-line">
                {course.units.map((unit, i) => (
                  <UnitRow
                    key={unit.id}
                    index={i}
                    unit={unit}
                    busy={uploading.has(unit.id)}
                    error={errors[unit.id]}
                    onUpload={(file) => upload(unit, file)}
                    onView={() => setDetailId(unit.id)}
                    onDelete={() => {
                      if (confirm(`Delete Unit ${i + 1} (${unit.code})?`)) {
                        void run(() => api(`/api/courses/${course.id}/units/${unit.id}`, { method: "DELETE" }));
                      }
                    }}
                  />
                ))}
              </ul>
            )}
          </div>

          <AddUnits
            onAdd={(units) =>
              api<CoursesResponse>(`/api/courses/${course.id}/units`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ units }),
              }).then((res) => onChange(res.courses))
            }
          />
        </div>
      )}
    </Modal>
  );
}

function UnitRow({
  index,
  unit,
  busy,
  error,
  onUpload,
  onView,
  onDelete,
}: {
  index: number;
  unit: UnitInfo;
  busy: boolean;
  error?: string;
  onUpload: (file: File) => void;
  onView: () => void;
  onDelete: () => void;
}) {
  const a = unit.assessment;

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="w-14 shrink-0 text-[13px] font-medium text-ink-2">Unit {index + 1}</span>
        <button type="button" onClick={onView} className="group min-w-[180px] flex-1 rounded-[6px] text-left">
          <div className="font-mono text-[12px] text-ink-3">{unit.code}</div>
          <div className="text-[14px] text-ink underline-offset-2 group-hover:text-accent group-hover:underline">
            {unit.title}
          </div>
        </button>

        <div className="flex items-center gap-2">
          {busy ? (
            <span className="flex items-center gap-2 text-[13px] text-ink-2">
              <SpinnerIcon className="text-accent" />
              Scanning
            </span>
          ) : a ? (
            <>
              <span className="flex items-center gap-1.5 font-mono text-[12px] tabular-nums text-positive" title={a.fileName}>
                <FileIcon width={14} height={14} />
                {a.questions.length} questions
              </span>
              <UploadLabel label="Replace" onUpload={onUpload} quiet />
            </>
          ) : (
            <UploadLabel label="Upload" onUpload={onUpload} />
          )}
          <button type="button" className={btnGhost} onClick={onView}>
            Details
          </button>
          <button type="button" className={btnIcon} onClick={onDelete} aria-label={`Delete unit ${index + 1}`}>
            <XIcon width={14} height={14} />
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 flex items-start gap-2 pl-[72px] text-[13px] text-negative">
          <AlertIcon className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
    </li>
  );
}

function UploadLabel({ label, onUpload, quiet }: { label: string; onUpload: (file: File) => void; quiet?: boolean }) {
  return (
    <label
      className={`${quiet ? btnGhost : btnSecondary} cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent`}
    >
      <input
        type="file"
        accept=".pdf,.docx,.txt,.md"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUpload(file);
          e.target.value = "";
        }}
      />
      {!quiet && <UploadIcon className="text-ink-3" />}
      {label}
    </label>
  );
}

function AddUnits({ onAdd }: { onAdd: (units: { code: string; title: string }[]) => Promise<void> }) {
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(units: { code: string; title: string }[], reset: () => void) {
    setBusy(true);
    setError(null);
    try {
      await onAdd(units);
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the units.");
    } finally {
      setBusy(false);
    }
  }

  // "CHCDIV001 Work with diverse people", "CHCDIV001<TAB>Work…" or "CHCDIV001 - Work…"
  const parsed = pasteText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(\S+)\s*(?:\t|[-–:|]\s*|\s)\s*(.+)$/);
      return m ? { code: m[1], title: m[2].trim() } : null;
    });
  const pasteValid = parsed.length > 0 && parsed.every(Boolean);

  return (
    <div className="mt-4">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add([{ code, title }], () => {
            setCode("");
            setTitle("");
          });
        }}
      >
        <div className="w-[180px] shrink-0">
          <input
            className={inputBase}
            aria-label="Unit code"
            placeholder="Unit code"
            value={code}
            maxLength={30}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <div className="min-w-[220px] flex-1">
          <input
            className={inputBase}
            aria-label="Unit title"
            placeholder="Unit title"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <button type="submit" className={`${btnPrimary} h-9 text-[13px]`} disabled={busy || !code.trim() || !title.trim()}>
          <PlusIcon />
          Add unit
        </button>
        <button type="button" className={btnGhost} aria-expanded={pasteOpen} onClick={() => setPasteOpen((o) => !o)}>
          <ClipboardIcon className="text-ink-3" />
          Paste list
        </button>
      </form>

      {pasteOpen && (
        <div className="rise mt-3 rounded-[10px] border border-line bg-card p-3">
          <label htmlFor="paste-units" className="text-[13px] font-medium">
            One unit per line: code, then title
          </label>
          <textarea
            id="paste-units"
            rows={5}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={"CHCDIV001 Work with diverse people\nCHCCCS031 Provide individualised support"}
            className="mt-2 w-full rounded-[8px] border border-line-strong bg-page p-2.5 font-mono text-[12px] leading-5 placeholder:text-ink-3/60 focus:border-accent focus:outline-none"
          />
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              className={`${btnPrimary} h-9 text-[13px]`}
              disabled={busy || !pasteValid}
              onClick={() =>
                void add(parsed as { code: string; title: string }[], () => {
                  setPasteText("");
                  setPasteOpen(false);
                })
              }
            >
              Add {pasteValid ? parsed.length : ""} units
            </button>
            {!pasteValid && pasteText.trim() && (
              <span className="text-[12px] text-ink-3">Each line needs a code and a title</span>
            )}
          </div>
        </div>
      )}

      {error && <p className="mt-2 text-[13px] text-negative">{error}</p>}
      {!error && <div className="mt-6"><Hint>Upload one assessment per unit. It is scanned once for its student fields and questions</Hint></div>}
    </div>
  );
}
