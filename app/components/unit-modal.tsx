"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { CourseInfo, UnitInfo } from "@/lib/course-types";
import { AlertIcon, FileIcon, InfoIcon, SpinnerIcon, UploadIcon, XIcon } from "./icons";
import { isTrainerField } from "@/lib/trainer-types";
import { isMainStudentField } from "@/lib/fields";
import type { FieldOwner, StudentField } from "@/lib/types";
import { UploadCancelled, UploadStatus, useUpload } from "./upload-progress";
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
  onSaved,
}: {
  course: CourseInfo;
  unit: UnitInfo;
  onSaved: (courses: CourseInfo[]) => void;
}) {
  const a = unit.assessment;
  const { progress, error, cancelled, start, cancel } = useUpload(`/api/courses/${course.id}/units/${unit.id}/assessment`, onSaved);

  return (
    <div className="space-y-8">
          <DetailsForm key={`${unit.code}|${unit.title}`} course={course} unit={unit} onSaved={onSaved} />

          <section aria-labelledby="unit-assessment">
            <h3 id="unit-assessment" className="mb-3 text-[14px] font-semibold">
              Assessment
            </h3>
            <div className="flex items-center gap-3 rounded-[18px] border border-line bg-pearl px-3 py-3">
              {progress ? (
                <UploadStatus progress={progress} what={`assessment, ${unit.code}`} onCancel={cancel} />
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
                  <UploadButton label="Replace" onUpload={start} />
                </>
              ) : (
                <>
                  <span className="flex-1 text-[14px] text-ink-3">No assessment uploaded yet</span>
                  <UploadButton label="Upload assessment" onUpload={start} />
                </>
              )}
            </div>
            {cancelled && <UploadCancelled className="mt-2" />}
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

const GROUPS: { owner: FieldOwner; title: string; note: string }[] = [
  { owner: "student", title: "Student", note: "Columns of the student table. Each student needs every one." },
  { owner: "supervisor", title: "Workplace supervisor", note: "Optional columns of the student table." },
  { owner: "trainer", title: "Trainer or assessor", note: "Filled in from the trainer’s profile." },
  { owner: "task", title: "Inside tasks", note: "Blanks in the tasks’ own forms (case notes, reports), completed as part of the work." },
];

const ownerOf = (f: StudentField): FieldOwner => {
  const owner = f.owner ?? (isTrainerField(f) ? "trainer" : "student");
  // Same rule as the Write page: only real student details are student columns.
  return owner === "student" && !isMainStudentField(f) ? "task" : owner;
};

/** Every detail a unit asks for, by who fills it in: found by the scan, and the user can add or remove their own. */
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
  const [query, setQuery] = useState("");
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

  const q = query.trim().toLowerCase();
  const matches = (f: StudentField) =>
    !q ||
    [f.label, f.section ?? "", ...(f.source?.lines.map((l) => l.text) ?? [])].some((t) => t.toLowerCase().includes(q));
  const shown = fields.filter(matches);

  return (
    <section aria-labelledby="unit-fields">
      <div className="mb-1 flex flex-wrap items-baseline gap-2">
        <h3 id="unit-fields" className="text-[14px] font-semibold">
          Details to fill in
        </h3>
        <span className="text-[12px] tabular-nums text-ink-3">{fields.length}</span>
      </div>
      <p className="mb-3 text-[12px] text-ink-3">
        Every blank found in the document. Hover <InfoIcon width={12} height={12} className="inline align-[-1px]" /> to see the
        line it was taken from. Add your own or remove any.
      </p>

      <input
        type="search"
        aria-label="Search details"
        placeholder="Search details, e.g. supervisor"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className={`${inputBase} mb-3 h-9 text-[14px]`}
      />

      {q && shown.length === 0 && <p className="mb-3 text-[14px] text-ink-3">No detail matches “{query.trim()}”.</p>}

      <div className="space-y-4">
        {GROUPS.map((g) => {
          const items = shown.filter((f) => ownerOf(f) === g.owner);
          if (items.length === 0) return null;
          return (
            <div key={g.owner}>
              <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2">
                <h4 className="text-[12px] font-semibold text-ink-2">
                  {g.title} <span className="font-normal tabular-nums text-ink-3">{items.length}</span>
                </h4>
                <span className="text-[12px] text-ink-3">{g.note}</span>
              </div>
              <ul className="flex flex-wrap items-center gap-2">
                {items.map((f) => (
                  <li key={f.id} className="inline-flex h-8 items-center gap-0.5 rounded-full border border-line bg-pearl pl-3 pr-1 text-[14px]">
                    {f.label}
                    <SourceInfo field={f} />
                    <button
                      type="button"
                      aria-label={`Remove ${f.label}`}
                      disabled={busy || fields.length <= 1}
                      onClick={() => void save(fields.filter((x) => x.id !== f.id).map((x) => x.label))}
                      className="inline-flex size-6 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-raised hover:text-ink disabled:opacity-40"
                    >
                      <XIcon width={12} height={12} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <form
        className="mt-4 inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-line-strong bg-card pl-3 pr-1"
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
      {error && <p className="mt-2 text-[14px] text-negative">{error}</p>}
    </section>
  );
}

/**
 * The ⓘ next to a detail: on hover, focus or tap it shows the document line the detail was taken from,
 * with the lines around it, so it can be found in the original. Drawn as a popover, in the top layer,
 * so the popup's scrolling area does not cut it off.
 */
function SourceInfo({ field }: { field: StudentField }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const src = field.source;

  const show = () => {
    const b = button.current;
    const t = tip.current;
    if (!b || !t || typeof t.showPopover !== "function") return;
    if (!t.matches(":popover-open")) t.showPopover();
    const r = b.getBoundingClientRect();
    const w = t.offsetWidth;
    const h = t.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const below = r.bottom + 8 + h <= window.innerHeight;
    t.style.left = `${left}px`;
    t.style.top = `${below ? r.bottom + 8 : Math.max(8, r.top - 8 - h)}px`;
  };
  const hide = () => {
    const t = tip.current;
    if (t?.matches(":popover-open")) t.hidePopover();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={`Where ${field.label} was found`}
        aria-describedby={id}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={() => (tip.current?.matches(":popover-open") ? hide() : show())}
        className={`inline-flex size-6 items-center justify-center rounded-full transition-colors hover:bg-raised hover:text-ink ${src ? "text-accent" : "text-ink-3"}`}
      >
        <InfoIcon width={14} height={14} />
      </button>
      <div
        ref={tip}
        id={id}
        role="tooltip"
        popover="manual"
        className="pointer-events-none fixed m-0 w-[min(380px,calc(100vw-16px))] rounded-[12px] border border-line bg-white p-3 text-left text-[12px] leading-5 text-ink shadow-lg"
      >
        {src ? (
          <>
            <p className="font-semibold">
              Found at line {src.line}
              {field.section ? ` · ${field.section}` : ""}
            </p>
            <ol className="mt-1.5 rounded-[8px] bg-pearl px-2 py-1.5 font-mono text-[11px]">
              {src.lines.map((l) => (
                <li key={l.n} className={`flex gap-2 ${l.n === src.line ? "font-semibold text-ink" : "text-ink-3"}`}>
                  <span className="w-9 shrink-0 text-right tabular-nums">{l.n}</span>
                  <span className={`min-w-0 break-words ${l.n === src.line ? "bg-accent/15 px-0.5" : ""}`}>{l.text}</span>
                </li>
              ))}
            </ol>
            {src.also?.length ? <p className="mt-1.5 text-ink-3">Also on lines {src.also.join(", ")}.</p> : null}
            <p className="mt-1.5 text-ink-3">Search the document for the highlighted text to find it.</p>
          </>
        ) : (
          <p>
            Not found in the document text{field.section ? ` (${field.section})` : ""}. It was added by hand, or so every
            copy has it. Check the document, and remove it if it isn’t needed.
          </p>
        )}
      </div>
    </>
  );
}
