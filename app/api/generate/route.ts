import { chat, OpenRouterError, parseJsonObject, readAnswers } from "@/lib/openrouter";
import { handleError, jsonError } from "@/lib/api";
import { getAssessment } from "@/lib/store";
import { AUSTRALIAN_CONTEXT } from "@/lib/context";
import { MAX_DOCUMENT_CHARS } from "@/lib/extract";
import { answerApproach, countryInstructions, ENGLISH_LEVELS, exampleFocus, type EnglishLevel } from "@/lib/writing-style";
import { LIMITS, type GenerateResponse, type QuestionWithAnswer } from "@/lib/types";

// AI calls can be slow on free models, and several models may be tried in turn.
export const maxDuration = 300;

const MAX_FIELDS = LIMITS.fields;
// Long answers in a task's form ("Describe the incident…") need room; short details stay short anyway.
const MAX_VALUE_CHARS = 1000;
/** Brief for all students plus the student's own brief. */
const MAX_BRIEF_CHARS = 3200;
/**
 * Answers reworded per AI call, and how many calls run at once for one copy. Kept large because the
 * free AI plan allows few requests a day.
 */
const REWORD_BATCH = 40;
const REWORD_PARALLEL = 3;

type ValidRequest = {
  title: string;
  documentText: string;
  details: { label: string; value: string }[];
  level: EnglishLevel;
  country: string;
  questions: QuestionWithAnswer[];
  variant: number;
  brief: string;
  /** false: build the copy from the answers as they are, without an AI call. */
  reword: boolean;
};

/** Body: { courseId, unitId, fields, student, level, country, questions, variant }. */
export async function POST(request: Request) {
  try {
    const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") return jsonError("Send a JSON body.", 400);
    if (typeof raw.courseId !== "string" || typeof raw.unitId !== "string") {
      return jsonError("Choose a course and unit.", 400);
    }
    // The document text comes from storage, never from the browser.
    const assessment = await getAssessment(raw.courseId, raw.unitId);
    const parsed = validate({ ...raw, documentText: assessment.documentText, title: assessment.title });
    if (typeof parsed === "string") return jsonError(parsed, 400);

    const content =
      parsed.questions.length > 0 ? await writeFromAnswers(parsed) : await writeWholeDocument(parsed);
    const body: GenerateResponse = { content };
    return Response.json(body);
  } catch (err) {
    return handleError(err, "Something went wrong while writing.");
  }
}

function voice({ level, country, variant, brief }: ValidRequest): string {
  const style = ENGLISH_LEVELS[level];
  const briefLine = brief
    ? `
Brief for this student (follow it for context, examples, workplace and tone; every answer must stay correct and complete):
"""
${brief}
"""`
    : "";
  return `${AUSTRALIAN_CONTEXT}

English level ${level} of 5 (${style.label}): ${style.instructions}
Regional voice: ${countryInstructions(country)}
How this student builds answers: ${answerApproach(variant)}
Where an example helps, this student draws it from: ${exampleFocus(variant)}.${briefLine}`;
}

/**
 * Questions were found: only the questions that have an answer are rewritten for this student.
 * The document is assembled here, so unanswered questions stay blank and the AI cannot add answers.
 */
async function writeFromAnswers(req: ValidRequest): Promise<string> {
  const answered = req.questions
    .map((q, i) => ({ ...q, key: `a${i + 1}` }))
    .filter((q) => q.answer);
  if (answered.length === 0) {
    throw new OpenRouterError("Write at least one answer in Questions first.", 400);
  }

  // One student: the answers were already written for them, so use them exactly as they are.
  if (!req.reword) {
    return assemble(req, new Map(answered.map((q) => [q.key, q.answer])));
  }

  const system = `You rewrite answers so they read as this student's own work.
For each answer: keep every required point and fact, but write it fresh in this student's own words and sentence structure. Do not copy sentences from the original answer.
Other students get copies of the same answers, so every copy must read as separate work.
Examples rule: wherever the original gives an example, quote, situation, scenario, workplace, person or object, write a NEW one about ${exampleFocus(req.variant)}. It must not repeat the original's example (not the same quote, object, place or situation), and it must be just as correct for the question. Laws, standards, services and terms the question needs stay the same. Do not add points that change the meaning.

${voice(req)}

Keep any list as a list, one item per line starting with "- ".
Keep the same number of points. When a line starts with a part's name and a colon (for example "Description: …" or "Life domain: Physical"), keep that name and colon at the start of the line, exactly as written: each part goes into its own box in the document.
Reply with one JSON object only, no prose:
{ "answers": [ { "key": "a1", "answer": "..." } ] }
Include every key you were given, exactly once. Do not add other keys.`;

  const student = `Student: ${req.details.map((d) => `${d.label}: ${d.value}`).join(", ")}
New examples for this student must be about: ${exampleFocus(req.variant)}.`;

  // Small batches written side by side: much faster than one very long reply, and a model
  // that drops an answer only has a few to redo.
  const batches: (typeof answered)[] = [];
  for (let i = 0; i < answered.length; i += REWORD_BATCH) batches.push(answered.slice(i, i + REWORD_BATCH));

  const rewordBatch = (batch: typeof answered) => {
    const keys = new Set(batch.map((q) => q.key));
    const user = `${student}

${batch.map((q) => `key ${q.key}\nQuestion [${q.number}]: ${q.text}\nOriginal answer: ${q.answer}`).join("\n\n")}`;
    return chat(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      {
        temperature: 0.7, // reword per student, never change the facts
        maxTokens: 12000,
        // Every answered question must come back, otherwise the next model is tried.
        parse: (text) => {
          const json = parseJsonObject(text);
          const out = new Map<string, string>();
          for (const [key, answer] of readAnswers(json, "key")) if (keys.has(key)) out.set(key, answer);
          if (out.size < keys.size) throw new Error(`rewrote ${out.size} of ${keys.size} answers`);
          return out;
        },
      },
    );
  };

  const rewritten = new Map<string, string>();
  for (let i = 0; i < batches.length; i += REWORD_PARALLEL) {
    const done = await Promise.all(batches.slice(i, i + REWORD_PARALLEL).map(rewordBatch));
    for (const m of done) for (const [k, v] of m) rewritten.set(k, v);
  }

  return assemble(req, new Map(answered.map((q) => [q.key, rewritten.get(q.key)!])));
}

/**
 * One student detail in the copy. A list (a declaration's bullet points, numbered items) goes under its
 * label as a real list, the way the document shows it; anything else stays on one line.
 */
function detailLines(d: { label: string; value: string }): string[] {
  const items = d.value.split("\n").map((l) => l.trim()).filter(Boolean);
  const isList = items.length > 1 && items.every((l) => /^(- |\d+\. )/.test(l));
  return isList ? [`**${d.label}:**`, "", ...items, ""] : [`**${d.label}:** ${items.join(" ")}`];
}

/** Builds the copy: title, student details, then every question with its answer (blank if none). */
function assemble(req: ValidRequest, byIndex: Map<string, string>): string {
  const lines = [`# ${req.title}`, "", ...req.details.flatMap(detailLines), ""];
  req.questions.forEach((q, i) => {
    lines.push(`## ${q.number}. ${oneLine(q.text)}`, "");
    const answer = byIndex.get(`a${i + 1}`);
    if (answer) lines.push(safeMarkdown(answer), "");
  });
  return lines.join("\n").trim();
}

/** No questions were found: the AI answers the whole document, as before. */
async function writeWholeDocument(req: ValidRequest): Promise<string> {
  const system = `You write one student's completed assessment.
Answer every question or task in the assessment document fully and correctly, in order, keeping the original numbering, as this student would in their own words.
Follow each question's instruction words and lengths (list, describe, explain, minimum words).

${voice(req)}

Output format, strictly:
- Start with "# " and the assessment title.
- Then the student details, one per line as "**Label:** value".
- Then each question as a "## " heading: its number and the question text, followed by the answer.
- Use only headings (#, ##, ###), paragraphs, "- " bullet lists, "1. " numbered lists and **bold**. No tables, no code blocks, no images.
- Output the completed assessment only. No notes to the reader, no preamble, no closing remarks.`;

  const user = `Assessment title: ${req.title}

Student details:
${req.details.map((d) => `${d.label}: ${d.value}`).join("\n")}

Assessment document:
"""
${req.documentText}
"""`;

  return chat(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    {
      temperature: 0.5,
      maxTokens: 16000,
      parse: (text) => {
        const cleaned = stripFence(text);
        if (cleaned.length < 80) throw new Error("answer too short");
        return cleaned;
      },
    },
  );
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Answers are body text: a line starting with "#" must not turn into a heading. */
function safeMarkdown(text: string): string {
  return stripFence(text)
    .split("\n")
    .map((line) => line.replace(/^\s*#+\s*/, ""))
    .join("\n");
}

function validate(raw: unknown): ValidRequest | string {
  if (!raw || typeof raw !== "object") return "Send a JSON body.";
  const body = raw as Record<string, unknown>;

  const documentText = typeof body.documentText === "string" ? body.documentText.trim() : "";
  if (!documentText) return "The assessment text is missing. Upload the document again.";
  if (documentText.length > MAX_DOCUMENT_CHARS) return "The assessment text is too long.";

  const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";

  const level = Number(body.level);
  if (!Number.isInteger(level) || level < 1 || level > 5) return "English level must be 1 to 5.";

  const country = typeof body.country === "string" ? body.country.trim() : "";
  if (!country || country.length > 60) return "Choose a country.";

  const brief = typeof body.brief === "string" ? body.brief.trim() : "";
  if (brief.length > MAX_BRIEF_CHARS) return "The brief is too long.";

  const variant = Number(body.variant);
  const safeVariant = Number.isInteger(variant) && variant >= 0 && variant < 10_000 ? variant : 0;

  if (!Array.isArray(body.fields) || body.fields.length === 0 || body.fields.length > MAX_FIELDS) {
    return "Student fields are missing.";
  }
  const student =
    body.student && typeof body.student === "object" ? (body.student as Record<string, unknown>) : {};

  const details: { label: string; value: string }[] = [];
  for (const f of body.fields) {
    if (!f || typeof f !== "object") return "Student fields are malformed.";
    const { id, label } = f as Record<string, unknown>;
    if (typeof id !== "string" || typeof label !== "string") return "Student fields are malformed.";
    const value = student[id];
    const text = typeof value === "string" ? value.trim() : "";
    if (text.length > MAX_VALUE_CHARS) return `${label.slice(0, 60)} is too long.`;
    if (text) details.push({ label: label.trim().slice(0, 60), value: text });
  }
  if (details.length === 0) return "Fill in at least one detail for this student.";

  const rawQuestions = Array.isArray(body.questions) ? body.questions : [];
  if (rawQuestions.length > LIMITS.questions) return `At most ${LIMITS.questions} questions are supported.`;
  const questions: QuestionWithAnswer[] = [];
  for (const q of rawQuestions) {
    if (!q || typeof q !== "object") return "Questions are malformed.";
    const { number, text, answer } = q as Record<string, unknown>;
    if (typeof text !== "string" || !text.trim()) continue;
    if (text.length > LIMITS.questionChars) return "A question is too long.";
    if (typeof answer === "string" && answer.length > LIMITS.answerChars) {
      return `The answer for question ${String(number).slice(0, 20)} is too long.`;
    }
    questions.push({
      number: typeof number === "string" ? number.trim().slice(0, 30) : String(questions.length + 1),
      text: text.trim(),
      answer: typeof answer === "string" ? answer.trim() : "",
    });
  }

  return {
    title: title || "Assessment",
    documentText,
    details,
    level: level as EnglishLevel,
    country,
    questions,
    variant: safeVariant,
    brief,
    reword: body.reword !== false,
  };
}

function stripFence(text: string): string {
  const fenced = text.match(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/);
  return fenced ? fenced[1].trim() : text;
}
