"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import type { CourseInfo, UnitInfo } from "@/lib/course-types";
import { AlertIcon, FileIcon, SpinnerIcon, UploadIcon, XIcon } from "./icons";
import { ProgressBar, type UploadProgress } from "./upload-progress";
import { api, btnIcon, btnPrimary, btnSecondary, inputBase } from "./ui";

/** A modal popup. Opens on mount; Esc, the close button or a click outside closes it. */
export function Modal({
  size = "lg",
  eyebrow,
  title,
  onClose,
  canClose,
  children,
}: {
  eyebrow: string;
  /** "sm" for short forms, default for lists and documents. */
  size?: "sm" | "lg";
  title: string;
  onClose: () => void;
  /** Asked before closing (Esc, close button, click outside); return false to keep the popup open. */
  canClose?: () => boolean;
  children: ReactNode;
}) {
  const tryClose = (dialog: HTMLDialogElement | null | undefined) => {
    if (dialog && (!canClose || canClose())) dialog.close();
  };
  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) {
          el.showModal();
          // Put the cursor in the field marked for it, instead of on the Close button.
          el.querySelector<HTMLElement>("[data-autofocus]")?.focus();
        }
      }}
      onClose={onClose}
      onCancel={(e) => {
        // Esc: ask first instead of closing straight away.
        e.preventDefault();
        tryClose(e.currentTarget);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) tryClose(e.currentTarget); // click on the backdrop
      }}
      aria-labelledby="modal-title"
      className={`modal m-auto max-h-[85vh] ${size === "sm" ? "w-[min(520px,calc(100vw-32px))]" : "w-[min(820px,calc(100vw-32px))]"} overflow-hidden rounded-[18px] border border-black/[0.06] bg-white/80 p-0 text-ink backdrop-blur-2xl backdrop-saturate-[1.8]`}
    >
      <div className="flex max-h-[85vh] flex-col">
        <div className="flex items-start gap-3 border-b border-line px-6 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] text-ink-3">{eyebrow}</div>
            <h2 id="modal-title" className="mt-0.5 text-[18px] font-semibold leading-7">
              {title}
            </h2>
          </div>
          <button
            type="button"
            className={btnIcon}
            aria-label="Close"
            onClick={(e) => tryClose(e.currentTarget.closest("dialog"))}
          >
            <XIcon />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-6">{children}</div>
      </div>
    </dialog>
  );
}

/** Everything about one unit: rename it, its assessment, its fields and its questions. */
export function UnitDetails({
  course,
  unit,
  progress,
  error,
  onUpload,
  onSaved,
}: {
  course: CourseInfo;
  unit: UnitInfo;
  progress?: UploadProgress;
  error?: string;
  onUpload: (file: File) => void;
  onSaved: (courses: CourseInfo[]) => void;
}) {
  const a = unit.assessment;

  return (
    <div className="space-y-8">
          <DetailsForm key={`${unit.code}|${unit.title}`} course={course} unit={unit} onSaved={onSaved} />

          <section aria-labelledby="unit-assessment">
            <h3 id="unit-assessment" className="mb-3 text-[14px] font-semibold">
              Assessment
            </h3>
            <div className="flex items-center gap-3 rounded-[18px] border border-line bg-pearl px-3 py-3">
              {progress ? (
                <ProgressBar progress={progress} />
              ) : a ? (
                <>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-card text-ink-2">
                    <FileIcon />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold" title={a.fileName}>
                      {a.fileName}
                    </div>
                    <div className="text-[12px] tabular-nums text-ink-3">
                      Uploaded {new Date(a.uploadedAt).toLocaleDateString("en-GB")} · {a.chars.toLocaleString("en-US")}{" "}
                      characters{a.truncated ? " · first part only" : ""}
                    </div>
                  </div>
                  <UploadButton label="Replace" onUpload={onUpload} />
                </>
              ) : (
                <>
                  <span className="flex-1 text-[14px] text-ink-3">No assessment uploaded yet</span>
                  <UploadButton label="Upload assessment" onUpload={onUpload} />
                </>
              )}
            </div>
            {a?.summary && <p className="mt-2 text-[14px] leading-5 text-ink-2">{a.summary}</p>}
            {error && (
              <p role="alert" className="mt-2 flex items-start gap-2 text-[14px] text-negative">
                <AlertIcon className="mt-0.5 shrink-0" />
                {error}
              </p>
            )}
          </section>

          {a && <FieldsEditor course={course} unit={unit} onSaved={onSaved} />}

          {a && (
            <section aria-labelledby="unit-questions">
              <div className="mb-3 flex items-baseline gap-2">
                <h3 id="unit-questions" className="text-[14px] font-semibold">
                  Questions
                </h3>
                <span className="text-[12px] tabular-nums text-ink-3">{a.questions.length}</span>
              </div>
              {a.questions.length === 0 ? (
                <p className="text-[14px] text-ink-3">No separate questions were found in this assessment</p>
              ) : (
                <ol className="divide-y divide-line rounded-[18px] border border-line">
                  {a.questions.map((q) => (
                    <li key={q.id} className="flex flex-wrap gap-x-3 gap-y-1 px-3 py-3">
                      <span className="mt-0.5 w-28 shrink-0 break-words text-[12px] tabular-nums text-accent">{q.number}</span>
                      <p className="min-w-0 grow basis-64 whitespace-pre-wrap break-words text-[14px] leading-6">{q.text}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
    </div>
  );
}

function UploadButton({ label, onUpload }: { label: string; onUpload: (file: File) => void }) {
  return (
    <label className={`${btnSecondary} shrink-0 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent`}>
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
      <UploadIcon className="text-ink-3" />
      {label}
    </label>
  );
}

function DetailsForm({
  course,
  unit,
  onSaved,
}: {
  course: CourseInfo;
  unit: UnitInfo;
  onSaved: (courses: CourseInfo[]) => void;
}) {
  const [code, setCode] = useState(unit.code);
  const [title, setTitle] = useState(unit.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = code.trim() !== unit.code || title.trim() !== unit.title;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ courses: CourseInfo[] }>(`/api/courses/${course.id}/units/${unit.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, title }),
      }, "Saving unit");
      onSaved(res.courses);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-labelledby="unit-details">
      <h3 id="unit-details" className="mb-3 text-[14px] font-semibold">
        Details
      </h3>
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-[160px] shrink-0">
          <span className="mb-1 block text-[12px] text-ink-3">Unit code</span>
          <input className={inputBase} value={code} maxLength={30} onChange={(e) => setCode(e.target.value)} />
        </label>
        <label className="min-w-[200px] flex-1">
          <span className="mb-1 block text-[12px] text-ink-3">Unit title</span>
          <input className={inputBase} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <button
          type="submit"
          className={`${btnPrimary} h-9 text-[14px]`}
          disabled={busy || !changed || !code.trim() || !title.trim()}
        >
          {busy && <SpinnerIcon />}
          Save
        </button>
      </div>
      {error && <p className="mt-2 text-[14px] text-negative">{error}</p>}
    </form>
  );
}

/** The student details a unit asks for: found by the scan, and the user can add or remove their own. */
function FieldsEditor({
  course,
  unit,
  onSaved,
}: {
  course: CourseInfo;
  unit: UnitInfo;
  onSaved: (courses: CourseInfo[]) => void;
}) {
  const fields = unit.assessment?.fields ?? [];
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(labels: string[]) {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ courses: CourseInfo[] }>(`/api/courses/${course.id}/units/${unit.id}/assessment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: labels }),
      }, "Saving student details");
      onSaved(res.courses);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the fields.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="unit-fields">
      <h3 id="unit-fields" className="mb-1 text-[14px] font-semibold">
        Student details it asks for
      </h3>
      <p className="mb-3 text-[12px] text-ink-3">These become the columns of the student table. Add your own or remove any.</p>
      <div className="flex flex-wrap items-center gap-2">
        {fields.map((f) => (
          <span key={f.id} className="inline-flex h-8 items-center gap-1 rounded-full border border-line bg-pearl pl-3 pr-1 text-[14px]">
            {f.label}
            <button
              type="button"
              aria-label={`Remove ${f.label}`}
              disabled={busy || fields.length <= 1}
              onClick={() => void save(fields.filter((x) => x.id !== f.id).map((x) => x.label))}
              className="inline-flex size-6 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-raised hover:text-ink disabled:opacity-40"
            >
              <XIcon width={12} height={12} />
            </button>
          </span>
        ))}
        <form
          className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-line-strong bg-card pl-3 pr-1"
          onSubmit={async (e) => {
            e.preventDefault();
            const text = label.trim();
            if (!text) return;
            if (await save([...fields.map((x) => x.label), text])) setLabel("");
          }}
        >
          <input
            aria-label="New field"
            placeholder="Add a field"
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
            className="w-32 bg-transparent text-[14px] placeholder:text-ink-3 focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Add field"
            disabled={busy || !label.trim()}
            className="inline-flex h-6 items-center rounded-full bg-accent px-2.5 text-[12px] text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
          >
            {busy ? <SpinnerIcon width={12} height={12} /> : "Add"}
          </button>
        </form>
      </div>
      {error && <p className="mt-2 text-[14px] text-negative">{error}</p>}
    </section>
  );
}
