"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CourseInfo } from "@/lib/course-types";
import { LIMITS, type GenerateRequest, type GenerateResponse, type StudentField } from "@/lib/types";
import { readsTheSame } from "@/lib/copy-check";
import { AREA_NAMES, isStateCode, type StateCode } from "@/lib/state-laws";
import { copyVariant, type EnglishLevel } from "@/lib/writing-style";
import { downloadDocx, downloadZip, fillsWordFile, loadUploadedFile, safeFileName, type ExportItem, type ExportReport } from "@/lib/export-docx";
import { SIGNATURE_TOKEN, type Signatures } from "@/lib/markdown";
import { CheckIcon, DownloadIcon, SpinnerIcon } from "../icons";
import { Modal } from "../unit-modal";
import { api, btnPrimary, btnSecondary, card, glassBar, Hint, Segmented, SelectBox } from "../ui";
import { CopiesPanel, jobKey, type DoneResult, type JobMeta, type Result } from "./copies-panel";
import { BRIEF_KEY, LEVEL_KEY, STATE_KEY, type GlobalBrief, formatDate, isDateField, isOptionalField, isSignatureField, newRow, StudentsTable, trainerForRow, type Row, type RowProgress } from "./students-table";
import { answerKey, UnitsPanel, type ReadyUnit } from "./units-panel";
import { SavedAnswersModal } from "./saved-answers-modal";
import { createTypewriter, liveFraction, streamAnswers, waitingFraction } from "./live-answers";
import { CopyEditor } from "./copy-editor";
import { formatFieldValue, isMainStudentField } from "@/lib/fields";
import { isTrainerField, trainerBlock, trainerFieldValue, type TrainerInfo } from "@/lib/trainer-types";

const CONCURRENCY = 3;
/** How often a copy that reads the same as another student's is sent back. */
const SAME_ROUNDS = 1;
/** Questions sent per /api/answer request. */
const ANSWER_CHUNK = 8;
/** /api/answer requests running at once for one unit. */
const ANSWER_PARALLEL = 3;

type Scope = "all" | "one";
const STEPS = ["Course", "Students", "Answers", "Write"] as const;

/** Same detail in different units ("Student Name", "student name") becomes one column. */
const fieldKey = (label: string) =>
  label
    .toLowerCase()
    .replace(/[’']s\b/g, "") // "Student's name" and "Student Name" are the same detail
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "") || "field";

function mergeFields(units: ReadyUnit[]): StudentField[] {
  const merged = new Map<string, StudentField>();
  for (const u of units) {
    for (const f of u.assessment.fields) {
      const id = fieldKey(f.label);
      const seen = merged.get(id);
      // The same detail in several units: keep the version that knows how it is filled in (newer scans).
      if (!seen || (!seen.kind && f.kind)) merged.set(id, { ...f, id });
    }
  }
  return [...merged.values()];
}

/** Saved answers per unit: earlier AI work the user can choose to load. Nothing is filled in automatically. */
export type Library = Record<string, { answers: Record<string, string>; savedAt?: string }>;

function libraryFrom(courses: CourseInfo[]): Library {
  const out: Library = {};
  for (const c of courses)
    for (const u of c.units)
      if (Object.keys(u.answers ?? {}).length) out[u.id] = { answers: u.answers, savedAt: u.answersSavedAt };
  return out;
}

const isReady = (u: CourseInfo["units"][number]): u is ReadyUnit => Boolean(u.assessment);

/** The Write page: four steps, one at a time. */
export function WriteWorkspace({ initialCourses, trainers }: { initialCourses: CourseInfo[]; trainers: TrainerInfo[] }) {
  // The page may come from the browser's cache, so details added or removed in Courses since then
  // would be missing: read the courses again when the page opens.
  const [courses, setCourses] = useState(initialCourses);
  useEffect(() => {
    let alive = true;
    api<{ courses: CourseInfo[] }>("/api/courses")
      .then((res) => alive && setCourses(res.courses))
      .catch(() => undefined); // keep what the page came with
    return () => {
      alive = false;
    };
  }, []);
  const [step, setStep] = useState(0);
  // Nothing is chosen until the user picks a course.
  const [courseId, setCourseId] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [unitId, setUnitId] = useState("");

  const course = courses.find((c) => c.id === courseId);
  const courseReady = course?.units.filter(isReady) ?? [];
  // In "One unit" mode nothing is chosen until the user picks a unit.
  const oneUnitId = course?.units.some((u) => u.id === unitId) ? unitId : "";
  const scoped = !course ? [] : scope === "all" ? course.units : course.units.filter((u) => u.id === oneUnitId);
  const units = scoped.filter(isReady);
  const missingUnits = scoped.filter((u) => !u.assessment);
  // Columns in the students table are the student's own details; the trainer's details in the
  // documents (name, signature…) are filled from the chosen trainer's profile instead.
  // The trainer for all students; a student can have their own (see TRAINER_KEY), like the brief.
  const [trainerId, setTrainerId] = useState("");
  const allFields = mergeFields(units);
  // The student's own details are the table's columns, each one required. Supervisor details and blanks
  // inside tasks are optional and filled in from a student's "More" popup. Signatures there stay blank:
  // a supervisor signs their own part.
  const fields = allFields.filter((f) => !isTrainerField(f) && isMainStudentField(f));
  const moreFields = allFields.filter((f) => !isTrainerField(f) && !isMainStudentField(f) && !isSignatureField(f));
  const trainerFields = allFields.filter(isTrainerField);

  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  // The brief for all students carries the default English level and state.
  const [globalBrief, setGlobalBrief] = useState<GlobalBrief>({ text: "", level: 3, state: "" });
  /** A student's own level and state, or the ones from the brief for all students. */
  const styleFor = (row: Row): { level: EnglishLevel; state: StateCode | "" } => ({
    level: row.values[LEVEL_KEY] ? (Number(row.values[LEVEL_KEY]) as EnglishLevel) : globalBrief.level,
    state: isStateCode(row.values[STATE_KEY]) ? row.values[STATE_KEY] : globalBrief.state,
  });
  const briefFor = (row: Row) =>
    [globalBrief.text.trim(), row.values[BRIEF_KEY]?.trim() ?? ""].filter(Boolean).join("\n\n");

  // Answers, keyed "unitId:questionId". The ref mirrors state so saves never send stale answers.
  // Answers start empty every time; earlier work is loaded only when the user picks it.
  const [answers, setAnswersState] = useState<Record<string, string>>({});
  const [library, setLibrary] = useState<Library>(() => libraryFrom(initialCourses));
  const [libraryOpen, setLibraryOpen] = useState(false);
  const answersRef = useRef(answers);
  const updateAnswers = (change: (prev: Record<string, string>) => Record<string, string>) => {
    answersRef.current = change(answersRef.current);
    setAnswersState(answersRef.current);
  };
  const [answering, setAnswering] = useState<Set<string>>(new Set());
  // How far along each answer being written is (0 to 1), for the progress bars.
  const [liveProgress, setLiveProgress] = useState<Record<string, number>>({});
  const [answerErrors, setAnswerErrors] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const [results, setResults] = useState<Record<string, Result>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const editorDirty = useRef(false);
  const [highlightRow, setHighlightRow] = useState<string | null>(null);

  const savedUnits = units.filter((u) => Object.keys(library[u.id]?.answers ?? {}).length > 0);

  const answeredIn = (u: ReadyUnit) =>
    u.assessment.questions.filter((q) => answers[answerKey(u.id, q.id)]?.trim()).length;
  // A unit with questions needs at least one answer; only answered questions go into the copies.
  const eligible = units.filter((u) => u.assessment.questions.length === 0 || answeredIn(u) > 0);
  const filledRows = rows.filter((r) => fields.some((f) => r.values[f.id]?.trim()));
  // A student that has been started must have every detail the assessments ask for, signature included.
  const missingFor = (r: Row) => {
    const missing = fields.filter((f) => !isOptionalField(f) && !r.values[f.id]?.trim()).map((f) => f.label);
    if (trainerFields.length > 0) {
      const t = trainerForRow(r, trainers, trainerId);
      if (!t) missing.push(`a trainer (the assessment asks for ${trainerFields.map((f) => f.label).join(", ")})`);
      else {
        const gaps = trainerFields.filter((f) => !trainerFieldValue(f, t, "date"));
        if (gaps.length) missing.push(`${gaps.map((f) => f.label).join(", ")} in ${t.name}’s profile (add it in Trainers)`);
      }
    }
    return missing;
  };
  const incompleteRows = filledRows.filter((r) => missingFor(r).length > 0);
  const studentsReady = filledRows.length > 0 && incompleteRows.length === 0;
  const jobCount = filledRows.length * eligible.length;
  const canGenerate = jobCount > 0 && !running && answering.size === 0;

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

  // Which steps can be opened: each one needs the step before it to be complete.
  const stepReady = [true, units.length > 0, units.length > 0 && studentsReady, eligible.length > 0 && studentsReady];
  const canOpen = (i: number) => stepReady.slice(0, i + 1).every(Boolean);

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
      setLibrary((prev) => ({
        ...prev,
        [uid]: { answers: { ...prev[uid]?.answers, ...unitAnswers }, savedAt: new Date().toISOString() },
      }));
    } catch {
      // Saving is best effort; the answers are still on screen and used for writing.
    }
  }

  /** Asks the AI to answer questions of one unit, a few at a time, filling boxes as results arrive. */
  // Answers follow the brief for all students, plus the student's own brief when only one student is filled in.
  // With several students, each student's own brief is applied to their copy instead.
  const singleStudent = filledRows.length === 1 ? filledRows[0] : undefined;
  const answerBrief = singleStudent ? briefFor(singleStudent) : globalBrief.text.trim();
  // The level and state the answers are written in: the student's own when there is one student.
  const answerStyle = singleStudent ? styleFor(singleStudent) : { level: globalBrief.level, state: globalBrief.state };

  async function writeAnswers(uid: string, questionIds: string[], overwrite: boolean) {
    const unit = units.find((u) => u.id === uid);
    if (!course || !unit || questionIds.length === 0) return;
    const targets = unit.assessment.questions.filter((q) => questionIds.includes(q.id));
    const keys = targets.map((q) => answerKey(uid, q.id));
    setAnswerErrors(({ [uid]: _old, ...rest }) => (void _old, rest));
    setAnswering((prev) => new Set([...prev, ...keys]));
    setExpanded((prev) => new Set(prev).add(uid));

    let failed = 0;
    const chunks: (typeof targets)[] = [];
    for (let i = 0; i < targets.length; i += ANSWER_CHUNK) chunks.push(targets.slice(i, i + ANSWER_CHUNK));
    const runChunk = async (chunk: typeof targets) => {
      // Boxes this run may fill: all of them when rewriting, otherwise only the empty ones.
      const claimed = chunk.filter((q) => overwrite || !answersRef.current[answerKey(uid, q.id)]?.trim());
      const before = Object.fromEntries(claimed.map((q) => [q.id, answersRef.current[answerKey(uid, q.id)] ?? ""]));
      const setBoxes = (texts: Record<string, string>) =>
        updateAnswers((prev) => {
          const next = { ...prev };
          for (const q of claimed) if (q.id in texts) next[answerKey(uid, q.id)] = texts[q.id];
          return next;
        });
      // A rewrite starts from an empty box, so the new answer is seen being written.
      if (overwrite) setBoxes(Object.fromEntries(claimed.map((q) => [q.id, ""])));
      // Words are typed into the boxes at a steady pace; the bars move with the words, or with time while
      // the AI is still thinking, so nothing ever looks stuck.
      const typewriter = createTypewriter(setBoxes);
      const started = Date.now();
      const showProgress = () =>
        setLiveProgress((prev) => {
          const next = { ...prev };
          for (const q of chunk) {
            const k = answerKey(uid, q.id);
            next[k] = Math.max(prev[k] ?? 0, waitingFraction(Date.now() - started), liveFraction(typewriter.shownLength(q.id)));
          }
          return next;
        });
      const progressTimer = setInterval(showProgress, 250);
      try {
        const got = await streamAnswers(
          {
            courseId: course.id,
            unitId: uid,
            questions: chunk.map((q) => ({ id: q.id, number: q.number, text: q.text })),
            brief: answerBrief,
            level: answerStyle.level,
            state: answerStyle.state,
            // Each unit is written its own way, so one student's units do not read alike.
            variant: copyVariant(0, units.indexOf(unit)),
          },
          (partial) => typewriter.setTarget(partial),
        );
        failed += chunk.filter((q) => !got[q.id]).length;
        // Type out the rest, then set the final, checked answers; a box the AI did not answer goes back.
        await typewriter.finish(Object.fromEntries(claimed.filter((q) => got[q.id]).map((q) => [q.id, got[q.id]])));
        setBoxes(Object.fromEntries(claimed.map((q) => [q.id, got[q.id] ?? before[q.id]])));
        // Fill the bars to the end and let them show it for a moment before they go.
        clearInterval(progressTimer);
        setLiveProgress((prev) => {
          const next = { ...prev };
          for (const q of chunk) next[answerKey(uid, q.id)] = 1;
          return next;
        });
        await Promise.all([saveUnitAnswers(uid), new Promise((done) => setTimeout(done, 400))]);
      } catch (err) {
        typewriter.stop();
        setBoxes(before);
        failed += chunk.length;
        const message = err instanceof Error ? err.message : "Could not write answers.";
        setAnswerErrors((prev) => ({ ...prev, [uid]: message }));
      } finally {
        clearInterval(progressTimer);
        setAnswering((prev) => {
          const next = new Set(prev);
          chunk.forEach((q) => next.delete(answerKey(uid, q.id)));
          return next;
        });
        setLiveProgress((prev) => {
          const next = { ...prev };
          chunk.forEach((q) => delete next[answerKey(uid, q.id)]);
          return next;
        });
      }
    };
    // A few chunks are written side by side, so long units fill in several places at once.
    let nextChunk = 0;
    const worker = async () => {
      while (nextChunk < chunks.length) await runChunk(chunks[nextChunk++]);
    };
    await Promise.all(Array.from({ length: Math.min(ANSWER_PARALLEL, chunks.length) }, worker));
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

  /** Finished answers per unit and student, so every new copy can be compared with the ones before it. */
  const finished = useRef(new Map<string, Map<string, string[]>>());

  /**
   * Writes one copy. Answers that read the same as another student's are written again; the others keep
   * their wording. Comparing is plain code, so it costs nothing when all copies are different.
   */
  async function writeDistinct(body: GenerateRequest, meta: JobMeta): Promise<{ content: string; notes: string[] }> {
    const send = (questions: GenerateRequest["questions"]) =>
      api<GenerateResponse>("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, questions }),
      }, `Writing ${meta.name} · ${meta.unitCode}`);
    let data = await send(body.questions);
    if (!meta.reword) return data;

    const unitCopies = finished.current.get(meta.unitId) ?? new Map<string, string[]>();
    finished.current.set(meta.unitId, unitCopies);
    const others = (i: number) =>
      [...unitCopies].filter(([rowId]) => rowId !== meta.rowId).map(([, answers]) => answers[i]).filter(Boolean);
    const sameAsOthers = () =>
      data.answers.flatMap((answer, i) => (answer && others(i).some((o) => readsTheSame(o, answer)) ? [i] : []));

    let same = sameAsOthers();
    for (let round = 0; same.length > 0 && round < SAME_ROUNDS; round++) {
      try {
        data = await send(
          body.questions.map((q, i) =>
            same.includes(i)
              ? { ...q, taken: [...new Set(others(i))].slice(-LIMITS.taken) }
              : { ...q, keep: data.answers[i] || undefined },
          ),
        );
      } catch {
        break; // the copy in hand is complete: keep it and say what is the same
      }
      same = sameAsOthers();
    }
    unitCopies.set(meta.rowId, data.answers);
    return {
      content: data.content,
      notes: [...data.notes, ...same.map((i) => `Question ${body.questions[i].number}: it reads the same as another student’s answer.`)],
    };
  }

  async function writeOne(row: Row, meta: JobMeta) {
    const unit = units.find((u) => u.id === meta.unitId);
    if (!course || !unit) return;
    const rowTrainer = trainerForRow(row, trainers, trainerId);
    const today = formatDate(new Date().toISOString().slice(0, 10));
    const key = jobKey(meta.rowId, meta.unitId);
    setResults((r) => ({ ...r, [key]: { status: "writing", ...meta } }));
    const body: GenerateRequest = {
      courseId: course.id,
      unitId: unit.id,
      fields: unit.assessment.fields,
      // This unit's own field ids, filled from the merged columns.
      student: Object.fromEntries(
        unit.assessment.fields.map((f) => {
          const value = row.values[fieldKey(f.label)] ?? "";
          // The AI only sees a placeholder; the signature image is added in the preview and Word file.
          // The trainer's details come from their profile, never from the table.
          if (isTrainerField(f)) return [f.id, rowTrainer ? trainerFieldValue(f, rowTrainer, today) : ""];
          // Only the student's own signature becomes their signature image; others stay blank.
          if (isSignatureField(f)) return [f.id, value && isMainStudentField(f) ? SIGNATURE_TOKEN : ""];
          // In the document's own style: dates as DD/MM/YYYY, ticked boxes, numbered lists.
          return [f.id, isDateField(f) ? formatDate(value) : formatFieldValue(f, value)];
        }),
      ),
      brief: briefFor(row),
      level: meta.level,
      state: meta.state,
      questions: unit.assessment.questions.map((q) => ({
        number: q.number,
        text: q.text,
        answer: answersRef.current[answerKey(unit.id, q.id)]?.trim() ?? "",
      })),
      variant: meta.variant,
      // One student: the answers were already written in their brief, level and state,
      // so the copy is built from them as they are, with no second AI call.
      reword: meta.reword,
    };
    try {
      const { content, notes } = await writeDistinct(body, meta);
      setResults((r) => ({ ...r, [key]: { status: "done", content, notes, ...meta } }));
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
    finished.current.clear();
    const queue = filledRows.flatMap((row, i) => {
      const snapshot = { ...row, values: { ...row.values } };
      const name = displayName(row.values, rows.indexOf(row));
      return eligible.map((u) => ({
        row: snapshot,
        // `variant` gives each student, and each unit of a student, a different way of building answers and different examples.
        meta: {
          rowId: row.id,
          unitId: u.id,
          name,
          unitCode: u.code,
          unitTitle: u.title,
          ...styleFor(row),
          variant: copyVariant(i, units.indexOf(u)),
          reword: filledRows.length > 1,
          signature: fields.filter((f) => isSignatureField(f) && !isOptionalField(f)).map((f) => row.values[f.id]).find(Boolean),
          trainer: ((t) => {
            if (!t) return undefined;
            const block = trainerBlock(t);
            // When the document has its own trainer fields they are filled in place, so no extra section is added.
            return u.assessment.fields.some(isTrainerField) ? { ...block, markdown: "" } : block;
          })(trainerForRow(row, trainers, trainerId)),
        },
      }));
    });
    setResults(
      Object.fromEntries(queue.map((j) => [jobKey(j.meta.rowId, j.meta.unitId), { status: "queued", ...j.meta }])),
    );
    setOrder(queue.map((j) => jobKey(j.meta.rowId, j.meta.unitId)));
    setReading(null);
    void runQueue(queue);
  }

  function retry(r: Result) {
    const row = rows.find((x) => x.id === r.rowId);
    if (!row) return;
    const { rowId, unitId: uid, name, unitCode, unitTitle, level: lv, state, variant, signature, trainer: tr, reword } = r;
    void runQueue([
      {
        row: { ...row, values: { ...row.values } },
        meta: { rowId, unitId: uid, name, unitCode, unitTitle, level: lv, state, variant, signature, trainer: tr, reword },
      },
    ]);
  }

  const exportItem = (r: DoneResult, withFolder: boolean): ExportItem => {
    // A Word assessment is filled in itself: the answers go into its own boxes, the rest stays as it is.
    const a = course?.units.find((u) => u.id === r.unitId)?.assessment;
    const template =
      course && a && fillsWordFile(a)
        ? { load: loadUploadedFile(course.id, r.unitId, a.uploadedAt), questions: a.questions, fields: a.fields }
        : undefined;
    return {
      fileName: safeFileName(withFolder ? `${r.unitCode} - ${r.unitTitle}` : `${r.unitCode} - ${r.unitTitle} - ${r.name}`),
      // In the document itself the trainer's details go in its own blanks, so no extra section is added.
      markdown: template ? r.content : withTrainer(r.content, r),
      folder: withFolder ? safeFileName(r.name) : undefined,
      signatures: signaturesOf(r),
      template,
    };
  };

  // What the last download could not place in the document, or why it failed.
  const [exportNote, setExportNote] = useState<string | null>(null);
  function runExport(job: Promise<ExportReport>) {
    setExportNote(null);
    job
      .then((report) => {
        const missed = [...new Set(report.flatMap((r) => r.missed))];
        if (missed.length) {
          setExportNote(`Left blank, because the document has no space for them: ${missed.slice(0, 12).join(", ")}${missed.length > 12 ? ` and ${missed.length - 12} more` : ""}.`);
        }
      })
      .catch((err) => setExportNote(err instanceof Error ? `Download failed: ${err.message}` : "Download failed."));
  }

  function downloadStudent(rowId: string) {
    const mine = doneList.filter((r) => r.rowId === rowId);
    if (mine.length === 1) runExport(downloadDocx(exportItem(mine[0], false)));
    else if (mine.length > 1) runExport(downloadZip(mine.map((r) => exportItem(r, false)), safeFileName(mine[0].name)));
  }

  const readResult = reading ? results[reading] : undefined;

  if (courses.length === 0) {
    return (
      <main className="flex-1">
        <div className="mx-auto max-w-[980px] px-6 py-20 text-center">
          <h1 className="font-display text-[40px] font-semibold leading-[1.1]">Start with a course</h1>
          <p className="mx-auto mt-4 max-w-[34rem] text-[21px] leading-[1.38] text-ink-2">
            Create a course, add its units and upload each unit’s assessment. Then come back here to write them for
            your students.
          </p>
          <Link href="/courses" className={`${btnPrimary} mt-8`}>
            Go to Courses
          </Link>
        </div>
      </main>
    );
  }

  const stepHint = [
    "",
    !course
      ? "Select a course to continue"
      : scope === "one" && !oneUnitId
        ? "Select a unit to continue"
        : units.length === 0
          ? "This course has no uploaded assessment yet"
          : "",
    filledRows.length === 0
      ? "Fill in at least one student to continue"
      : incompleteRows.length > 0
        ? `Student ${rows.indexOf(incompleteRows[0]) + 1} is missing: ${missingFor(incompleteRows[0]).join(", ")}`
        : "",
    eligible.length === 0 ? "Write answers first. Only answered questions go into the copies" : "",
  ][step + 1 < STEPS.length ? step + 1 : 0];
  const canContinue = step < STEPS.length - 1 && canOpen(step + 1);

  return (
    <main className="flex-1">
      {/* Frosted sub-nav with the steps: the page scrolls underneath it. */}
      <div className={`sticky top-14 z-30 md:top-0 ${glassBar}`}>
        <div className="mx-auto flex min-h-[52px] max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-2 px-6 lg:px-8 py-2">
          <h1 className="text-[21px] font-semibold leading-[1.19]">Write</h1>
          <ol className="flex flex-wrap gap-1" aria-label="Steps">
          {STEPS.map((label, i) => {
            const current = i === step;
            const done = i < step;
            const open = canOpen(i);
            return (
              <li key={label}>
                <button
                  type="button"
                  disabled={!open}
                  aria-current={current ? "step" : undefined}
                  onClick={() => setStep(i)}
                  className={`inline-flex h-8 items-center gap-2 rounded-full px-3 text-[14px] transition-[background-color,color,transform] duration-150 active:scale-95 disabled:pointer-events-none ${
                    current
                      ? "bg-ink text-white"
                      : open
                        ? "text-ink hover:bg-black/[0.05]"
                        : "text-ink-3 opacity-60"
                  }`}
                >
                  <span
                    className={`flex size-5 items-center justify-center rounded-full text-[12px] ${
                      current ? "bg-white text-ink" : done ? "bg-accent text-white" : "bg-raised text-ink-3"
                    }`}
                  >
                    {done ? <CheckIcon width={12} height={12} /> : i + 1}
                  </span>
                  {label}
                </button>
              </li>
            );
          })}
          </ol>
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] px-6 lg:px-8 pb-24 pt-8">
        <p className="text-[17px] text-ink-3">
          {course ? `${course.name} · ` : "No course selected · "}{units.length} {units.length === 1 ? "unit" : "units"}
          {filledRows.length > 0 && ` · ${filledRows.length} ${filledRows.length === 1 ? "student" : "students"}`}
        </p>

        <div key={step} className={`rise mt-6 p-6 sm:p-8 ${card}`}>
          {step === 0 && (
            <StepBody title="Choose a course" lead="Write every unit at once, or just one.">
              <div className="space-y-6">
                <SelectBox ariaLabel="Course" value={courseId} onChange={changeCourse} disabled={running}>
                  <option value="" disabled>
                    Select a course
                  </option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </SelectBox>
                {course && (
                <>
                <Segmented
                  label="Which units"
                  value={scope}
                  onChange={(v) => !running && setScope(v)}
                  options={[
                    { value: "all", label: "All units", detail: `${courseReady.length} ready to write` },
                    { value: "one", label: "One unit", detail: "Pick it from the list" },
                  ]}
                />
                {scope === "one" && (
                  <SelectBox ariaLabel="Unit" value={oneUnitId} onChange={setUnitId} disabled={running}>
                    <option value="" disabled>
                      Select a unit
                    </option>
                    {course.units.map((u) => (
                      <option key={u.id} value={u.id} disabled={!u.assessment}>
                        {u.code} · {u.title}
                        {u.assessment ? "" : " (no assessment)"}
                      </option>
                    ))}
                  </SelectBox>
                )}
                {scoped.length === 0 ? (
                  course.units.length === 0 && <Hint>This course has no units yet. Add them in Courses.</Hint>
                ) : (
                <ul className="divide-y divide-line rounded-[18px] border border-hairline">
                  {scoped.map((u) => (
                    <li key={u.id} className="flex items-center gap-4 px-5 py-4">
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] text-ink-3">{u.code}</div>
                        <div className="text-[17px]">{u.title}</div>
                      </div>
                      {u.assessment ? (
                        <span className="text-[14px] text-ink-3">{u.assessment.questions.length} questions</span>
                      ) : (
                        <span className="text-[14px] text-negative">No assessment, skipped</span>
                      )}
                    </li>
                  ))}
                </ul>
                )}
                {missingUnits.length > 0 && (
                  <p className="text-[14px] text-ink-3">
                    Upload the missing assessments in{" "}
                    <Link href="/courses" className="text-accent hover:underline">
                      Courses
                    </Link>
                    .
                  </p>
                )}
                </>
                )}
              </div>
            </StepBody>
          )}

          {step === 1 && (
            <StepBody
              title="Add your students"
              lead="These columns are the details your assessments ask for. Each student gets one copy per unit."
            >
              <StudentsTable
                fields={fields}
                moreFields={moreFields}
                rows={rows}
                setRows={setRows}
                progress={progress}
                globalBrief={globalBrief}
                setGlobalBrief={setGlobalBrief}
                trainers={trainers}
                globalTrainerId={trainerId}
                setGlobalTrainerId={setTrainerId}
                disabled={running}
                onOpen={(rowId) => {
                  setStep(3);
                  setHighlightRow(rowId);
                }}
              />
            </StepBody>
          )}

          {step === 2 && (
            <StepBody
              title="Check the answers"
              lead="The AI writes an answer for each question. Edit any you like. Every student gets them in their own words, so no two copies read the same."
            >
              <div className="mb-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={savedUnits.length === 0 || running}
                  onClick={() => setLibraryOpen(true)}
                >
                  Saved answers{savedUnits.length ? ` (${savedUnits.length})` : ""}
                </button>
                <span className="text-[14px] text-ink-3">
                  {savedUnits.length
                    ? "Earlier AI answers for these units. Pick which to use."
                    : "No saved answers for these units yet."}
                </span>
              </div>
              <p className="mb-6 text-[14px] text-ink-3">
                {filledRows.length === 1 && filledRows[0].values[BRIEF_KEY]?.trim()
                  ? `Answers follow ${displayName(filledRows[0].values, rows.indexOf(filledRows[0]))}’s brief${globalBrief.text.trim() ? " and the brief for all students" : ""}.`
                  : globalBrief.text.trim()
                    ? `Answers follow the brief for all students.${filledRows.length > 1 ? " Each student’s own brief is applied to their copy." : ""}`
                    : filledRows.length > 1
                      ? "Each student’s own brief is applied to their copy."
                      : "No brief added. Add one in Students to shape the answers."}
                {answerStyle.state
                  ? ` Laws and regulations follow ${AREA_NAMES[answerStyle.state]}.`
                  : " No state chosen: pick one in the brief so laws and regulations match your state."}
              </p>
              <UnitsPanel
                units={units}
                answers={answers}
                setAnswer={(k, text) => updateAnswers((prev) => ({ ...prev, [k]: text }))}
                onAnswerBlur={(uid) => void saveUnitAnswers(uid)}
                answering={answering}
                liveProgress={liveProgress}
                answerErrors={answerErrors}
                expanded={units.length === 1 ? new Set([units[0].id]) : expanded}
                setExpanded={setExpanded}
                onWrite={writeAnswers}
                disabled={running}
              />
            </StepBody>
          )}

          {step === 3 && (
            <StepBody
              title="Write the copies"
              lead={
                filledRows.length === 1
                  ? "The copy uses your answers exactly as they are now, so any edit you made shows in it. No extra AI is used."
                  : "The AI rewords the answers for each student in their own English level, state and brief, so no two copies read the same."
              }
            >
              <div className="space-y-8">

                <div className="flex flex-wrap items-center gap-4 rounded-[18px] bg-pearl px-5 py-4">
                  <p className="min-w-0 flex-1 text-[17px]">
                    {filledRows.length} {filledRows.length === 1 ? "student" : "students"} × {eligible.length}{" "}
                    {eligible.length === 1 ? "unit" : "units"} ={" "}
                    <span className="font-semibold">
                      {jobCount} {jobCount === 1 ? "copy" : "copies"}
                    </span>
                    {eligible.length < units.length && (
                      <span className="block text-[14px] text-ink-3">
                        {units.length - eligible.length} unit(s) skipped: no answers yet
                      </span>
                    )}
                    {answering.size > 0 && !running && (
                      // Say why the button waits, instead of leaving it greyed out with no reason.
                      <span className="mt-1 flex items-center gap-1.5 text-[14px] text-ink-3" role="status">
                        <SpinnerIcon width={14} height={14} className="text-accent" />
                        Waiting for the last answers to be written. Copies can start once they finish.
                      </span>
                    )}
                  </p>
                  <button type="button" className={btnPrimary} disabled={!canGenerate} onClick={generateAll}>
                    {running && <SpinnerIcon />}
                    {running ? `Writing ${doneList.length} of ${resultList.length}` : "Write copies"}
                  </button>
                </div>

                {resultList.length > 0 && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="text-[21px] font-semibold">Copies</h3>
                      <span className="text-[14px] text-ink-3">
                        {doneList.length} of {resultList.length} written
                      </span>
                      {doneList.length > 0 && (
                        <button
                          type="button"
                          className={`${btnSecondary} ml-auto`}
                          disabled={running}
                          onClick={() =>
                            runExport(
                              downloadZip(
                                doneList.map((r) => exportItem(r, true)),
                                safeFileName(`${course?.code ?? "Course"} assessments`),
                              ),
                            )
                          }
                        >
                          <DownloadIcon />
                          Download all
                        </button>
                      )}
                    </div>
                    {exportNote && (
                      <p className="text-[14px] text-ink-2" role="status">
                        {exportNote}
                      </p>
                    )}
                    <CopiesPanel
                      results={resultList}
                      highlightRow={highlightRow}
                      running={running}
                      onRead={(r) => setReading(jobKey(r.rowId, r.unitId))}
                      onDownload={(r) => runExport(downloadDocx(exportItem(r, false)))}
                      onDownloadStudent={downloadStudent}
                      onRetry={retry}
                    />
                  </div>
                )}
              </div>
            </StepBody>
          )}

          {/* Back / Continue */}
          <div className="mt-10 flex flex-wrap items-center gap-4 border-t border-line pt-6">
            {step > 0 && (
              <button type="button" className={`${btnSecondary} h-11 px-[22px] text-[17px]`} onClick={() => setStep(step - 1)}>
                Back
              </button>
            )}
            {stepHint && !canContinue && step < STEPS.length - 1 && (
              <span className="text-[14px] text-ink-3">{stepHint}</span>
            )}
            {step < STEPS.length - 1 && (
              <button
                type="button"
                className={`${btnPrimary} ml-auto`}
                disabled={!canContinue}
                onClick={() => setStep(step + 1)}
              >
                Continue
              </button>
            )}
          </div>
        </div>

        {missingUnits.length > 0 && step === 0 && (
          <div className="mt-6">
            <Hint>Units without an assessment are skipped when writing.</Hint>
          </div>
        )}
      </div>

      {libraryOpen && (
        <SavedAnswersModal
          units={savedUnits}
          library={library}
          onUse={(ids) => {
            updateAnswers((prev) => {
              const next = { ...prev };
              for (const uid of ids)
                for (const [qid, text] of Object.entries(library[uid]?.answers ?? {})) next[answerKey(uid, qid)] = text;
              return next;
            });
            setExpanded((prev) => new Set([...prev, ...ids]));
          }}
          onClose={() => setLibraryOpen(false)}
        />
      )}
      {readResult?.status === "done" && (
        <Modal
          eyebrow={`${readResult.unitCode} · Level ${readResult.level}${readResult.state ? ` · ${AREA_NAMES[readResult.state]} laws` : ""}`}
          title={readResult.name}
          onClose={() => {
            editorDirty.current = false;
            setReading(null);
          }}
          canClose={() => !editorDirty.current || confirm("You have unsaved changes. Close without saving them?")}
        >
          <CopyEditor
            key={reading}
            content={readResult.content}
            signatures={signaturesOf(readResult)}
            footer={readResult.trainer?.markdown || undefined}
            onDirtyChange={(d) => (editorDirty.current = d)}
            // Saved edits replace the copy, so every later download uses them.
            onSave={(content) => {
              const key = reading!;
              setResults((r) => (r[key]?.status === "done" ? { ...r, [key]: { ...r[key], content, notes: [] } } : r));
            }}
            onDownload={(content) => {
              const item = exportItem(readResult, false);
              runExport(downloadDocx({ ...item, markdown: item.template ? content : withTrainer(content, readResult) }));
            }}
          />
        </Modal>
      )}
    </main>
  );
}

/** Every signature a copy shows: the student's own and the trainer's. */
const signaturesOf = (r: JobMeta): Signatures => ({ ...r.trainer?.signatures, ...(r.signature ? { "": r.signature } : {}) });
/** The copy with the trainer's details at the end, as it is downloaded. */
const withTrainer = (content: string, r: JobMeta) => (r.trainer?.markdown ? `${content}\n\n${r.trainer.markdown}` : content);

function StepBody({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-display text-[28px] font-semibold leading-[1.14]">{title}</h2>
      <p className="mb-8 mt-2 max-w-[40rem] text-[17px] text-ink-3">{lead}</p>
      {children}
    </section>
  );
}
