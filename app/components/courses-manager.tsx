"use client";

import { useState, type FormEvent } from "react";
import { GUIDE_KINDS, GUIDE_LABELS, MAX_UPLOAD_MB, type CourseInfo, type GuideKind, type UnitInfo } from "@/lib/course-types";
import { AlertIcon, ChevronIcon, ClipboardIcon, FileIcon, PlusIcon, SpinnerIcon, UploadIcon, XIcon } from "./icons";
import { api, btnGhost, btnIcon, btnPrimary, btnPrimarySmall, btnSecondary, card, glassBar, inputBase } from "./ui";
import { Modal, UnitDetails } from "./unit-modal";
import { ProgressBar, uploadAssessment, type UploadProgress } from "./upload-progress";

type CoursesResponse = { courses: CourseInfo[]; id?: string };

export function CoursesManager({ initialCourses }: { initialCourses: CourseInfo[] }) {
  const [courses, setCourses] = useState(initialCourses);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = courses.find((c) => c.id === openId);

  const onCreated = (res: CoursesResponse) => {
    setCourses(res.courses);
    setCreating(false);
    if (res.id) setOpenId(res.id); // go straight to adding units
  };

  async function deleteCourse(course: CourseInfo) {
    if (!confirm(`Delete ${course.name} and all its units and uploaded assessments?`)) return;
    setError(null);
    try {
      const res = await api<CoursesResponse>(`/api/courses/${course.id}`, { method: "DELETE" }, `Deleting ${course.name}`);
      setCourses(res.courses);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the course.");
    }
  }

  // First visit: one centred task, nothing else on the page.
  if (courses.length === 0) {
    return (
      <main className="flex-1">
        <div className="mx-auto w-full max-w-[980px] px-6 pb-24 pt-20 text-center">
          <h1 className="font-display text-[48px] font-semibold leading-[1.07] tracking-[-0.01em] sm:text-[56px]">
            Create your first course
          </h1>
          <p className="mx-auto mt-4 max-w-[36rem] text-[21px] leading-[1.38] text-ink-2">
            Add the course, then its units, then upload each unit’s assessment.
          </p>
          <div className={`mx-auto mt-12 max-w-[480px] p-8 text-left ${card}`}>
            <NewCourseForm onCreated={onCreated} />
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1">
      {/* Frosted sub-nav: the page scrolls underneath it. */}
      <div className={`sticky top-14 z-30 md:top-0 ${glassBar}`}>
        <div className="mx-auto flex h-[52px] max-w-[1440px] items-center gap-3 px-6 lg:px-8">
          <h1 className="text-[21px] font-semibold leading-[1.19]">Courses</h1>
          <span className="text-[14px] text-ink-3">
            {courses.length} {courses.length === 1 ? "course" : "courses"}
          </span>
          <button
            type="button"
            className={`${btnPrimarySmall} ml-auto`}
            onClick={() => setCreating(true)}
          >
            <PlusIcon />
            New course
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1440px] px-6 lg:px-8 pb-24 pt-8">
        {error && (
          <p role="alert" className="mb-6 flex items-start gap-2 text-[14px] text-negative">
            <AlertIcon className="mt-0.5 shrink-0" />
            {error}
          </p>
        )}

        <div className={`overflow-hidden ${card}`}>
          {/* Column headings */}
          <div className="hidden grid-cols-[1fr_110px_150px_176px] gap-4 border-b border-line px-6 py-3 text-[12px] font-semibold text-ink-3 md:grid">
            <span>Course</span>
            <span>Units</span>
            <span>Assessments</span>
            <span className="sr-only">Actions</span>
          </div>

          {/* One row per course. */}
          <ul className="divide-y divide-line">
            {courses.map((c) => {
              const ready = c.units.filter((u) => u.assessment).length;
              return (
                <li key={c.id}>
                  <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-6 py-4 md:grid-cols-[1fr_110px_150px_176px]">
                    <div className="min-w-0">
                      <div className="text-[12px] text-ink-3">{c.code}</div>
                      <div className="text-[17px] font-semibold leading-[1.24]">{c.name}</div>
                    </div>
                    <span className="hidden text-[17px] tabular-nums md:block">
                      {c.units.length} {c.units.length === 1 ? "unit" : "units"}
                    </span>
                    <span
                      className={`hidden text-[14px] tabular-nums md:block ${
                        c.units.length > 0 && ready === c.units.length ? "text-positive" : "text-ink-3"
                      }`}
                    >
                      {c.units.length === 0 ? "—" : `${ready} of ${c.units.length} uploaded`}
                    </span>
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" className={btnSecondary} onClick={() => setOpenId(c.id)}>
                        Manage units
                      </button>
                      <button
                        type="button"
                        className={btnIcon}
                        aria-label={`Delete ${c.name}`}
                        title="Delete course"
                        onClick={() => void deleteCourse(c)}
                      >
                        <XIcon />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {creating && (
        <Modal size="sm" eyebrow="Courses" title="New course" onClose={() => setCreating(false)}>
          <NewCourseForm onCreated={onCreated} />
        </Modal>
      )}
      {open && (
        <CourseUnitsModal key={open.id} course={open} onChange={setCourses} onClose={() => setOpenId(null)} />
      )}
    </main>
  );
}

function NewCourseForm({ onCreated }: { onCreated: (res: CoursesResponse) => void }) {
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
        }, "Creating course"),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the course.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <label className="block">
        <span className="mb-2 block text-[14px] font-semibold text-ink">Course code</span>
        <input
          className={inputBase}
          placeholder="CHC33021"
          value={code}
          maxLength={30}
          onChange={(e) => setCode(e.target.value)}
          data-autofocus
        />
      </label>
      <label className="block">
        <span className="mb-2 block text-[14px] font-semibold text-ink">Course name</span>
        <input
          className={inputBase}
          placeholder="Certificate III in Individual Support"
          value={name}
          maxLength={150}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="flex items-start gap-2 text-[14px] text-negative">
          <AlertIcon className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
      <div className="flex justify-end pt-2">
        <button type="submit" className={btnPrimary} disabled={busy || !code.trim() || !name.trim()}>
          {busy && <SpinnerIcon />}
          Create course
        </button>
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
  // Upload progress per unit id; a unit is uploading while it has an entry here.
  const [uploading, setUploading] = useState<Record<string, UploadProgress>>({});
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
    setUnitError(unit.id, null);
    try {
      const courses = await uploadAssessment(`/api/courses/${course.id}/units/${unit.id}/assessment`, file, (p) =>
        setUploading((prev) => ({ ...prev, [unit.id]: p })),
      );
      onChange(courses);
    } catch (err) {
      setUnitError(unit.id, err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading((prev) => {
        const next = { ...prev };
        delete next[unit.id];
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
            progress={uploading[detail.id]}
            error={errors[detail.id]}
            onUpload={(file) => upload(detail, file)}
            onSaved={onChange}
          />
        </div>
      ) : (
        <div>
          <p className="mb-4 text-[12px] tabular-nums text-ink-3">
            {course.units.length} {course.units.length === 1 ? "unit" : "units"} · {ready} with an assessment
          </p>

          {listError && (
            <p role="alert" className="mb-3 flex items-start gap-2 text-[14px] text-negative">
              <AlertIcon className="mt-0.5 shrink-0" />
              {listError}
            </p>
          )}

          <div className="overflow-hidden rounded-[18px] border border-line">
            {course.units.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="text-[17px] font-semibold">No units yet</p>
                <p className="mt-1 text-[14px] text-ink-3">Add the first unit below.</p>
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {course.units.map((unit, i) => (
                  <UnitRow
                    key={unit.id}
                    index={i}
                    unit={unit}
                    courseId={course.id}
                    onChange={onChange}
                    progress={uploading[unit.id]}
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
              }, "Adding units").then((res) => onChange(res.courses))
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
  courseId,
  onChange,
  progress,
  error,
  onUpload,
  onView,
  onDelete,
}: {
  index: number;
  unit: UnitInfo;
  courseId: string;
  onChange: (courses: CourseInfo[]) => void;
  progress?: UploadProgress;
  error?: string;
  onUpload: (file: File) => void;
  onView: () => void;
  onDelete: () => void;
}) {
  const a = unit.assessment;

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="w-14 shrink-0 text-[14px] font-semibold text-ink-2">Unit {index + 1}</span>
        <button type="button" onClick={onView} className="group min-w-[180px] flex-1 rounded-[6px] text-left">
          <div className="text-[12px] text-ink-3">{unit.code}</div>
          <div className="text-[14px] text-ink underline-offset-2 group-hover:text-accent group-hover:underline">
            {unit.title}
          </div>
        </button>

        <div className="flex items-center gap-2">
          {progress ? (
            <div className="w-[300px]">
              <ProgressBar progress={progress} />
            </div>
          ) : a ? (
            <>
              <span className="flex items-center gap-1.5 text-[12px] tabular-nums text-positive" title={a.fileName}>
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
        <p role="alert" className="mt-2 flex items-start gap-2 pl-[72px] text-[14px] text-negative">
          <AlertIcon className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 pl-[72px]">
        {GUIDE_KINDS.map((kind) => (
          <GuideControl key={kind} courseId={courseId} unit={unit} kind={kind} onChange={onChange} />
        ))}
      </div>
    </li>
  );
}

/** Upload, replace or remove one of a unit's guides. Answers take about 45% of their points from the guides. */
function GuideControl({
  courseId,
  unit,
  kind,
  onChange,
}: {
  courseId: string;
  unit: UnitInfo;
  kind: GuideKind;
  onChange: (courses: CourseInfo[]) => void;
}) {
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const guide = unit.guides?.[kind];
  const label = GUIDE_LABELS[kind];
  const url = `/api/courses/${courseId}/units/${unit.id}/guides/${kind}`;

  async function upload(file: File) {
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError(`This file is larger than ${MAX_UPLOAD_MB} MB.`);
      return;
    }
    setError(null);
    setProgress({ percent: 0, label: "Uploading 0%" });
    try {
      onChange(await uploadAssessment(url, file, setProgress));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setProgress(null);
    }
  }

  async function remove() {
    if (!confirm(`Remove the ${label.toLowerCase()} for ${unit.code}?`)) return;
    setError(null);
    setRemoving(true);
    try {
      onChange((await api<CoursesResponse>(url, { method: "DELETE" })).courses);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the guide.");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="min-w-[240px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] font-semibold text-ink-2">{label}</span>
        {progress ? (
          <div className="w-[260px]">
            <ProgressBar progress={progress} />
          </div>
        ) : guide ? (
          <>
            <span className="flex max-w-[200px] items-center gap-1.5 truncate text-[12px] text-positive" title={guide.fileName}>
              <FileIcon width={14} height={14} className="shrink-0" />
              <span className="truncate">{guide.fileName}</span>
            </span>
            <UploadLabel label="Replace" onUpload={upload} quiet ariaLabel={`Replace ${label.toLowerCase()}, ${unit.code}`} />
            <button type="button" className={btnGhost} onClick={remove} disabled={removing} aria-label={`Remove ${label.toLowerCase()}, ${unit.code}`}>
              {removing && <SpinnerIcon />}
              Remove
            </button>
          </>
        ) : (
          <UploadLabel label="Upload" onUpload={upload} quiet ariaLabel={`Upload ${label.toLowerCase()}, ${unit.code}`} />
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 flex items-start gap-2 text-[12px] text-negative">
          <AlertIcon className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

function UploadLabel({
  label,
  onUpload,
  quiet,
  ariaLabel,
}: {
  label: string;
  onUpload: (file: File) => void;
  quiet?: boolean;
  ariaLabel?: string;
}) {
  return (
    <label
      className={`${quiet ? btnGhost : btnSecondary} cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent`}
    >
      <input
        type="file"
        accept=".pdf,.docx,.txt,.md"
        className="sr-only"
        aria-label={ariaLabel}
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
    <section aria-labelledby="add-unit" className="mt-8 border-t border-line pt-6">
      <h3 id="add-unit" className="text-[17px] font-semibold">
        Add a unit
      </h3>
      <p className="mt-1 text-[14px] text-ink-3">
        After adding it, upload the unit’s assessment. It is read once for its student details and questions.
      </p>

      {pasteOpen ? (
        <div className="mt-4">
          <label className="block">
            <span className="mb-2 block text-[14px] font-semibold">One unit per line: code, then title</span>
            <textarea
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"CHCDIV001 Work with diverse people\nCHCCCS031 Provide individualised support"}
              className="w-full rounded-[11px] border border-line-strong bg-card px-4 py-3 text-[17px] leading-[1.47] placeholder:text-ink-3 focus:border-accent-hover focus:outline-none"
            />
          </label>
          {!pasteValid && pasteText.trim() && (
            <p className="mt-2 text-[14px] text-negative">Each line needs a code and a title</p>
          )}
          <div className="mt-4 flex items-center justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setPasteOpen(false)}>
              Add one unit instead
            </button>
            <button
              type="button"
              className={btnPrimary}
              disabled={busy || !pasteValid}
              onClick={() =>
                void add(parsed as { code: string; title: string }[], () => {
                  setPasteText("");
                  setPasteOpen(false);
                })
              }
            >
              {busy && <SpinnerIcon />}
              Add {pasteValid ? parsed.length : ""} units
            </button>
          </div>
        </div>
      ) : (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add([{ code, title }], () => {
              setCode("");
              setTitle("");
            });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
            <label className="block">
              <span className="mb-2 block text-[14px] font-semibold">Unit code</span>
              <input
                className={inputBase}
                placeholder="CHCDIV001"
                value={code}
                maxLength={30}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-[14px] font-semibold">Unit title</span>
              <input
                className={inputBase}
                placeholder="Work with diverse people"
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
          </div>
          <div className="mt-4 flex items-center justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setPasteOpen(true)}>
              <ClipboardIcon />
              Paste a list instead
            </button>
            <button type="submit" className={btnPrimary} disabled={busy || !code.trim() || !title.trim()}>
              {busy ? <SpinnerIcon /> : <PlusIcon />}
              Add unit
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 text-[14px] text-negative">
          <AlertIcon className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
    </section>
  );
}
