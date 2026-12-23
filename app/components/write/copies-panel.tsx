"use client";

import type { StateCode } from "@/lib/state-laws";
import type { EnglishLevel } from "@/lib/writing-style";
import type { TrainerBlock } from "@/lib/trainer-types";
import { AlertIcon, CheckIcon, DownloadIcon, RetryIcon, SpinnerIcon } from "../icons";
import { btnIcon, btnSecondary } from "../ui";

export type JobMeta = {
  rowId: string;
  unitId: string;
  name: string;
  unitCode: string;
  unitTitle: string;
  level: EnglishLevel;
  /** State or territory whose laws the copy follows; "" = none chosen. */
  state: StateCode | "";
  variant: number;
  /** The student's signature image (PNG data URL), if they signed. */
  signature?: string;
  /** The trainer's details added to the end of the copy, if any. */
  trainer?: TrainerBlock;
  /** Whether the AI rewords the answers for this student (only when there are several students). */
  reword?: boolean;
};
export type Result =
  | ({ status: "queued" } & JobMeta)
  | ({ status: "writing" } & JobMeta)
  | ({ status: "done"; content: string; /** What the checks could not fix. */ notes?: string[] } & JobMeta)
  | ({ status: "error"; error: string } & JobMeta);
export type DoneResult = Extract<Result, { status: "done" }>;

export const jobKey = (rowId: string, unitId: string) => `${rowId}|${unitId}`;

/** Every student's copies, grouped by student, one line per unit. */
export function CopiesPanel({
  results,
  highlightRow,
  running,
  onRead,
  onDownload,
  onDownloadStudent,
  onRetry,
}: {
  results: Result[];
  highlightRow: string | null;
  running: boolean;
  onRead: (r: DoneResult) => void;
  onDownload: (r: DoneResult) => void;
  onDownloadStudent: (rowId: string) => void;
  onRetry: (r: Result) => void;
}) {
  const byStudent = new Map<string, Result[]>();
  for (const r of results) byStudent.set(r.rowId, [...(byStudent.get(r.rowId) ?? []), r]);

  if (results.length === 0) {
    return (
      <div className="mx-auto max-w-[520px] py-12 text-center">
        <p className="font-serif text-[22px] leading-8">No copies yet</p>
        <p className="mt-2 text-[14px] leading-6 text-ink-3">
          Fill in the students on the left and press Write. Each student gets one copy per unit
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {[...byStudent.entries()].map(([rowId, list]) => {
        const done = list.filter((r) => r.status === "done").length;
        return (
          <section
            key={rowId}
            className={`overflow-hidden rounded-[18px] border bg-white/60 transition-colors duration-300 ${
              highlightRow === rowId ? "border-accent" : "border-line"
            }`}
          >
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <h3 className="min-w-0 flex-1 truncate text-[17px] font-semibold">{list[0].name}</h3>
              <span className="text-[12px] tabular-nums text-ink-3">
                {done} of {list.length} written
              </span>
              {done > 0 && (
                <button type="button" className={btnSecondary} onClick={() => onDownloadStudent(rowId)}>
                  <DownloadIcon className="text-ink-3" />
                  {done === 1 ? ".docx" : `All ${done}`}
                </button>
              )}
            </div>
            <ul className="divide-y divide-line">
              {list.map((r) => (
                <li key={r.unitId} className="flex min-h-12 items-center gap-3 px-4 py-2">
                  <Status status={r.status} />
                  <div className="min-w-0 flex-1">
                    <span className="mr-2 text-[12px] text-ink-3">{r.unitCode}</span>
                    <span className="text-[14px] text-ink">{r.unitTitle}</span>
                    {r.status === "error" && <div className="text-[14px] text-negative">{r.error}</div>}
                    {r.status === "done" && r.notes && r.notes.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-[14px] text-negative">
                        {r.notes.map((note) => (
                          <li key={note} className="flex items-start gap-1.5">
                            <AlertIcon width={14} height={14} className="mt-0.5 shrink-0" />
                            Please check. {note}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {r.status === "done" && (
                    <>
                      <button type="button" className={btnSecondary} onClick={() => onRead(r)}>
                        Read
                      </button>
                      <button
                        type="button"
                        className={btnIcon}
                        aria-label={`Download ${r.name} ${r.unitCode}`}
                        onClick={() => onDownload(r)}
                      >
                        <DownloadIcon width={14} height={14} />
                      </button>
                    </>
                  )}
                  {r.status === "error" && (
                    <button type="button" className={btnSecondary} disabled={running} onClick={() => onRetry(r)}>
                      <RetryIcon className="text-ink-3" />
                      Try again
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Status({ status }: { status: Result["status"] }) {
  const base = "flex size-6 shrink-0 items-center justify-center rounded-full";
  if (status === "done")
    return (
      <span className={`${base} bg-positive/10 text-positive`} aria-label="Written">
        <CheckIcon width={14} height={14} />
      </span>
    );
  if (status === "error")
    return (
      <span className={`${base} bg-negative/10 text-negative`} aria-label="Failed">
        <AlertIcon width={14} height={14} />
      </span>
    );
  if (status === "writing")
    return (
      <span className={`${base} text-accent`} aria-label="Writing">
        <SpinnerIcon width={14} height={14} />
      </span>
    );
  return <span className={`${base} border border-dashed border-line-strong`} aria-label="Waiting" />;
}
