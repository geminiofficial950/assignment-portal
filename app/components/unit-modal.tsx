"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import type { CourseInfo, UnitInfo } from "@/lib/course-types";
import { AlertIcon, FileIcon, SpinnerIcon, UploadIcon, XIcon } from "./icons";
import { api, btnIcon, btnPrimary, btnSecondary, inputBase } from "./ui";

/** A modal popup. Opens on mount; Esc, the close button or a click outside closes it. */
export function Modal({
  eyebrow,
  title,
  onClose,
  children,
}: {
  eyebrow: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close(); // click on the backdrop
      }}
      aria-labelledby="modal-title"
      className="m-auto max-h-[85vh] w-[min(820px,calc(100vw-32px))] overflow-hidden rounded-[16px] border border-line bg-card p-0 text-ink shadow-[0_8px_24px_rgba(0,0,0,0.12)] backdrop:bg-ink/30"
    >
      <div className="flex max-h-[85vh] flex-col">
        <div className="flex items-start gap-3 border-b border-line px-6 py-4">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[12px] text-ink-3">{eyebrow}</div>
            <h2 id="modal-title" className="mt-0.5 text-[18px] font-medium leading-7">
              {title}
            </h2>
          </div>
          <button
            type="button"
            className={btnIcon}
            aria-label="Close"
            onClick={(e) => e.currentTarget.closest("dialog")?.close()}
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
  busy,
  error,
  onUpload,
  onSaved,
}: {
  course: CourseInfo;
  unit: UnitInfo;
  busy: boolean;
  error?: string;
  onUpload: (file: File) => void;
  onSaved: (courses: CourseInfo[]) => void;
}) {
  const a = unit.assessment;
  const answered = a ? a.questions.filter((q) => unit.answers[q.id]?.trim()).length : 0;

  return (
    <div className="space-y-8">
          <DetailsForm key={`${unit.code}|${unit.title}`} course={course} unit={unit} onSaved={onSaved} />

          <section aria-labelledby="unit-assessment">
            <h3 id="unit-assessment" className="mb-3 text-[14px] font-medium">
              Assessment
            </h3>
            <div className="flex items-center gap-3 rounded-[10px] border border-line bg-page px-3 py-3">
              {busy ? (
                <span className="flex items-center gap-2 text-[13px] text-ink-2">
                  <SpinnerIcon className="text-accent" />
                  Scanning for fields and questions
                </span>
              ) : a ? (
                <>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-card text-ink-2 shadow-[0_1px_2px_rgba(0,0,0,0.05)]">
                    <FileIcon />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium" title={a.fileName}>
                      {a.fileName}
                    </div>
                    <div className="font-mono text-[12px] tabular-nums text-ink-3">
                      Uploaded {new Date(a.uploadedAt).toLocaleDateString("en-GB")} · {a.chars.toLocaleString("en-US")}{" "}
                      characters{a.truncated ? " · first part only" : ""}
                    </div>
                  </div>
                  <UploadButton label="Replace" onUpload={onUpload} />
                </>
              ) : (
                <>
                  <span className="flex-1 text-[13px] text-ink-3">No assessment uploaded yet</span>
                  <UploadButton label="Upload assessment" onUpload={onUpload} />
                </>
              )}
            </div>
            {a?.summary && <p className="mt-2 text-[13px] leading-5 text-ink-2">{a.summary}</p>}
            {error && (
              <p role="alert" className="mt-2 flex items-start gap-2 text-[13px] text-negative">
                <AlertIcon className="mt-0.5 shrink-0" />
                {error}
              </p>
            )}
          </section>

          {a && (
            <section aria-labelledby="unit-fields">
              <h3 id="unit-fields" className="mb-3 text-[14px] font-medium">
                Student details it asks for
              </h3>
              <div className="flex flex-wrap gap-2">
                {a.fields.map((f) => (
                  <span key={f.id} className="inline-flex h-7 items-center rounded-[6px] border border-line bg-page px-2.5 text-[13px]">
                    {f.label}
                  </span>
                ))}
              </div>
            </section>
          )}

          {a && (
            <section aria-labelledby="unit-questions">
              <div className="mb-3 flex items-baseline gap-2">
                <h3 id="unit-questions" className="text-[14px] font-medium">
                  Questions
                </h3>
                <span className="font-mono text-[12px] tabular-nums text-ink-3">
                  {a.questions.length} · {answered} answered
                </span>
              </div>
              {a.questions.length === 0 ? (
                <p className="text-[13px] text-ink-3">No separate questions were found in this assessment</p>
              ) : (
                <ol className="divide-y divide-line rounded-[10px] border border-line">
                  {a.questions.map((q) => {
                    const answer = unit.answers[q.id]?.trim();
                    return (
                      <li key={q.id} className="flex gap-3 px-3 py-3">
                        <span className="mt-0.5 min-w-10 font-mono text-[12px] tabular-nums text-accent">{q.number}</span>
                        <div className="min-w-0 flex-1">
                          <p className="whitespace-pre-wrap text-[14px] leading-6">{q.text}</p>
                          {answer ? (
                            <p className="mt-2 whitespace-pre-wrap rounded-[8px] bg-page px-3 py-2 text-[13px] leading-5 text-ink-2">
                              {answer}
                            </p>
                          ) : (
                            <p className="mt-1 text-[12px] text-ink-3">Not answered yet</p>
                          )}
                        </div>
                      </li>
                    );
                  })}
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
      });
      onSaved(res.courses);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-labelledby="unit-details">
      <h3 id="unit-details" className="mb-3 text-[14px] font-medium">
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
          className={`${btnPrimary} h-9 text-[13px]`}
          disabled={busy || !changed || !code.trim() || !title.trim()}
        >
          {busy && <SpinnerIcon />}
          Save
        </button>
      </div>
      {error && <p className="mt-2 text-[13px] text-negative">{error}</p>}
    </form>
  );
}
