"use client";

import Link from "next/link";
import { useState } from "react";
import type { TrainerInfo } from "@/lib/trainer-types";
import type { StudentField } from "@/lib/types";
import { ENGLISH_LEVELS, type EnglishLevel } from "@/lib/writing-style";
import { AREA_NAMES, isStateCode, type StateCode } from "@/lib/state-laws";
import { AlertIcon, CheckIcon, ClipboardIcon, PenIcon, PlusIcon, SpinnerIcon, XIcon } from "../icons";
import { BriefModal } from "./brief-modal";
import { SignatureModal } from "./signature-modal";
import { btnGhost, btnIcon, btnPrimarySmall, btnSecondary, inputBase } from "../ui";
import { Modal } from "../unit-modal";
import { inputFor, kindNote, listItems } from "@/lib/fields";

export type Row = { id: string; values: Record<string, string> };
/** Progress of one student's copies across the selected units. */
export type RowProgress = { total: number; done: number; writing: number; failed: number };

export const MAX_ROWS = 100;
export const MAX_BRIEF = 1500;
/** Key in a row's values for that student's brief (not a document field). */
export const BRIEF_KEY = "__brief";
/** Keys in a row's values for that student's own English level and state (empty = same as all students). */
export const LEVEL_KEY = "__level";
export const STATE_KEY = "__state";
/** Key in a row's values for that student's own trainer: empty = the trainer for all students, NO_TRAINER = none. */
export const TRAINER_KEY = "__trainer";
export const NO_TRAINER = "none";

/** The trainer whose details go at the end of this student's copies, if any. */
export function trainerForRow(row: Row, trainers: TrainerInfo[], globalTrainerId: string): TrainerInfo | undefined {
  const own = row.values[TRAINER_KEY] ?? "";
  if (own === NO_TRAINER) return undefined;
  return trainers.find((t) => t.id === (own || globalTrainerId));
}

/** The brief for all students, with the default English level and state ("" = no state chosen). */
export type GlobalBrief = { text: string; level: EnglishLevel; state: StateCode | "" };

/** Whether a student has anything of their own: brief text, level or state. */
export const hasOwnBrief = (row: Row) => Boolean(row.values[BRIEF_KEY] || row.values[LEVEL_KEY] || row.values[STATE_KEY]);
let idCounter = 0;
export const newRow = (): Row => ({ id: `row-${++idCounter}`, values: {} });

/** A column is signed (drawn or uploaded image) instead of typed when its label is about a signature. */
export const isSignatureField = (f: StudentField) => /signature|\bsign(ed)?\b/i.test(f.label);

/**
 * The column heading. A plain "Signature" here is always the student's own (trainer fields come from
 * the trainer's profile and never appear as columns), so it says so.
 */
const columnLabel = (f: StudentField) =>
  isSignatureField(f) && !/student|learner|candidate/i.test(f.label)
      ? `Student ${f.label.charAt(0).toLowerCase()}${f.label.slice(1)}`
      : f.label;

/** Supervisor details and blanks inside tasks: filled in from the "More" popup, and never required. */
export const isOptionalField = (f: StudentField) => f.owner === "supervisor" || f.owner === "task";

/** A column gets a calendar picker when its label is about a date. */
export const isDateField = (f: StudentField) => /\bdate\b|\bdob\b/i.test(f.label);

/** Calendar value (YYYY-MM-DD) as written in the documents: DD/MM/YYYY. */
export function formatDate(value: string): string {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
}

/** Pasted dates like 01/02/2024 or 1-2-2024 (day first) become a calendar value. */
function toCalendarValue(text: string): string {
  const m = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

/** "Student Name" -> "Enter student name"; short forms like ID stay in capitals. */
const placeholderFor = (f: StudentField) =>
  `Enter ${f.label
    .split(/\s+/)
    .map((w) => (/^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase()))
    .join(" ")}`;
/** The student's name from a column whose label mentions a name, for popup titles. */
function rowName(row: Row, fields: StudentField[]): string {
  const f = fields.find((x) => /name/i.test(x.label) && !isSignatureField(x));
  return f ? (row.values[f.id] ?? "").trim() : "";
}

const cellInput =
  "h-9 w-full rounded-[8px] border border-transparent bg-transparent px-2 text-[14px] text-ink placeholder:text-ink-3/70 transition-colors hover:bg-raised focus:border-accent-hover focus:bg-card focus:outline-none";

export function StudentsTable({
  fields,
  moreFields,
  rows,
  setRows,
  progress,
  onOpen,
  globalBrief,
  setGlobalBrief,
  trainers,
  globalTrainerId,
  setGlobalTrainerId,
  disabled,
}: {
  fields: StudentField[];
  /** Optional details (supervisor, blanks inside tasks), filled in from each student's "More" popup. */
  moreFields: StudentField[];
  rows: Row[];
  setRows: (r: Row[] | ((prev: Row[]) => Row[])) => void;
  progress: Record<string, RowProgress>;
  onOpen: (rowId: string) => void;
  globalBrief: GlobalBrief;
  setGlobalBrief: (v: GlobalBrief) => void;
  trainers: TrainerInfo[];
  globalTrainerId: string;
  setGlobalTrainerId: (id: string) => void;
  disabled?: boolean;
}) {
  const globalTrainer = trainers.find((t) => t.id === globalTrainerId);
  const showTrainers = trainers.length > 0;
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [globalOpen, setGlobalOpen] = useState(false);
  const [briefFor, setBriefFor] = useState<string | null>(null);
  const [signFor, setSignFor] = useState<{ rowId: string; field: StudentField } | null>(null);
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const moreRow = rows.find((r) => r.id === moreFor);
  const briefRow = rows.find((r) => r.id === briefFor);
  const signRow = signFor ? rows.find((r) => r.id === signFor.rowId) : undefined;

  function setValue(rowId: string, key: string, value: string) {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, values: { ...r.values, [key]: value } } : r)));
  }

  function applyPaste() {
    const parsed = pasteText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => (line.includes("\t") ? line.split("\t") : line.split(",")).map((c) => c.trim()));
    if (parsed.length === 0) return;
    const pasted = parsed.map((cells) => {
      const row = newRow();
      fields.forEach((f, i) => {
        const cell = cells[i];
        if (!cell || isSignatureField(f)) return;
        const value = isDateField(f) ? toCalendarValue(cell) : cell;
        if (value) row.values[f.id] = value;
      });
      return row;
    });
    setRows((prev) =>
      [...prev.filter((r) => fields.some((f) => r.values[f.id]?.trim())), ...pasted].slice(0, MAX_ROWS),
    );
    setPasteText("");
    setPasteOpen(false);
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnSecondary} onClick={() => setGlobalOpen(true)}>
          <CheckIcon width={14} height={14} />
          Brief for all students
        </button>
        <span className="min-w-0 flex-1 truncate text-[14px] text-ink-3">
          {`Level ${globalBrief.level} · ${ENGLISH_LEVELS[globalBrief.level].label} · ${globalBrief.state ? `${AREA_NAMES[globalBrief.state]} laws` : "No state chosen"}`}
          {globalBrief.text ? ` · ${globalBrief.text}` : " · No brief text yet"}
        </span>
        <div className="flex items-center gap-2">
          <label htmlFor="trainer-all" className="text-[14px] font-semibold text-ink-2">
            Trainer for all students
          </label>
          {showTrainers ? (
            <select
              id="trainer-all"
              value={globalTrainerId}
              disabled={disabled}
              onChange={(e) => setGlobalTrainerId(e.target.value)}
              className="h-9 max-w-[260px] rounded-full border border-line-strong bg-card pl-4 pr-8 text-[14px] text-ink focus:border-accent-hover focus:outline-none"
            >
              <option value="">No trainer</option>
              {trainers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-[14px] text-ink-3">None yet</span>
          )}
          <Link href="/trainers" className={btnGhost}>
            {showTrainers ? "Manage" : "Add a trainer"}
          </Link>
        </div>
      </div>

      <div className="overflow-x-auto rounded-[18px] border border-line bg-white/60">
        {/* Fixed layout: the small columns keep their width and the details share the rest, so the
            table fits the space; it scrolls sideways only when the details would get too narrow. */}
        <table
          className="w-full table-fixed border-collapse text-left"
          style={{ minWidth: fields.length * 112 + 40 + (moreFields.length > 0 ? 110 : 0) + (showTrainers ? 150 : 0) + 100 + 56 }}
        >
          <thead>
            <tr className="border-b border-line">
              <th className="w-10 py-3 pl-4 text-[12px] font-normal text-ink-3">#</th>
              {fields.map((f) => (
                <th key={f.id} className="px-2 py-3 text-[12px] font-semibold text-ink-2">
                  {columnLabel(f)}
                </th>
              ))}
              {moreFields.length > 0 && (
                <th className="w-[110px] whitespace-nowrap px-2 py-3 text-[12px] font-semibold text-ink-2">More details</th>
              )}
              {showTrainers && <th className="w-[150px] px-2 py-3 text-[12px] font-semibold text-ink-2">Trainer</th>}
              <th className="w-[100px] px-2 py-3 text-[12px] font-semibold text-ink-2">Brief</th>
              <th className="w-[56px] py-3 pr-3">
                <span className="sr-only">Status</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const p = progress[row.id];
              // Once a student is started, every detail is needed; empty ones are marked.
              const started = fields.some((f) => row.values[f.id]?.trim());
              const miss = (f: StudentField) => started && !isOptionalField(f) && !row.values[f.id]?.trim();
              const missCls = "ring-1 ring-inset ring-negative/60 bg-negative/[0.05]";
              return (
                <tr key={row.id} className="border-b border-line last:border-b-0">
                  <td className="pl-4 text-[12px] tabular-nums text-ink-3">{i + 1}</td>
                  {fields.map((f) => (
                    <td key={f.id} className="px-1 py-1.5">
                      {isSignatureField(f) ? (
                        row.values[f.id] ? (
                          <button
                            type="button"
                            aria-label={`Change signature, student ${i + 1}`}
                            onClick={() => setSignFor({ rowId: row.id, field: f })}
                            className="flex h-9 items-center rounded-[8px] px-2 transition-colors hover:bg-raised"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL, not a remote image */}
                            <img src={row.values[f.id]} alt={`Signature of student ${i + 1}`} className="h-7 w-[84px] object-contain" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${btnGhost} ${miss(f) ? "text-negative" : ""}`}
                            aria-label={`Sign, student ${i + 1}${miss(f) ? " (required)" : ""}`}
                            onClick={() => setSignFor({ rowId: row.id, field: f })}
                          >
                            <PenIcon width={14} height={14} />
                            Sign
                          </button>
                        )
                      ) : isDateField(f) ? (
                        <input
                          type="date"
                          aria-label={`${f.label}, student ${i + 1}`}
                          value={row.values[f.id] ?? ""}
                          onChange={(e) => setValue(row.id, f.id, e.target.value)}
                          aria-invalid={miss(f) || undefined}
                          className={`${cellInput} ${row.values[f.id] ? "" : "text-ink-3/70"} ${miss(f) ? missCls : ""}`}
                        />
                      ) : (
                        <input
                          aria-label={`${f.label}, student ${i + 1}`}
                          placeholder={placeholderFor(f)}
                          value={row.values[f.id] ?? ""}
                          maxLength={200}
                          onChange={(e) => setValue(row.id, f.id, e.target.value)}
                          aria-invalid={miss(f) || undefined}
                          className={`${cellInput} ${miss(f) ? missCls : ""}`}
                        />
                      )}
                    </td>
                  ))}
                  {moreFields.length > 0 && (
                    <td className="px-1 py-1.5">
                      <button
                        type="button"
                        className={btnGhost}
                        aria-label={`More details, student ${i + 1}`}
                        onClick={() => setMoreFor(row.id)}
                      >
                        <PlusIcon width={14} height={14} />
                        More
                        {filledCount(row, moreFields) > 0 && (
                          <span className="tabular-nums text-ink-3">{filledCount(row, moreFields)}</span>
                        )}
                      </button>
                    </td>
                  )}
                  {showTrainers && (
                    <td className="px-1 py-1.5">
                      <select
                        aria-label={`Trainer, student ${i + 1}`}
                        value={row.values[TRAINER_KEY] ?? ""}
                        disabled={disabled}
                        title={globalTrainer && !row.values[TRAINER_KEY] ? `Same as all: ${globalTrainer.name}` : undefined}
                        onChange={(e) => setValue(row.id, TRAINER_KEY, e.target.value)}
                        className={`${cellInput} ${row.values[TRAINER_KEY] ? "" : "text-ink-3"}`}
                      >
                        <option value="">Same as all</option>
                        <option value={NO_TRAINER}>No trainer</option>
                        {trainers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td className="px-1 py-1.5">
                    <button
                      type="button"
                      className={btnGhost}
                      aria-label={`${hasOwnBrief(row) ? "Edit" : "Add"} brief, student ${i + 1}`}
                      title={row.values[BRIEF_KEY] || undefined}
                      onClick={() => setBriefFor(row.id)}
                    >
                      {hasOwnBrief(row) ? <CheckIcon width={14} height={14} /> : <PlusIcon width={14} height={14} />}
                      Brief
                    </button>
                  </td>
                  <td className="pr-3">
                    <div className="flex items-center justify-end">
                      {p ? (
                        <button
                          type="button"
                          className={`inline-flex h-7 items-center gap-1 rounded-full px-2 text-[12px] tabular-nums transition-colors hover:bg-raised ${
                            p.failed ? "text-negative" : p.done === p.total ? "text-positive" : "text-ink-2"
                          }`}
                          aria-label={`Copies for student ${i + 1}: ${p.done} of ${p.total} written`}
                          onClick={() => onOpen(row.id)}
                        >
                          {p.writing > 0 ? (
                            <SpinnerIcon width={14} height={14} className="text-accent" />
                          ) : p.failed ? (
                            <AlertIcon width={14} height={14} />
                          ) : p.done === p.total ? (
                            <CheckIcon width={14} height={14} />
                          ) : null}
                          {p.done}/{p.total}
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Remove student ${i + 1}`}
                          className={btnIcon}
                          onClick={() => setRows((prev) => prev.filter((x) => x.id !== row.id))}
                        >
                          <XIcon width={14} height={14} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={fields.length + 3 + (showTrainers ? 1 : 0) + (moreFields.length > 0 ? 1 : 0)} className="px-4 py-6 text-center text-[14px] text-ink-3">
                  No students yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1">
        <button
          type="button"
          className={btnGhost}
          onClick={() => setRows((prev) => [...prev, newRow()].slice(0, MAX_ROWS))}
        >
          <PlusIcon />
          Add student
        </button>
        <button
          type="button"
          className={btnGhost}
          onClick={() => setRows((prev) => [...prev, ...Array.from({ length: 5 }, newRow)].slice(0, MAX_ROWS))}
        >
          <PlusIcon />
          Add 5
        </button>
        <button type="button" className={btnGhost} aria-expanded={pasteOpen} onClick={() => setPasteOpen((o) => !o)}>
          <ClipboardIcon />
          Paste list
        </button>
      </div>

      {globalOpen && (
        <BriefModal
          title="Brief for all students"
          lead="The AI follows this when writing every student’s answers, for example a workplace, a role or examples to use. A student’s own brief is added to it."
          initial={globalBrief}
          maxLength={MAX_BRIEF}
          onSave={(v) => setGlobalBrief({ text: v.text, level: v.level ?? globalBrief.level, state: v.state ?? "" })}
          onClose={() => setGlobalOpen(false)}
        />
      )}
      {briefRow && (
        <BriefModal
          title={`Brief for ${rowName(briefRow, fields) || `student ${rows.indexOf(briefRow) + 1}`}`}
          lead="The AI follows this only for this student, on top of the brief for all students."
          initial={{
            text: briefRow.values[BRIEF_KEY] ?? "",
            level: briefRow.values[LEVEL_KEY] ? (Number(briefRow.values[LEVEL_KEY]) as EnglishLevel) : null,
            state: isStateCode(briefRow.values[STATE_KEY]) ? briefRow.values[STATE_KEY] : null,
          }}
          inherit={{ level: globalBrief.level, state: globalBrief.state }}
          maxLength={MAX_BRIEF}
          onSave={(v) =>
            setRows((prev) =>
              prev.map((r) =>
                r.id === briefRow.id
                  ? {
                      ...r,
                      values: {
                        ...r.values,
                        [BRIEF_KEY]: v.text,
                        [LEVEL_KEY]: v.level ? String(v.level) : "",
                        [STATE_KEY]: v.state ?? "",
                      },
                    }
                  : r,
              ),
            )
          }
          onClose={() => setBriefFor(null)}
        />
      )}
      {moreRow && (
        <MoreDetailsModal
          title={`More details for ${rowName(moreRow, fields) || `student ${rows.indexOf(moreRow) + 1}`}`}
          fields={moreFields}
          row={moreRow}
          setValue={(key, value) => setValue(moreRow.id, key, value)}
          onClose={() => setMoreFor(null)}
        />
      )}
      {signFor && signRow && (
        <SignatureModal
          title={`${signFor.field.label} for ${rowName(signRow, fields) || `student ${rows.indexOf(signRow) + 1}`}`}
          initial={signRow.values[signFor.field.id]}
          onSave={(url) => setValue(signRow.id, signFor.field.id, url)}
          onClose={() => setSignFor(null)}
        />
      )}

      {pasteOpen && (
        <div className="rise mt-3 rounded-[18px] border border-line bg-pearl p-4">
          <label htmlFor="paste" className="text-[14px] font-semibold">
            One student per line
          </label>
          <p className="mt-0.5 text-[14px] text-ink-3">
            Copy rows from Excel or Sheets, or separate with commas: {fields.map((f) => f.label).join(", ")}. Dates
            as DD/MM/YYYY.
          </p>
          <textarea
            id="paste"
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={fields.map((f) => (isDateField(f) ? "DD/MM/YYYY" : f.label)).join(", ")}
            className="mt-3 w-full rounded-[11px] border border-line-strong bg-card px-4 py-3 text-[14px] leading-5 placeholder:text-ink-3 focus:border-accent-hover focus:outline-none"
          />
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={() => setPasteOpen(false)}>
              Cancel
            </button>
            <button type="button" className={btnPrimarySmall} onClick={applyPaste} disabled={!pasteText.trim()}>
              Add students
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const filledCount = (row: Row, fields: StudentField[]) => fields.filter((f) => row.values[f.id]?.trim()).length;

const MORE_GROUPS: { owner: StudentField["owner"]; title: string }[] = [
  { owner: "supervisor", title: "Workplace supervisor" },
  { owner: "task", title: "Other details (case notes, reports, forms)" },
];

/**
 * Every optional detail the assessments ask for, for one student. None is required: what is filled in
 * goes into the copies, the rest stays blank.
 */
function MoreDetailsModal({
  title,
  fields,
  row,
  setValue,
  onClose,
}: {
  title: string;
  fields: StudentField[];
  row: Row;
  setValue: (key: string, value: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = fields.filter((f) => !q || f.label.toLowerCase().includes(q) || (f.section ?? "").toLowerCase().includes(q));

  return (
    <Modal eyebrow="Optional · fill in only what you need" title={title} onClose={onClose}>
      <input
        type="search"
        aria-label="Search details"
        placeholder={`Search ${fields.length} details, e.g. supervisor`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className={`${inputBase} mb-4 h-9 text-[14px]`}
      />
      {shown.length === 0 && <p className="text-[14px] text-ink-3">No detail matches “{query.trim()}”.</p>}
      <div className="space-y-5">
        {MORE_GROUPS.map((g) => {
          const items = shown.filter((f) => (f.owner === "supervisor" ? "supervisor" : "task") === g.owner);
          if (items.length === 0) return null;
          return (
            <section key={g.title}>
              <h3 className="mb-2 text-[12px] font-semibold text-ink-2">
                {g.title} <span className="font-normal tabular-nums text-ink-3">{items.length}</span>
              </h3>
              <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
                {items.map((f) => (
                  <DetailInput key={f.id} field={f} value={row.values[f.id] ?? ""} onChange={(v) => setValue(f.id, v)} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <div className="mt-6 flex justify-end">
        <button type="button" className={btnPrimarySmall} onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}

/**
 * One optional detail, filled in the way the document asks: a tick box, one of its options,
 * a few sentences, a numbered list, a date or a time. A note under it says which.
 */
function DetailInput({ field: f, value, onChange }: { field: StudentField; value: string; onChange: (v: string) => void }) {
  const { kind, options } = inputFor(f);
  const note = kindNote(kind);
  const isList = kind === "list" || kind === "bullets";
  const wide = kind === "long" || isList || kind === "choice";
  // Each line of a list starts with its marker, like the document: "• " or "1. ", "2. "…
  const marker = (n: number) => (kind === "bullets" ? "• " : `${n}. `);
  const label = (
    <span className="mb-1 block truncate text-[12px] text-ink-3" title={f.section ? `${f.label} · ${f.section}` : f.label}>
      {f.label}
    </span>
  );
  const noteEl = note ? <span className="mt-1 block text-[11px] text-ink-3/80">{note}</span> : null;

  if (kind === "check") {
    return (
      <label className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-[11px] border border-line-strong bg-card px-3 py-2 sm:self-end">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked ? "yes" : "")}
          className="size-4 shrink-0 accent-[var(--color-accent)]"
        />
        <span className="min-w-0 truncate text-[14px]" title={f.label}>
          {f.label}
        </span>
        <span className="ml-auto shrink-0 text-[11px] text-ink-3">Tick box</span>
      </label>
    );
  }

  if (kind === "choice") {
    return (
      <fieldset className="min-w-0 sm:col-span-2">
        <legend className="mb-1 text-[12px] text-ink-3">{f.label}</legend>
        <div className="flex flex-wrap gap-2">
          {(options ?? ["Yes", "No"]).map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={value === o}
              onClick={() => onChange(value === o ? "" : o)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[14px] transition-colors ${
                value === o ? "border-accent bg-accent-soft text-accent" : "border-line-strong bg-card text-ink hover:bg-raised"
              }`}
            >
              <span aria-hidden="true">{value === o ? "☑" : "☐"}</span>
              {o}
            </button>
          ))}
        </div>
        {noteEl}
      </fieldset>
    );
  }

  return (
    <label className={`block min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      {kind === "long" || isList ? (
        <textarea
          rows={isList ? 4 : 3}
          value={value}
          maxLength={1000}
          placeholder={
            kind === "bullets"
              ? "• I declare that this work is my own\n• I have not copied anyone else’s work"
              : kind === "list"
                ? "1. First item\n2. Second item"
                : kind === "long"
                  ? "Write the answer in a few sentences"
                  : promptFor(f)
          }
          onFocus={(e) => {
            if (isList && !e.currentTarget.value) onChange(marker(1));
          }}
          onKeyDown={(e) => {
            if (!isList || e.key !== "Enter" || e.shiftKey) return;
            e.preventDefault();
            // Read the box itself, not the last render: fast typing can be ahead of it.
            const el = e.currentTarget;
            const before = el.value.slice(0, el.selectionStart);
            const after = el.value.slice(el.selectionEnd);
            const n = before.split("\n").length + 1;
            const next = `${before}\n${marker(n)}${after}`;
            onChange(next);
            const caret = before.length + 1 + marker(n).length;
            requestAnimationFrame(() => el.setSelectionRange(caret, caret));
          }}
          onBlur={(e) => {
            if (isList && listItems(e.currentTarget.value).length === 0) onChange(""); // only markers typed
          }}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputBase} h-auto py-2 text-[14px] leading-6`}
        />
      ) : (
        <input
          type={kind === "date" ? "date" : kind === "time" ? "time" : "text"}
          value={value}
          maxLength={200}
          placeholder={kind === "text" ? promptFor(f) : undefined}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputBase} h-9 text-[14px]`}
        />
      )}
      {noteEl}
    </label>
  );
}

/**
 * What to type, never a made-up example: "Enter supervisor name". A question ("If yes to nurse, who?")
 * asks for the answer instead.
 */
function promptFor(f: StudentField): string {
  const label = f.label.replace(/[:?]\s*$/, "").trim();
  if (/\?\s*$/.test(f.label) || label.split(/\s+/).length > 5) return "Type the answer";
  return `Enter ${label
    .split(/\s+/)
    .map((w) => (/^[A-Z]{2,}$/.test(w) || /^([A-Z]\.){2,}/.test(w) ? w : w.toLowerCase()))
    .join(" ")}`;
}
