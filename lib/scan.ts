// Server-only. Reads an uploaded assessment and asks the AI for its details to fill in and its questions.
// Two AI calls run side by side: one for the questions, one for the details (fields). The details call
// sees the document with numbered lines and a checklist of lines that look like blanks, must say which
// line each detail is on, and gets a second, short pass for checklist lines it left out.
import { chat, OpenRouterError, parseJsonObject } from "./openrouter";
import { detectKind, extractDocumentText, MAX_DOCUMENT_CHARS, MAX_UPLOAD_BYTES } from "./extract";
import { LIMITS, type FieldKind, type FieldOwner, type FieldSource, type Question, type StudentField } from "./types";
import { MAX_UPLOAD_MB } from "./course-types";
import { detectKind as detectFieldKind, looksLikeStudentDetail } from "./fields";
import { readWordQuestions } from "./docx-template";

const MAX_FIELDS = LIMITS.fields;
const MAX_SECOND_PASS = 60;

const QUESTIONS_PROMPT = `You read assessment documents (assignments, workbooks, worksheets, exam papers, lab reports).

List EVERY question, sub-question or task the student must answer in writing, in document order. Include each lettered or bulleted sub-question as its own item (for example 1a, 1b, 3b). Include tasks such as "list", "describe", "identify", "explain", table rows to complete, and multiple choice items.
- "number": the numbering used in the document, made specific, e.g. "1a", "3b", "8 Culture", "13 Standard 2".
- "text": the full wording of what is asked. If it depends on a scenario, start with a short reference like "(Terese scenario)" but do not copy the whole scenario.
Do NOT include instructions to the student, marking guidance, headings, the scenario text itself, or blanks for names, signatures and dates.

Reply with one JSON object only, no prose:
{
  "title": "short title of the assessment",
  "summary": "one sentence describing what the assessment asks for",
  "questions": [ { "number": "1a", "text": "In your own words explain the concept of diversity." } ]
}`;

const FIELDS_PROMPT = `You find every blank that has to be filled in on an assessment document: every label followed by an empty space, line, box or table cell where a detail is written.

The document is given with numbered lines ("123| text"). Look through ALL of it, start to end, including cover pages, declarations, approval forms, supervisor or workplace reports, sign-off tables, and forms inside tasks (case notes, incident reports, checklists, templates).

For each blank give:
- "label": what is asked, as in the document, made specific so it can't be mixed up with another blank: a "Date" next to "Supervisor signature" becomes "Supervisor Date"; "First name" in an incident report becomes "Incident Report First Name". Keep it under 60 characters.
- "owner":
   "student"    details about the student themselves (name, ID, course, dates, student signature and declaration)
   "trainer"    filled in by the trainer or assessor (assessor name, signature, date, marking sign-off)
   "supervisor" filled in by or about the student's workplace supervisor or employer (supervisor name, organisation, position, phone, signature, date, approval)
   "task"       blanks inside a task's own form or template that the student completes as part of the work, about a client, resident, incident or scenario (case notes, incident report, care plan fields)
- "section": the heading of the part it is in, e.g. "Student declaration", "AT3 Incident Report", "AT4 Supervisor Report".
- "line": the number of the line where the label is.
- "hint": a short example value.
- "input": how it is filled in, as the document shows it:
   "check"  a tick box on its own (an item in a "tick the appropriate box" list, e.g. "Fall", "Sprain")
   "choice" pick one of the options under it (e.g. "First Aid provided?" with Yes / No); give them in "options"
   "list"    several items, numbered (1. 2. 3.)
   "bullets" several points, bulleted (•), e.g. a declaration of statements
   "long"   a few sentences ("Describe…", "State exactly what happened")
   "date", "time", or "text" for a short line
- "options": only for "choice", the options as written, e.g. ["Yes", "No"].

One blank, one item: a "Signature: ____ Date: ____" line gives two items. A label repeated in a different section is a different blank: list it again with its own section and line.
Placeholders like <<Supervisor's name>> inside a sentence are blanks too.

A checklist of lines that look like blanks is given after the document. Account for every one: list it as an item, or put its line number in "skipped" when it is not a blank to fill in (a heading, a question, a table column title, an instruction).

Reply with one JSON object only, no prose:
{
  "fields": [ { "label": "Supervisor Name", "owner": "supervisor", "section": "AT4 Supervisor Report", "line": 1395, "hint": "Jane Smith", "input": "text" } ],
  "skipped": [ 12, 40 ]
}`;

const SECOND_PASS_PROMPT = `You check lines of an assessment document that look like blanks to fill in. Each is shown with the lines around it ("123| text").

For each checked line that is a blank (a label with space to write a detail), give an item; otherwise put its line number in "skipped".
- "label": specific, so it can't be mixed up with blanks elsewhere ("Supervisor Date", "Incident Report First Name"), under 60 characters.
- "owner": "student", "trainer", "supervisor" (about or by the workplace supervisor or employer) or "task" (a blank inside a task's own form about a client, resident or incident).
- "section": the heading of the part it is in.
- "line": the checked line's number.
- "hint": a short example value.
- "input": "check" (a tick box on its own), "choice" (pick one of the options under it; list them in "options"), "list", "long", "date", "time" or "text".

Reply with one JSON object only, no prose:
{ "fields": [ { "label": "…", "owner": "student", "section": "…", "line": 0, "hint": "…", "input": "text" } ], "skipped": [ 0 ] }`;

export type ScanResult = {
  title: string;
  summary: string;
  fields: StudentField[];
  questions: Question[];
  documentText: string;
  truncated: boolean;
};

/** Progress events while scanning, sent to the browser as they happen. */
export type ScanProgress =
  | { stage: "reading" }
  | { stage: "scanning"; chars: number; attempt: number };

/** Checks the file, extracts its text and scans it. Throws OpenRouterError with a user-facing message. */
export async function scanAssessment(file: File, onProgress?: (p: ScanProgress) => void, signal?: AbortSignal): Promise<ScanResult> {
  if (file.size === 0) throw new OpenRouterError("The file is empty.", 400);
  if (file.size > MAX_UPLOAD_BYTES) throw new OpenRouterError(`The file is larger than ${MAX_UPLOAD_MB} MB. Save it without images or as a smaller PDF, then try again.`, 413);
  const kind = detectKind(file.name);
  if (!kind) throw new OpenRouterError("Upload a PDF, DOCX or TXT file.", 415);

  let text: string;
  try {
    onProgress?.({ stage: "reading" });
    text = await extractDocumentText(file, kind);
  } catch {
    throw new OpenRouterError(
      "Could not read this file. Check that it opens normally and is not password protected.",
      422,
    );
  }
  if (text.length < 20) {
    throw new OpenRouterError(
      "No readable text was found. Scanned PDFs are images, so export the document with selectable text and try again.",
      422,
    );
  }

  signal?.throwIfAborted(); // cancelled while the file was read: no AI call is made
  const truncated = text.length > MAX_DOCUMENT_CHARS;
  const documentText = truncated ? text.slice(0, MAX_DOCUMENT_CHARS) : text;
  const onAttempt = (_model: string, attempt: number) =>
    onProgress?.({ stage: "scanning", chars: documentText.length, attempt });

  // A Word workbook's questions are read from its answer boxes, so each answer can be written back into its
  // own box. Only when none are found (no "Question" headings, or a PDF) does the AI list the questions.
  const word = kind === "docx" ? await readWordQuestions(new Uint8Array(await file.arrayBuffer())).catch(() => null) : null;

  // A reply that is not valid JSON counts as a failure, so the next model is tried.
  const [parsed, fields] = await Promise.all([
    word && word.questions.length
      ? Promise.resolve({ title: word.title, summary: `${word.questions.length} questions and tables to answer, read from the document.`, questions: null })
      : chat(
          [
            { role: "system", content: QUESTIONS_PROMPT },
            { role: "user", content: `Document:\n"""\n${documentText}\n"""` },
          ],
          { temperature: 0, maxTokens: 12000, parse: parseJsonObject, onAttempt, signal },
        ),
    scanFields(documentText, onAttempt, signal),
  ]);

  return {
    title: cleanString(parsed.title, 120) || file.name.replace(/\.[^.]+$/, ""),
    summary: cleanString(parsed.summary, 300),
    fields,
    questions: word && word.questions.length ? word.questions : normalizeQuestions(parsed.questions),
    documentText,
    truncated,
  };
}

// ---- Details (fields) ----

const FIELD_WORDS =
  /\b(names?|signature|signed|sign|date|d\.?o\.?b|id|no\.|number|organi[sz]ation|employer|workplace|company|position|role|email|e-mail|phone|mobile|contact|address|post ?code|suburb|age|gender|department|time|day of week|initials|file number|course|unit code|class)\b/i;

/** Lines that look like a label with a blank after it. Exported for tests. */
export function blankCandidates(lines: string[]): number[] {
  const out: number[] = [];
  lines.forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.length > 80) return;
    const words = t.split(/\s+/).length;
    const blank =
      /_{3,}|\.{5,}|<<[^>]{2,60}>>/.test(t) || // a line to write on, or a <<placeholder>>
      (/:\s*$/.test(t) && words <= 7) || // "Supervisor Name:"
      (words <= 4 && FIELD_WORDS.test(t) && !/[.?!]$/.test(t)); // "Supervisor signature", "Date"
    if (blank) out.push(i + 1);
  });
  return out;
}

const numbered = (lines: string[], from: number, to: number) =>
  lines
    .slice(from - 1, to)
    .map((text, i) => (text.trim() ? `${from + i}| ${text}` : ""))
    .filter(Boolean)
    .join("\n");

type RawField = {
  label: string;
  owner: FieldOwner;
  section?: string;
  hint?: string;
  line: number;
  /** How the AI says it is filled in; the document's own tick boxes, when found, win. */
  input?: FieldKind;
  options?: string[];
};

const KINDS: FieldKind[] = ["text", "long", "list", "bullets", "date", "time", "check", "choice"];

async function scanFields(documentText: string, onAttempt: (model: string, attempt: number) => void, signal?: AbortSignal): Promise<StudentField[]> {
  const lines = documentText.split("\n");
  const candidates = blankCandidates(lines);

  const first = await chat(
    [
      { role: "system", content: FIELDS_PROMPT },
      {
        role: "user",
        content: `Document:\n"""\n${numbered(lines, 1, lines.length)}\n"""\n\nChecklist (lines that look like blanks):\n${
          candidates.map((n) => `${n}| ${lines[n - 1].trim()}`).join("\n") || "(none)"
        }`,
      },
    ],
    { temperature: 0, maxTokens: 10000, parse: parseJsonObject, onAttempt, signal },
  );
  const raw = readRawFields(first.fields, lines.length);
  const skipped = readLines(first.skipped);

  // Checklist lines the first pass neither listed nor skipped get a second, focused look.
  const missed = candidates.filter((n) => !isCovered(n, raw, skipped, lines)).slice(0, MAX_SECOND_PASS);
  if (missed.length > 0) {
    const blocks = missed.map(
      (n) => `Checked line ${n}:\n${numbered(lines, Math.max(1, n - 4), Math.min(lines.length, n + 2))}`,
    );
    try {
      const second = await chat(
        [
          { role: "system", content: SECOND_PASS_PROMPT },
          { role: "user", content: blocks.join("\n\n") },
        ],
        { temperature: 0, maxTokens: 6000, parse: parseJsonObject, onAttempt, signal },
      );
      const missedSet = new Set(missed);
      raw.push(...readRawFields(second.fields, lines.length).filter((f) => missedSet.has(f.line)));
    } catch (err) {
      signal?.throwIfAborted();
      // The first pass is still useful; the details can also be added by hand in the unit's Details.
      console.error("[scan] second pass for missed fields failed", err instanceof Error ? err.message : err);
    }
  }

  return buildFields(raw, lines);
}

/** A candidate is covered when a detail was found on it, or it was skipped, or (for a "____" line) on the label just above. */
function isCovered(n: number, raw: RawField[], skipped: Set<number>, lines: string[]): boolean {
  if (skipped.has(n) || raw.some((f) => f.line === n)) return true;
  const onlyBlank = /^[\s_/.\-]+$/.test(lines[n - 1]);
  return onlyBlank && raw.some((f) => f.line === n - 1 || f.line === n - 2);
}

function readLines(value: unknown): Set<number> {
  return new Set((Array.isArray(value) ? value : []).map(Number).filter((n) => Number.isInteger(n) && n > 0));
}

function readRawFields(value: unknown, lineCount: number): RawField[] {
  const out: RawField[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const label = cleanString(rec.label, 60).replace(/[<>]/g, "").replace(/:$/, "").replace(/\s+/g, " ").trim();
    // A bare "____ / ____" line is the space, not a detail; "Question 14" is a heading.
    if (!/[a-z]{2}/i.test(label.replace(/\b[ap]\.m\./gi, "")) || /_{3,}/.test(label) || /^question\s*\d/i.test(label)) continue;
    const line = Number(rec.line);
    out.push({
      label,
      owner: readOwner(rec.owner),
      section: cleanString(rec.section, 80) || undefined,
      hint: cleanString(rec.hint, 60) || undefined,
      line: Number.isInteger(line) && line >= 1 && line <= lineCount ? line : 0,
      input: KINDS.includes(rec.input as FieldKind) ? (rec.input as FieldKind) : undefined,
      options: Array.isArray(rec.options)
        ? rec.options.map((o) => cleanString(o, 40)).filter(Boolean).slice(0, 8)
        : undefined,
    });
  }
  return out;
}

function readOwner(value: unknown): FieldOwner {
  return value === "trainer" || value === "supervisor" || value === "task" ? value : "student";
}

// Words that say whose detail it is or which form it is on; a nearby line need not repeat them.
const ROLE_WORDS = new Set(["student", "students", "trainer", "assessor", "supervisor", "report", "form", "incident", "resident", "client"]);
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/(\w)\.(?=\w)/g, "$1") // "D.O.B" -> "dob"
    .split(/[^a-z0-9]+/)
    .map((w) => w.replace(/s$/, ""))
    .filter((w) => w.length >= 2 && !["the", "and", "for", "of"].includes(w));

/** The line shares a word with the label that is about the detail itself (not just whose it is). */
function sharesWord(label: string, text: string): boolean {
  const have = new Set(words(text));
  return words(label).some((w) => !ROLE_WORDS.has(w) && have.has(w));
}

/** The line has every word of the label. */
function hasAllWords(label: string, text: string): boolean {
  const have = new Set(words(text));
  const need = words(label);
  return need.length > 0 && need.every((w) => have.has(w));
}

/**
 * Checks the line the AI gave against the document, so the source shown is real: the line itself,
 * or one within two lines of it, must share a word with the label ("Supervisor Date" next to "Date").
 * Failing that, the nearest short line holding every word of the label.
 * No such line: the detail is kept without a source, and the page says it was not found.
 */
function locate(label: string, line: number, lines: string[]): number {
  const ok = (n: number) => n >= 1 && n <= lines.length && lines[n - 1].length <= 200;
  if (line) {
    for (const n of [line, line - 1, line + 1, line - 2, line + 2]) {
      if (ok(n) && sharesWord(label, lines[n - 1])) return n;
    }
  }
  let best = 0;
  lines.forEach((text, i) => {
    if (text.length > 120 || !hasAllWords(label, text)) return;
    const n = i + 1;
    if (!best || Math.abs(n - (line || n)) < Math.abs(best - (line || n))) best = n;
  });
  return best;
}

function sourceFor(n: number, lines: string[]): FieldSource {
  const around: FieldSource["lines"] = [];
  for (let k = Math.max(1, n - 3); k <= Math.min(lines.length, n + 1); k++) {
    const text = lines[k - 1].trim();
    if (text) around.push({ n: k, text: text.slice(0, 160) });
  }
  return { line: n, lines: around };
}

/** Same label twice (e.g. "Student Signature" in two declarations) becomes one detail whose source lists both lines. */
function buildFields(raw: RawField[], lines: string[]): StudentField[] {
  const byLabel = new Map<string, StudentField>();
  const used = new Set<string>();
  const sorted = [...raw].sort((a, b) => (a.line || Infinity) - (b.line || Infinity));
  for (const f of sorted) {
    const n = locate(f.label, f.line, lines);
    if (f.owner === "student" && !isAboutStudent(f.label, n, lines)) f.owner = "task";
    // A plain "Date" or "Signature" belongs to whoever's section it is in: "Supervisor Date", not the student's.
    const sameLabel = byLabel.get(labelKey(f.label));
    if (sameLabel && sameLabel.owner !== f.owner) f.label = ownedLabel(f);
    const key = labelKey(f.label);
    const existing = byLabel.get(key);
    if (existing) {
      if (n && existing.source && existing.source.line !== n) {
        const also = new Set([...(existing.source.also ?? []), n]);
        existing.source.also = [...also].sort((a, b) => a - b).slice(0, 10);
      }
      continue;
    }
    if (byLabel.size === MAX_FIELDS) break;
    let id = slug(f.label);
    while (used.has(id)) id = `${id}_2`;
    used.add(id);
    byLabel.set(key, {
      id,
      label: f.label,
      hint: f.hint,
      owner: f.owner,
      section: f.section,
      source: n ? sourceFor(n, lines) : undefined,
      ...kindOf(f, n, lines),
    });
  }
  const fields = dropOptionRepeats([...byLabel.values()]);
  if (!fields.some((f) => f.owner === "student")) {
    fields.unshift(
      { id: "student_name", label: "Student name", hint: "Aisha Khan", owner: "student" },
      { id: "student_id", label: "Student ID", hint: "S10234", owner: "student" },
    );
  }
  return fields.slice(0, MAX_FIELDS);
}

/** "Student's name" and "Student Name" are the same detail. */
const labelKey = (label: string) => label.toLowerCase().replace(/[’']s\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const STUDENT_WORDS = /\b(student|learner|candidate|course|unit code|class|cohort|batch|enrol\w*|declaration)\b|student[’']s/i;

/**
 * Models often call every blank a student detail, which would make dozens of required columns.
 * A detail stays the student's only when its label says so, or the lines just above it are about the
 * student (a student details table or declaration). The rest are blanks inside tasks.
 */
function isAboutStudent(label: string, line: number, lines: string[]): boolean {
  // Someone else's detail ("Client's name"), or not a detail at all ("Student Declaration").
  if (!looksLikeStudentDetail(label)) return false;
  if (STUDENT_WORDS.test(label)) return true;
  if (!line) return false;
  const around = lines.slice(Math.max(0, line - 6), line + 1).join(" ");
  return STUDENT_WORDS.test(around);
}

/**
 * The document's own tick boxes and lists first, then the AI's reading (it sees options even when the
 * document's boxes are not in its text), then the label: dates, times, "Describe…".
 */
function kindOf(f: RawField, n: number, lines: string[]): { kind: FieldKind; options?: string[] } {
  const doc = detectFieldKind(f.label, n, lines);
  const docBoxes = doc.kind === "check" || doc.kind === "list" || doc.kind === "bullets" || (doc.kind === "choice" && doc.options?.join() !== "Yes,No");
  if (docBoxes) return doc;
  if (f.input === "choice" && f.options && f.options.length >= 2) return { kind: "choice", options: f.options };
  if (doc.kind !== "text") return doc; // a yes/no question, a date, a time, a long answer
  if (f.input === "choice") return { kind: "choice", options: ["Yes", "No"] };
  return f.input ? { kind: f.input } : doc;
}

/** An option of a choice listed again as its own tick box ("Not applicable" under "Was the family informed?"). */
function dropOptionRepeats(fields: StudentField[]): StudentField[] {
  return fields.filter((f) => {
    if (f.kind !== "check" || !f.source) return true;
    const line = f.source.line;
    return !fields.some(
      (c) =>
        c.kind === "choice" &&
        c.source &&
        line > c.source.line &&
        line - c.source.line <= 16 &&
        c.options?.some((o) => o.toLowerCase() === f.label.toLowerCase()),
    );
  });
}

const OWNER_WORD: Record<FieldOwner, string> = { student: "Student", trainer: "Assessor", supervisor: "Supervisor", task: "" };

/** "Date" in the supervisor's part becomes "Supervisor Date"; in a task's form, "<section> Date". */
function ownedLabel(f: RawField): string {
  const word = OWNER_WORD[f.owner] || (f.section ?? "Task").slice(0, 30);
  const has = f.label.toLowerCase().includes(word.toLowerCase());
  return (has ? `${f.label} (${f.section ?? f.owner})` : `${word} ${f.label}`).slice(0, 60);
}

// ---- Questions ----

function normalizeQuestions(raw: unknown): Question[] {
  const questions: Question[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const text = cleanString(rec.text, LIMITS.questionChars);
    if (!text) continue;
    const number =
      cleanString(rec.number, 30) ||
      (typeof rec.number === "number" ? String(rec.number) : "") ||
      String(questions.length + 1);
    questions.push({ id: `q${questions.length + 1}`, number, text });
    if (questions.length === LIMITS.questions) break;
  }
  return questions;
}

function cleanString(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "field";
}
