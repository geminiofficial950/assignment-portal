"use client";

import type { UnitInfo } from "@/lib/course-types";
import { LIMITS } from "@/lib/types";
import { AlertIcon, ChevronIcon, RetryIcon, SpinnerIcon } from "../icons";
import { useState } from "react";
import { btnGhost, btnPrimary } from "../ui";
import { ProgressBar } from "../upload-progress";

export type ReadyUnit = UnitInfo & { assessment: NonNullable<UnitInfo["assessment"]> };
export const answerKey = (unitId: string, questionId: string) => `${unitId}:${questionId}`;

/** One expandable section per unit, each with its questions and AI-written answers. */
export function UnitsPanel({
  units,
  answers,
  setAnswer,
  onAnswerBlur,
  answering,
  liveProgress,
  answerErrors,
  expanded,
  setExpanded,
  onWrite,
  disabled,
}: {
  units: ReadyUnit[];
  answers: Record<string, string>;
  setAnswer: (key: string, text: string) => void;
  onAnswerBlur: (unitId: string) => void;
  answering: Set<string>;
  /** 0 to 1 for each answer being written, keyed like answers. */
  liveProgress: Record<string, number>;
  answerErrors: Record<string, string>;
  expanded: Set<string>;
  setExpanded: (s: Set<string>) => void;
  /** Write answers for these question ids of one unit; `overwrite` replaces existing ones. */
  onWrite: (unitId: string, questionIds: string[], overwrite: boolean) => Promise<void>;
  disabled: boolean;
}) {
  const busy = answering.size > 0;
  const missing = units.flatMap((u) =>
    u.assessment.questions.filter((q) => !answers[answerKey(u.id, q.id)]?.trim()).map((q) => ({ u, q })),
  );
  const total = units.reduce((n, u) => n + u.assessment.questions.length, 0);

  // A "write all" or "write this unit" run: which answers it writes, and for which unit (null = all units).
  const [job, setJob] = useState<{ keys: string[]; unitId: string | null } | null>(null);
  // Finished answers count fully; answers being written count by how far along they are.
  const jobDone = job ? job.keys.filter((k) => !answering.has(k)).length : 0;
  const jobFraction = job
    ? job.keys.reduce((sum, k) => sum + (answering.has(k) ? (liveProgress[k] ?? 0) : 1), 0) / job.keys.length
    : 0;

  async function runJob(keys: string[], unitId: string | null, work: () => Promise<void>) {
    setJob({ keys, unitId });
    try {
      await work();
    } finally {
      setJob(null);
    }
  }

  async function writeAllMissing() {
    await runJob(missing.map(({ u, q }) => answerKey(u.id, q.id)), null, async () => {
      for (const u of units) {
        const ids = u.assessment.questions.filter((q) => !answers[answerKey(u.id, q.id)]?.trim()).map((q) => q.id);
        if (ids.length) await onWrite(u.id, ids, false);
      }
    });
  }

  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h2 className="text-[17px] font-semibold">Questions</h2>
        <span className="text-[12px] tabular-nums text-ink-3">
          {total - missing.length} of {total} answered · {units.length} {units.length === 1 ? "unit" : "units"}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {units.length > 1 && (
            <>
              <button type="button" className={btnGhost} onClick={() => setExpanded(new Set(units.map((u) => u.id)))}>
                Expand all
              </button>
              <button type="button" className={btnGhost} onClick={() => setExpanded(new Set())}>
                Collapse all
              </button>
            </>
          )}
          <button
            type="button"
            className={`${btnPrimary} ml-2`}
            disabled={disabled || busy || missing.length === 0}
            onClick={() => void writeAllMissing()}
          >
            {job?.unitId === null && <SpinnerIcon />}
            {job?.unitId === null
              ? "Writing answers"
              : missing.length === 0
                ? "All answered"
                : missing.length === total
                  ? "Write all answers"
                  : `Write ${missing.length} missing answers`}
          </button>
        </div>
      </div>
      <p className="mb-6 text-[14px] text-ink-3">Questions left blank stay blank in the copies.</p>
      {job && job.keys.length > 1 && (
        <div className="mb-6 rounded-[18px] border border-line bg-white/60 px-5 py-4">
          <ProgressBar
            progress={{
              percent: Math.max(2, jobFraction * 100),
              label: `Writing answers · ${jobDone} of ${job.keys.length} done`,
            }}
          />
        </div>
      )}

      <div className="space-y-3">
        {units.map((u) => {
          const open = expanded.has(u.id);
          const qs = u.assessment.questions;
          const answered = qs.filter((q) => answers[answerKey(u.id, q.id)]?.trim()).length;
          const unitBusy = qs.some((q) => answering.has(answerKey(u.id, q.id)));
          const unitMissing = qs.filter((q) => !answers[answerKey(u.id, q.id)]?.trim()).map((q) => q.id);
          return (
            <section key={u.id} className="overflow-hidden rounded-[18px] border border-line bg-white/60">
              <h3>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggle(u.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-raised/60"
                >
                  <ChevronIcon
                    className={`shrink-0 text-ink-3 transition-transform duration-200 ease-out ${open ? "" : "-rotate-90"}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="text-[12px] text-ink-3">{u.code}</span>
                    <span className="block truncate text-[17px] font-semibold text-ink">{u.title}</span>
                  </span>
                  <span
                    className={`shrink-0 text-[12px] tabular-nums ${
                      qs.length > 0 && answered === qs.length ? "text-positive" : "text-ink-3"
                    }`}
                  >
                    {qs.length === 0 ? "No questions" : `${answered}/${qs.length} answered`}
                  </span>
                </button>
              </h3>

              {open && (
                <div className="border-t border-line bg-pearl/60 px-4 pb-4 pt-3">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <span className="text-[12px] text-ink-3">
                      Fields: {u.assessment.fields.map((f) => f.label).join(", ")}
                    </span>
                    {qs.length > 0 && (
                      <button
                        type="button"
                        className={`${btnGhost} ml-auto`}
                        disabled={disabled || unitBusy || unitMissing.length === 0}
                        onClick={() =>
                          void runJob(
                            unitMissing.map((id) => answerKey(u.id, id)),
                            u.id,
                            () => onWrite(u.id, unitMissing, false),
                          )
                        }
                      >
                        {job?.unitId === u.id ? <SpinnerIcon className="text-accent" /> : <RetryIcon className="text-ink-3" />}
                        {unitMissing.length === 0 ? "Unit answered" : `Write ${unitMissing.length} ${unitMissing.length === 1 ? "answer" : "answers"} for this unit`}
                      </button>
                    )}
                  </div>

                  {answerErrors[u.id] && (
                    <p role="alert" className="mb-3 flex items-start gap-2 text-[14px] leading-5 text-negative">
                      <AlertIcon className="mt-0.5 shrink-0" />
                      {answerErrors[u.id]}
                    </p>
                  )}

                  {qs.length === 0 ? (
                    <p className="text-[14px] text-ink-3">
                      No separate questions were found in this assessment. The AI answers it straight from the document
                    </p>
                  ) : (
                    <ol className="space-y-3">
                      {qs.map((q) => {
                        const key = answerKey(u.id, q.id);
                        const value = answers[key] ?? "";
                        const isBusy = answering.has(key);
                        return (
                          <li key={q.id} className="rounded-[18px] border border-line bg-white/70 p-3">
                            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                              <span className="mt-0.5 w-28 shrink-0 break-words text-[12px] tabular-nums text-accent">
                                {q.number}
                              </span>
                              <p className="min-w-0 grow basis-64 whitespace-pre-wrap break-words text-[14px] leading-6 text-ink">{q.text}</p>
                            </div>
                            <div className="relative mt-2">
                              <textarea
                                aria-label={`Answer for ${u.code} question ${q.number}`}
                                placeholder={isBusy ? "Writing…" : "Answer"}
                                value={value}
                                maxLength={LIMITS.answerChars}
                                readOnly={isBusy}
                                aria-busy={isBusy || undefined}
                                disabled={disabled}
                                rows={
                                  value
                                    ? Math.min(12, Math.max(3, Math.ceil(value.length / 90) + value.split("\n").length))
                                    : 2
                                }
                                onChange={(e) => setAnswer(key, e.target.value)}
                                onBlur={() => onAnswerBlur(u.id)}
                                className="w-full resize-y rounded-[11px] border border-line-strong bg-pearl px-3 py-2 pr-28 text-[14px] leading-6 placeholder:text-ink-3/70 transition-colors duration-150 focus:border-accent focus:bg-card focus:outline-none disabled:opacity-60"
                              />
                              <button
                                type="button"
                                className="absolute right-2 top-2 inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-line-strong bg-card px-2 text-[12px] font-semibold text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-50"
                                disabled={disabled || isBusy}
                                onClick={() => void onWrite(u.id, [q.id], true)}
                              >
                                {isBusy ? <SpinnerIcon width={14} height={14} /> : <RetryIcon width={14} height={14} />}
                                {isBusy ? "Writing" : value ? "Rewrite" : "Write"}
                              </button>
                            </div>
                            {isBusy && (
                              <div
                                role="progressbar"
                                aria-label={`Writing answer ${q.number}`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round((liveProgress[key] ?? 0) * 100)}
                                className="mt-2 h-1 overflow-hidden rounded-full bg-raised"
                              >
                                <div
                                  className="h-full origin-left rounded-full bg-accent transition-transform duration-300 ease-out"
                                  style={{ transform: `scaleX(${Math.max(0.03, liveProgress[key] ?? 0)})` }}
                                />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
