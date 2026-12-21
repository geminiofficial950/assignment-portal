// Server-only. Reads an uploaded assessment and asks the AI for its student fields and questions.
import { chat, OpenRouterError, parseJsonObject } from "./openrouter";
import { detectKind, extractDocumentText, MAX_DOCUMENT_CHARS, MAX_UPLOAD_BYTES } from "./extract";
import { LIMITS, type Question, type StudentField } from "./types";
import { MAX_UPLOAD_MB } from "./course-types";

const MAX_FIELDS = 16;

const SYSTEM_PROMPT = `You read assessment documents (assignments, workbooks, worksheets, exam papers, lab reports).

1. "fields": the details that must be filled in on the document, such as student name, student ID or roll number, class, course code, start or submission date, signatures, and the trainer's or assessor's name, email and signature.
   - "owner": "student" when the student fills it in, "trainer" when the trainer or assessor does (for example in a trainer or assessor declaration, or "Assessor signature"). Decide from the section the field sits in, not only from its label.
   - "label": as shown in the document, but make it say whose it is when the document does not: a "Signature" in the trainer's section becomes "Trainer Signature", one in the student declaration becomes "Student Signature". Same for names and dates.
   Include EVERY blank to fill in, wherever it is: the details at the top AND every line in declaration, sign-off or "office use" sections (each name, ID, signature and date line), for the student and for the trainer or assessor. A declaration with "Signature: ____ Date: ____" gives two fields.
   If there are no student fields, include student name and student ID.

2. "questions": EVERY question, sub-question or task the student must answer in writing, in document order. Include each lettered or bulleted sub-question as its own item (for example 1a, 1b, 3b). Include tasks such as "list", "describe", "identify", "explain", table rows to complete, and multiple choice items.
   - "number": the numbering used in the document, made specific, e.g. "1a", "3b", "8 Culture", "13 Standard 2".
   - "text": the full wording of what is asked. If it depends on a scenario, start with a short reference like "(Terese scenario)" but do not copy the whole scenario.
   Do NOT include instructions to the student, marking guidance, headings, or the scenario text itself as questions.

Reply with one JSON object only, no prose:
{
  "title": "short title of the assessment",
  "summary": "one sentence describing what the assessment asks for",
  "fields": [ { "id": "snake_case_id", "label": "Label as shown in the document", "hint": "short example value", "owner": "student" } ],
  "questions": [ { "number": "1a", "text": "In your own words explain the concept of diversity." } ]
}`;

export type ScanResult = {
  title: string;
  summary: string;
  fields: StudentField[];
  questions: Question[];
  documentText: string;
  truncated: boolean;
};

/** Checks the file, extracts its text and scans it. Throws OpenRouterError with a user-facing message. */
/** Progress events while scanning, sent to the browser as they happen. */
export type ScanProgress =
  | { stage: "reading" }
  | { stage: "scanning"; chars: number; attempt: number };

export async function scanAssessment(file: File, onProgress?: (p: ScanProgress) => void): Promise<ScanResult> {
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

  const truncated = text.length > MAX_DOCUMENT_CHARS;
  const documentText = truncated ? text.slice(0, MAX_DOCUMENT_CHARS) : text;

  // A reply that is not valid JSON counts as a failure, so the next model is tried.
  const parsed = await chat(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `Document:\n"""\n${documentText}\n"""` },
    ],
    {
      temperature: 0,
      maxTokens: 12000,
      parse: parseJsonObject,
      onAttempt: (_model, attempt) => onProgress?.({ stage: "scanning", chars: documentText.length, attempt }),
    },
  );

  return {
    title: cleanString(parsed.title, 120) || file.name.replace(/\.[^.]+$/, ""),
    summary: cleanString(parsed.summary, 300),
    fields: normalizeFields(parsed.fields),
    questions: normalizeQuestions(parsed.questions),
    documentText,
    truncated,
  };
}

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

function normalizeFields(raw: unknown): StudentField[] {
  const seen = new Set<string>();
  const fields: StudentField[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const label = cleanString(rec.label, 60);
    if (!label) continue;
    let id = slug(cleanString(rec.id, 40) || label);
    while (seen.has(id)) id = `${id}_2`;
    seen.add(id);
    const owner = rec.owner === "trainer" ? "trainer" : "student";
    fields.push({ id, label, hint: cleanString(rec.hint, 60) || undefined, owner });
    if (fields.length === MAX_FIELDS) break;
  }
  if (!fields.some((f) => f.owner === "student")) {
    return [
      ...fields,
      { id: "student_name", label: "Student name", hint: "Aisha Khan", owner: "student" as const },
      { id: "student_id", label: "Student ID", hint: "S10234", owner: "student" as const },
    ].slice(0, MAX_FIELDS);
  }
  return fields;
}

function cleanString(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "field";
}
