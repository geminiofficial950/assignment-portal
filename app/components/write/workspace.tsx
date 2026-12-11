"use client";

import Link from "next/link";
import { useRef, useState, type CSSProperties } from "react";
import type { CourseInfo } from "@/lib/course-types";
import type { GenerateRequest, StudentField } from "@/lib/types";
import { DEFAULT_COUNTRY, type EnglishLevel } from "@/lib/writing-style";
import { downloadDocx, downloadZip, safeFileName, type ExportItem } from "@/lib/export-docx";
import { Paper } from "../paper";
import { DownloadIcon, SpinnerIcon } from "../icons";
import {
  api,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Hint,
  PANEL_DEFAULT,
  ResizeHandle,
  Section,
  Segmented,
  SelectBox,
  TabButton,
} from "../ui";
import { CopiesPanel, jobKey, type DoneResult, type JobMeta, type Result } from "./copies-panel";
import { newRow, StudentsTable, type Row, type RowProgress } from "./students-table";
import { OTHER_COUNTRY, StyleControls } from "./style-controls";
import { answerKey, UnitsPanel, type ReadyUnit } from "./units-panel";

const CONCURRENCY = 3;
/** Questions sent per /api/answer request. */
const ANSWER_CHUNK = 8;

type Scope = "all" | "one";
type Tab = "questions" | "copies";

/** Same detail in different units ("Student Name", "student name") becomes one column. */
const fieldKey = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "field";

function mergeFields(units: ReadyUnit[]): StudentField[] {
  const merged = new Map<string, StudentField>();
  for (const u of units) {
    for (const f of u.assessment.fields) {
      const id = fieldKey(f.label);
      if (!merged.has(id)) merged.set(id, { id, label: f.label, hint: f.hint });
    }
  }
  return [...merged.values()];
}

function savedAnswers(courses: CourseInfo[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of courses)
    for (const u of c.units)
      for (const [qid, text] of Object.entries(u.answers ?? {})) out[answerKey(u.id, qid)] = text;
  return out;
}

const isReady = (u: CourseInfo["units"][number]): u is ReadyUnit => Boolean(u.assessment);

export function WriteWorkspace({ initialCourses }: { initialCourses: CourseInfo[] }) {
  const courses = initialCourses;
  const [courseId, setCourseId] = useState(
    () => (initialCourses.find((c) => c.units.some(isReady)) ?? initialCourses[0])?.id ?? "",
  );
  const [scope, setScope] = useState<Scope>("all");
  const [unitId, setUnitId] = useState("");

  const course = courses.find((c) => c.id === courseId);
  const courseReady = course?.units.filter(isReady) ?? [];
  const oneUnitId = course?.units.some((u) => u.id === unitId) ? unitId : (courseReady[0]?.id ?? "");
  const scoped = !course ? [] : scope === "all" ? course.units : course.units.filter((u) => u.id === oneUnitId);
  const units = scoped.filter(isReady);
  const missingUnits = scoped.filter((u) => !u.assessment);
  const fields = mergeFields(units);

  const [rows, setRows] = useState<Row[]>(() => Array.from({ length: 5 }, newRow));
  const [level, setLevel] = useState<EnglishLevel>(3);
  const [countryChoice, setCountryChoice] = useState<string>(DEFAULT_COUNTRY);
  const [customCountry, setCustomCountry] = useState("");
  const country = countryChoice === OTHER_COUNTRY ? customCountry.trim() : countryChoice;

  // Answers, keyed "unitId:questionId". The ref mirrors state so saves never send stale answers.
  const [answers, setAnswersState] = useState<Record<string, string>>(() => savedAnswers(initialCourses));
  const answersRef = useRef(answers);
  const updateAnswers = (change: (prev: Record<string, string>) => Record<string, string>) => {
    answersRef.current = change(answersRef.current);
    setAnswersState(answersRef.current);
  };
  const [answering, setAnswering] = useState<Set<string>>(new Set());
  const [answerErrors, setAnswerErrors] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const [results, setResults] = useState<Record<string, Result>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [tab, setTab] = useState<Tab>("questions");
  const [reading, setReading] = useState<string | null>(null);
  const [highlightRow, setHighlightRow] = useState<string | null>(null);
  const [panelWidth, setPanelWidth] = useState(PANEL_DEFAULT);

  const answeredIn = (u: ReadyUnit) =>
    u.assessment.questions.filter((q) => answers[answerKey(u.id, q.id)]?.trim()).length;
  // A unit with questions needs at least one answer; only answered questions go into the copies.
  const eligible = units.filter((u) => u.assessment.questions.length === 0 || answeredIn(u) > 0);
  const filledRows = rows.filter((r) => fields.some((f) => r.values[f.id]?.trim()));
  const jobCount = filledRows.length * eligible.length;
  const canGenerate = jobCount > 0 && country.length > 0 && !running && answering.size === 0;

  const resultList = order.map((k) => results[k]).filter(Boolean);
  const doneList = resultList.filter((r): r is DoneResult => r.status === "done");
  const progress: Record<string, RowProgress> = {};
  for (const r of resultList) {
    const p = (progress[r.rowId] ??= { total: 0, done: 0, writing: 0, failed: 0 });
    p.total++;
    if (r.status === "done") p.done++;
    if (r.status === "writing" || r.status === "queued") p.writing++;
    if (r.status === "error") p.failed++;
  }

  function changeCourse(id: string) {
    setCourseId(id);
    setUnitId("");
    if (!running) {
      setResults({});
      setOrder([]);
      setReading(null);
    }
  }

  async function saveUnitAnswers(uid: string) {
    if (!course) return;
    const prefix = `${uid}:`;
    const unitAnswers: Record<string, string> = {};
    for (const [k, v] of Object.entries(answersRef.current)) {
      if (k.startsWith(prefix) && v.trim()) unitAnswers[k.slice(prefix.length)] = v;
    }
    try {
      await api(`/api/courses/${course.id}/units/${uid}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: unitAnswers }),
      });
    } catch {
      // Saving is best effort; the answers are still on screen and used for writing.
    }
  }

  /** Asks the AI to answer questions of one unit, a few at a time, filling boxes as results arrive. */
  async function writeAnswers(uid: string, questionIds: string[], overwrite: boolean) {
    const unit = units.find((u) => u.id === uid);
    if (!course || !unit || questionIds.length === 0) return;
    const targets = unit.assessment.questions.filter((q) => questionIds.includes(q.id));
    const keys = targets.map((q) => answerKey(uid, q.id));
    setAnswerErrors(({ [uid]: _old, ...rest }) => (void _old, rest));
    setAnswering((prev) => new Set([...prev, ...keys]));
    setExpanded((prev) => new Set(prev).add(uid));

    let failed = 0;
    for (let i = 0; i < targets.length; i += ANSWER_CHUNK) {
      const chunk = targets.slice(i, i + ANSWER_CHUNK);
      try {
        const data = await api<{ answers: Record<string, string> }>("/api/answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            courseId: course.id,
            unitId: uid,
            questions: chunk.map((q) => ({ id: q.id, number: q.number, text: q.text })),
          }),
        });
        const got = data.answers ?? {};
        failed += chunk.filter((q) => !got[q.id]).length;
        updateAnswers((prev) => {
          const next = { ...prev };
          for (const [qid, text] of Object.entries(got)) {
            const k = answerKey(uid, qid);
            if (overwrite || !next[k]?.trim()) next[k] = text;
          }
          return next;
        });
        await saveUnitAnswers(uid);
      } catch (err) {
        failed += chunk.length;
        const message = err instanceof Error ? err.message : "Could not write answers.";
        setAnswerErrors((prev) => ({ ...prev, [uid]: message }));
      } finally {
        setAnswering((prev) => {
          const next = new Set(prev);
          chunk.forEach((q) => next.delete(answerKey(uid, q.id)));
          return next;
        });
      }
    }
    if (failed > 0) {
      setAnswerErrors((prev) => ({
        ...prev,
        [uid]: prev[uid] ?? `${failed} answers could not be written. Press the button again to fill them`,
      }));
    }
  }

  function displayName(values: Record<string, string>, index: number) {
    const named = fields.find((f) => /name/i.test(f.label) && values[f.id]?.trim());
    const any = named ?? fields.find((f) => values[f.id]?.trim());
    return any ? values[any.id].trim() : `Student ${index + 1}`;
  }

  async function writeOne(row: Row, meta: JobMeta) {
    const unit = units.find((u) => u.id === meta.unitId);
    if (!course || !unit) return;
    const key = jobKey(meta.rowId, meta.unitId);
    setResults((r) => ({ ...r, [key]: { status: "writing", ...meta } }));
    const body: GenerateRequest = {
      courseId: course.id,
      unitId: unit.id,
      fields: unit.assessment.fields,
      // This unit's own field ids, filled from the merged columns.
      student: Object.fromEntries(unit.assessment.fields.map((f) => [f.id, row.values[fieldKey(f.label)] ?? ""])),
      level: meta.level,
      country: meta.country,
      questions: unit.assessment.questions.map((q) => ({
        number: q.number,
        text: q.text,
        answer: answersRef.current[answerKey(unit.id, q.id)]?.trim() ?? "",
      })),
      variant: meta.variant,
    };
    try {
      const data = await api<{ content: string }>("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setResults((r) => ({ ...r, [key]: { status: "done", content: data.content, ...meta } }));
    } catch (err) {
      const error = err instanceof Error ? err.message : "Writing failed.";
      setResults((r) => ({ ...r, [key]: { status: "error", error, ...meta } }));
    }
  }

  async function runQueue(queue: { row: Row; meta: JobMeta }[]) {
    setRunning(true);
    let next = 0;
    const worker = async () => {
      while (next < queue.length) {
        const job = queue[next++];
        await writeOne(job.row, job.meta);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    setRunning(false);
  }

  function generateAll() {
    const queue = filledRows.flatMap((row, i) => {
      const snapshot = { ...row, values: { ...row.values } };
      const name = displayName(row.values, rows.indexOf(row));
      return eligible.map((u) => ({
        row: snapshot,
        // `variant` gives each student a different way of building answers.
        meta: { rowId: row.id, unitId: u.id, name, unitCode: u.code, unitTitle: u.title, level, country, variant: i },
      }));
    });
    setResults(
      Object.fromEntries(queue.map((j) => [jobKey(j.meta.rowId, j.meta.unitId), { status: "queued", ...j.meta }])),
    );
    setOrder(queue.map((j) => jobKey(j.meta.rowId, j.meta.unitId)));
    setReading(null);
    setTab("copies");
    void runQueue(queue);
  }

  function retry(r: Result) {
    const row = rows.find((x) => x.id === r.rowId);
    if (!row) return;
    const { rowId, unitId: uid, name, unitCode, unitTitle, level: lv, country: ct, variant } = r;
    void runQueue([
      { row: { ...row, values: { ...row.values } }, meta: { rowId, unitId: uid, name, unitCode, unitTitle, level: lv, country: ct, variant } },
    ]);
  }

  const exportItem = (r: DoneResult, withFolder: boolean): ExportItem => ({
    fileName: safeFileName(withFolder ? `${r.unitCode} - ${r.unitTitle}` : `${r.unitCode} - ${r.unitTitle} - ${r.name}`),
    markdown: r.content,
    folder: withFolder ? safeFileName(r.name) : undefined,
  });

  function downloadStudent(rowId: string) {
    const mine = doneList.filter((r) => r.rowId === rowId);
    if (mine.length === 1) void downloadDocx(exportItem(mine[0], false));
    else if (mine.length > 1) void downloadZip(mine.map((r) => exportItem(r, false)), safeFileName(mine[0].name));
  }

  const readResult = reading ? results[reading] : undefined;

  if (courses.length === 0 || !course) {
    return (
      <div className="mx-auto max-w-[560px] px-6 py-16">
        <p className="font-serif text-[26px] leading-9">Start with a course</p>
        <p className="mt-2 text-[15px] leading-6 text-ink-2">
          Create a course, add its units and upload each unit’s assessment. Then come back here to write them for
          your students
        </p>
        <Link href="/courses" className={`${btnPrimary} mt-6`}>
          Go to Courses
        </Link>
      </div>
    );
  }

  return (
    <div
      className="grid min-h-0 flex-1 grid-rows-[auto_auto] overflow-y-auto lg:grid-cols-[var(--panel)_1fr] lg:grid-rows-1 lg:overflow-hidden"
      style={{ "--panel": `${panelWidth}px` } as CSSProperties}
    >
      {/* Controls */}
      <aside className="relative flex min-h-0 flex-col border-line bg-card lg:border-r">
        <ResizeHandle width={panelWidth} onChange={setPanelWidth} />
        <div className="flex-1 space-y-8 px-5 py-6 lg:overflow-y-auto">
          <Section index={1} title="Course">
            <div className="space-y-3">
              <SelectBox ariaLabel="Course" value={courseId} onChange={changeCourse} disabled={running}>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </SelectBox>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  label="Which units"
                  value={scope}
                  onChange={(v) => !running && setScope(v)}
                  options={[
                    { value: "all", label: "All units" },
                    { value: "one", label: "One unit" },
                  ]}
                />
                <span className="font-mono text-[12px] tabular-nums text-ink-3">
                  {courseReady.length} of {course.units.length} units ready
                </span>
              </div>
              {scope === "one" && (
                <SelectBox ariaLabel="Unit" value={oneUnitId} onChange={setUnitId} disabled={running}>
                  {course.units.map((u) => (
                    <option key={u.id} value={u.id} disabled={!u.assessment}>
                      {u.code} · {u.title}
                      {u.assessment ? "" : " (no assessment)"}
                    </option>
                  ))}
                </SelectBox>
              )}
              {missingUnits.length > 0 && (
                <Hint>
                  {missingUnits.length === 1 ? "1 unit has" : `${missingUnits.length} units have`} no assessment and
                  will be skipped: {missingUnits.map((u) => u.code).join(", ")}.{" "}
                  <Link href="/courses" className="text-accent underline underline-offset-2">
                    Upload in Courses
                  </Link>
                </Hint>
              )}
            </div>
          </Section>

          <Section
            index={2}
            title="Students"
            meta={units.length ? `${filledRows.length} of ${rows.length} filled` : undefined}
          >
            {units.length ? (
              <StudentsTable
                fields={fields}
                rows={rows}
                setRows={setRows}
                progress={progress}
                onOpen={(rowId) => {
                  setTab("copies");
                  setReading(null);
                  setHighlightRow(rowId);
                }}
              />
            ) : (
              <Hint>Choose a course with at least one uploaded assessment. Its student details become the columns here</Hint>
            )}
          </Section>

          <Section index={3} title="Writing style">
            <StyleControls
              level={level}
              setLevel={setLevel}
              countryChoice={countryChoice}
              setCountryChoice={setCountryChoice}
              customCountry={customCountry}
              setCustomCountry={setCustomCountry}
            />
          </Section>
        </div>

        <div className="shrink-0 border-t border-line bg-card px-5 py-4">
          <button type="button" className={`${btnPrimary} w-full`} disabled={!canGenerate} onClick={generateAll}>
            {running && <SpinnerIcon />}
            {running
              ? `Writing ${doneList.length} of ${resultList.length}`
              : jobCount > 0
                ? `Write ${jobCount} ${jobCount === 1 ? "copy" : "copies"}`
                : "Write copies"}
          </button>
          {doneList.length > 0 && (
            <button
              type="button"
              className={`${btnSecondary} mt-2 h-10 w-full`}
              disabled={running}
              onClick={() =>
                void downloadZip(
                  doneList.map((r) => exportItem(r, true)),
                  safeFileName(`${course.code} assessments`),
                )
              }
            >
              <DownloadIcon className="text-ink-3" />
              Download all {doneList.length} copies, one folder per student
            </button>
          )}
          <p className="mt-2 text-[12px] leading-4 text-ink-3">
            {units.length === 0
              ? "No unit with an assessment selected"
              : filledRows.length === 0
                ? "Fill in at least one student to start"
                : eligible.length === 0
                  ? "Write answers in Questions first"
                  : `${filledRows.length} ${filledRows.length === 1 ? "student" : "students"} × ${eligible.length} ${eligible.length === 1 ? "unit" : "units"}${
                      eligible.length < units.length ? `, ${units.length - eligible.length} skipped with no answers` : ""
                    }`}
          </p>
        </div>
      </aside>

      {/* Right side */}
      <section aria-label="Questions and copies" className="flex min-h-[720px] flex-col bg-desk lg:min-h-0">
        <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-page/80 px-5">
          {readResult?.status === "done" ? (
            <>
              <button type="button" className={btnGhost} onClick={() => setReading(null)}>
                Copies
              </button>
              <span className="text-ink-3">/</span>
              <span className="truncate text-[13px] font-medium">{readResult.name}</span>
              <span className="hidden font-mono text-[12px] text-ink-3 sm:inline">
                {readResult.unitCode} · Level {readResult.level} · {readResult.country}
              </span>
              <button
                type="button"
                className={`${btnSecondary} ml-auto`}
                onClick={() => void downloadDocx(exportItem(readResult, false))}
              >
                <DownloadIcon className="text-ink-3" />
                .docx
              </button>
            </>
          ) : (
            <div role="tablist" aria-label="View" className="flex items-center gap-1">
              <TabButton selected={tab === "questions"} onClick={() => setTab("questions")}>
                Questions
              </TabButton>
              <TabButton selected={tab === "copies"} onClick={() => setTab("copies")}>
                Copies
                {resultList.length > 0 && (
                  <span className="font-mono text-[12px] tabular-nums text-ink-3">
                    {doneList.length}/{resultList.length}
                  </span>
                )}
              </TabButton>
            </div>
          )}
        </div>

        <div className="flex-1 px-4 py-8 sm:px-8 lg:overflow-y-auto">
          {readResult?.status === "done" ? (
            <div key={reading} className="rise">
              <Paper markdown={readResult.content} />
            </div>
          ) : tab === "copies" ? (
            <CopiesPanel
              results={resultList}
              highlightRow={highlightRow}
              running={running}
              onRead={(r) => setReading(jobKey(r.rowId, r.unitId))}
              onDownload={(r) => void downloadDocx(exportItem(r, false))}
              onDownloadStudent={downloadStudent}
              onRetry={retry}
            />
          ) : units.length === 0 ? (
            <div className="mx-auto max-w-[520px] py-12 text-center">
              <p className="font-serif text-[22px] leading-8">No assessment to show</p>
              <p className="mt-2 text-[14px] leading-6 text-ink-3">
                Upload assessments for this course’s units in Courses
              </p>
            </div>
          ) : (
            <UnitsPanel
              units={units}
              answers={answers}
              setAnswer={(k, text) => updateAnswers((prev) => ({ ...prev, [k]: text }))}
              onAnswerBlur={(uid) => void saveUnitAnswers(uid)}
              answering={answering}
              answerErrors={answerErrors}
              expanded={units.length === 1 ? new Set([units[0].id]) : expanded}
              setExpanded={setExpanded}
              onWrite={writeAnswers}
              disabled={running}
            />
          )}
        </div>
      </section>
    </div>
  );
}
