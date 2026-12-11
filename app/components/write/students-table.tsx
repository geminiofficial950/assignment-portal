"use client";

import { useState } from "react";
import type { StudentField } from "@/lib/types";
import { AlertIcon, CheckIcon, ClipboardIcon, PlusIcon, SpinnerIcon, XIcon } from "../icons";
import { btnGhost, btnIcon, btnPrimary, btnSecondary } from "../ui";

export type Row = { id: string; values: Record<string, string> };
/** Progress of one student's copies across the selected units. */
export type RowProgress = { total: number; done: number; writing: number; failed: number };

export const MAX_ROWS = 100;
let idCounter = 0;
export const newRow = (): Row => ({ id: `row-${++idCounter}`, values: {} });

export function StudentsTable({
  fields,
  rows,
  setRows,
  progress,
  onOpen,
}: {
  fields: StudentField[];
  rows: Row[];
  setRows: (r: Row[] | ((prev: Row[]) => Row[])) => void;
  progress: Record<string, RowProgress>;
  onOpen: (rowId: string) => void;
}) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");

  function setValue(rowId: string, fieldId: string, value: string) {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, values: { ...r.values, [fieldId]: value } } : r)));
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
        if (cells[i]) row.values[f.id] = cells[i];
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
      <div className="overflow-x-auto rounded-[10px] border border-line">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line bg-page">
              <th className="w-8 py-2 pl-3 font-mono text-[12px] font-normal text-ink-3">#</th>
              {fields.map((f) => (
                <th key={f.id} className="min-w-[120px] px-2 py-2 text-[12px] font-medium text-ink-2">
                  {f.label}
                </th>
              ))}
              <th className="w-[72px] py-2 pr-2">
                <span className="sr-only">Status</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const p = progress[row.id];
              return (
                <tr key={row.id} className="border-b border-line last:border-b-0">
                  <td className="pl-3 font-mono text-[12px] tabular-nums text-ink-3">{i + 1}</td>
                  {fields.map((f) => (
                    <td key={f.id} className="px-1 py-1">
                      <input
                        aria-label={`${f.label}, student ${i + 1}`}
                        placeholder={i === 0 ? (f.hint ?? "") : ""}
                        value={row.values[f.id] ?? ""}
                        maxLength={200}
                        onChange={(e) => setValue(row.id, f.id, e.target.value)}
                        className="h-8 w-full rounded-[6px] border border-transparent bg-transparent px-2 text-[13px] placeholder:text-ink-3/60 transition-colors hover:bg-raised focus:border-accent focus:bg-card focus:outline-none"
                      />
                    </td>
                  ))}
                  <td className="pr-2">
                    <div className="flex items-center justify-end">
                      {p ? (
                        <button
                          type="button"
                          className={`inline-flex h-7 items-center gap-1 rounded-[6px] px-1.5 font-mono text-[12px] tabular-nums transition-colors hover:bg-raised ${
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
                <td colSpan={fields.length + 2} className="px-4 py-6 text-center text-[13px] text-ink-3">
                  No students yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        <button
          type="button"
          className={btnGhost}
          onClick={() => setRows((prev) => [...prev, newRow()].slice(0, MAX_ROWS))}
        >
          <PlusIcon className="text-ink-3" />
          Add student
        </button>
        <button
          type="button"
          className={btnGhost}
          onClick={() => setRows((prev) => [...prev, ...Array.from({ length: 5 }, newRow)].slice(0, MAX_ROWS))}
        >
          <PlusIcon className="text-ink-3" />
          Add 5
        </button>
        <button type="button" className={btnGhost} aria-expanded={pasteOpen} onClick={() => setPasteOpen((o) => !o)}>
          <ClipboardIcon className="text-ink-3" />
          Paste list
        </button>
      </div>

      {pasteOpen && (
        <div className="rise mt-2 rounded-[10px] border border-line bg-page p-3">
          <label htmlFor="paste" className="text-[13px] font-medium">
            One student per line
          </label>
          <p className="mt-0.5 text-[12px] text-ink-3">
            Copy rows from Excel or Sheets, or separate with commas: {fields.map((f) => f.label).join(", ")}
          </p>
          <textarea
            id="paste"
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={fields.map((f) => f.hint ?? f.label).join("\t")}
            className="mt-2 w-full rounded-[8px] border border-line-strong bg-card p-2.5 font-mono text-[12px] leading-5 placeholder:text-ink-3/60 focus:border-accent focus:outline-none"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className={`${btnPrimary} h-9 text-[13px]`}
              onClick={applyPaste}
              disabled={!pasteText.trim()}
            >
              Add students
            </button>
            <button type="button" className={btnSecondary} onClick={() => setPasteOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
