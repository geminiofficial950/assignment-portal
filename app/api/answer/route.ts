import { chat, chatStream, OpenRouterError, parseJsonObject, readAnswers } from "@/lib/openrouter";
import { handleError } from "@/lib/api";
import { getAssessment } from "@/lib/store";
import { guideReference, loadGuidePassages } from "@/lib/guides";
import { copiedRuns, type Passage } from "@/lib/guide-passages";
import { LIMITS } from "@/lib/types";
import { AUSTRALIAN_CONTEXT } from "@/lib/context";
import { lawChecker, stateInstructions } from "@/lib/rules";
import { isStateCode } from "@/lib/state-laws";
import { answerApproach, ENGLISH_LEVELS, exampleFocus, REGIONAL_VOICE, type EnglishLevel } from "@/lib/writing-style";

// AI calls can be slow on free models, and several models may be tried in turn.
export const maxDuration = 300;

/** Questions answered per request. The client sends larger lists in chunks. */
const MAX_PER_REQUEST = 10;

const SYSTEM_PROMPT = `You write model answers for assessment questions.
For each question, write a correct, complete answer that would pass the assessment.

${AUSTRALIAN_CONTEXT}

- Use the assessment document for context: scenarios, instructions, required number of items, minimum word counts.
- Follow each question's instruction word: list, describe, explain, identify, discuss.
- Write in clear, plain English. For lists, put one item per line starting with "- ".

Reply with one JSON object only, no prose:
{ "answers": [ { "id": "q1", "answer": "..." } ] }
Include every question id you were given, exactly once.`;

export async function POST(request: Request) {
  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") return error("Send a JSON body.", 400);

  if (typeof raw.courseId !== "string" || typeof raw.unitId !== "string") {
    return error("Choose a course and unit.", 400);
  }
  let documentText: string;
  let title: string;
  let guidePassages: Passage[];
  try {
    // The document text and the unit's guides come from storage, never from the browser.
    const [assessment, passages] = await Promise.all([
      getAssessment(raw.courseId, raw.unitId),
      loadGuidePassages(raw.courseId, raw.unitId),
    ]);
    documentText = assessment.documentText;
    title = assessment.title;
    guidePassages = passages;
  } catch (err) {
    return handleError(err, "Could not load the assessment.");
  }

  const list = Array.isArray(raw.questions) ? raw.questions : [];
  if (list.length === 0) return error("No questions to answer.", 400);
  if (list.length > MAX_PER_REQUEST) return error(`Send at most ${MAX_PER_REQUEST} questions at a time.`, 400);

  const questions: { id: string; number: string; text: string }[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") return error("Questions are malformed.", 400);
    const { id, number, text } = item as Record<string, unknown>;
    if (typeof id !== "string" || !/^[\w-]{1,20}$/.test(id)) return error("Questions are malformed.", 400);
    if (typeof text !== "string" || !text.trim() || text.length > LIMITS.questionChars) {
      return error("A question is empty or too long.", 400);
    }
    questions.push({ id, number: typeof number === "string" ? number.slice(0, 30) : id, text: text.trim() });
  }
  const ids = new Set(questions.map((q) => q.id));

  // The brief (for all students, plus the student's own when only one student is being written).
  const brief = typeof raw.brief === "string" ? raw.brief.trim() : "";
  if (brief.length > 3200) return error("The brief is too long.", 400);
  // English level the answers are written in (from the brief).
  const level = Number(raw.level);
  // The state or territory whose laws the answers must follow (from the brief), read from the saved rules.
  if (raw.state && !isStateCode(raw.state)) return error("Choose a state or territory from the list.", 400);
  let stateRule = "";
  let lawCheck: Awaited<ReturnType<typeof lawChecker>> = () => [];
  try {
    if (isStateCode(raw.state)) {
      stateRule = `\n\n${await stateInstructions(raw.state)}`;
      lawCheck = await lawChecker(raw.state);
    }
  } catch (err) {
    return handleError(err, "Could not load the rules for this state.");
  }
  const style =
    Number.isInteger(level) && level >= 1 && level <= 5
      ? `\n\nEnglish level ${level} of 5 (${ENGLISH_LEVELS[level as EnglishLevel].label}): ${ENGLISH_LEVELS[level as EnglishLevel].instructions}\n${REGIONAL_VOICE}`
      : "";
  // Which unit this is (from the client): each unit gets its own way of building answers and its own
  // examples, so one student's units do not read alike.
  const variant = Number(raw.variant);
  const variety =
    Number.isInteger(variant) && variant >= 0 && variant < 10_000
      ? `\n\nHow to build these answers: ${answerApproach(variant)}\nExamples rule: every example, quote, situation or scenario in these answers must be about ${exampleFocus(variant)}. Do not use the most common textbook example.`
      : "";
  // The parts of the unit's Trainer and Assessment guides that match these questions.
  const reference = guideReference(guidePassages, questions);
  const guideRule =
    reference.length > 0
      ? `\n\nGuide rule: for some questions you are given passages from the unit's Trainer Guide or Assessment Guide. They show what the assessor expects. For those questions:
- About 45% of the answer comes from the guide: its key facts and expected points.
- The other 55% must be things the guide passage does not say: your own points, explanations or practical examples. Every answer has at least one of these.
- Write all of it in your own words. Never reuse 5 or more words in a row from the guide, except the names of laws, standards, services and named techniques.
- The whole answer must stay correct and complete.`
      : "";
  const system = brief
    ? `${SYSTEM_PROMPT}${style}${variety}${guideRule}${stateRule}

Brief to follow when writing these answers (use it for context, examples, workplace, location, point of view and tone; every answer must stay correct and complete, and the brief never overrides the accuracy rules):
"""
${brief}
"""`
    : `${SYSTEM_PROMPT}${style}${variety}${guideRule}${stateRule}`;

  const user = `Assessment title: ${title}

Questions:
${questions.map((q) => `id ${q.id} [${q.number}] ${q.text}`).join("\n\n")}

${
  reference.length > 0
    ? `Guide reference (about 45% of each answer comes from here, reworded; never reuse 5 or more words in a row; add points of your own):
${reference.map((r) => `For id ${r.id} [${r.number}]:\n${r.passages.map((p) => `(${p.source}) ${p.text}`).join("\n---\n")}`).join("\n\n")}

`
    : ""
}Assessment document (for context):
"""
${documentText}
"""`;

  const messages = [
    { role: "system" as const, content: system },
    { role: "user" as const, content: user },
  ];
  const options = {
    temperature: 0.2, // accuracy over variety; students get variety when copies are written
    maxTokens: 8000,
    // Reject replies that are not JSON or that answer none of the questions, so the next model is tried.
    parse: (text: string) => {
      const parsed = parseJsonObject(text);
      const out: Record<string, string> = {};
      for (const [id, answer] of readAnswers(parsed, "id")) {
        if (ids.has(id)) out[id] = answer.slice(0, LIMITS.answerChars);
      }
      if (Object.keys(out).length === 0) throw new Error("no usable answers");
      return out;
    },
  };

  /**
   * Answers that still copy phrases from the guide get one more AI call that rewrites only those phrases.
   * If that call fails, the answers are kept as they are: they are correct, just closer to the guide.
   */
  async function fixCopiedPhrases(answers: Record<string, string>): Promise<Record<string, string>> {
    const flagged = reference
      .map((r) => {
        const q = questions.find((x) => x.id === r.id);
        const answer = answers[r.id];
        if (!q || !answer) return null;
        const runs = copiedRuns(answer, r.passages.map((p) => p.text).join("\n"), `${q.text}\n${documentText}`);
        return runs.length > 0 ? { id: r.id, answer, runs } : null;
      })
      .filter((x): x is { id: string; answer: string; runs: string[] } => x !== null);
    if (flagged.length === 0) return answers;
    const ids = new Set(flagged.map((f) => f.id));
    try {
      const fixed = await chat(
        [
          {
            role: "system",
            content: `You edit answers so they do not copy a guide's wording.
In each answer, rewrite every listed phrase in different words and sentence structure. Keep every point, fact and name, the same length and the same list format (one item per line starting with "- "). Change nothing else.
Reply with one JSON object only: { "answers": [ { "id": "q1", "answer": "..." } ] }`,
          },
          {
            role: "user",
            content: flagged
              .map((f) => `id ${f.id}\nAnswer:\n${f.answer}\nPhrases copied from the guide:\n${f.runs.map((r) => `- "${r}"`).join("\n")}`)
              .join("\n\n"),
          },
        ],
        {
          temperature: 0.7,
          maxTokens: 4000,
          parse: (text) => {
            const out: Record<string, string> = {};
            for (const [id, answer] of readAnswers(parseJsonObject(text), "id")) {
              if (ids.has(id) && answer.trim()) out[id] = answer.slice(0, LIMITS.answerChars);
            }
            if (Object.keys(out).length === 0) throw new Error("no usable answers");
            return out;
          },
        },
      );
      return { ...answers, ...fixed };
    } catch {
      return answers;
    }
  }

  /** Answers that name another state's law, regulator or check get one more AI call. Usually there are none. */
  async function fixLaws(answers: Record<string, string>): Promise<Record<string, string>> {
    const wrong = questions
      .map((q) => ({ ...q, answer: answers[q.id] ?? "", why: answers[q.id] ? lawCheck(q.text, answers[q.id]) : [] }))
      .filter((q) => q.why.length > 0);
    if (wrong.length === 0) return answers;
    try {
      const fixed = await chat(
        [
          {
            role: "system",
            content: `You correct the laws in assessment answers.${stateRule}

Fix every listed problem using the names in the list above. Keep the rest of the answer as it is, with the same list format.
Reply with one JSON object only: { "answers": [ { "id": "q1", "answer": "..." } ] }`,
          },
          {
            role: "user",
            content: wrong.map((q) => `id ${q.id}\nQuestion: ${q.text}\nAnswer:\n${q.answer}\nProblems: ${q.why.join("; ")}`).join("\n\n"),
          },
        ],
        { temperature: 0.2, maxTokens: 4000, parse: (text) => new Map(readAnswers(parseJsonObject(text), "id")) },
      );
      const out = { ...answers };
      for (const q of wrong) {
        const next = fixed.get(q.id)?.slice(0, LIMITS.answerChars);
        if (next && lawCheck(q.text, next).length < q.why.length) out[q.id] = next;
      }
      return out;
    } catch {
      return answers; // writing the copy checks the laws again and shows what is still wrong
    }
  }

  // Live mode: send the model's text as it is written, so answers appear word by word.
  // Lines of JSON: {"delta":"…"} … then {"done":true,"answers":{…}} or {"error":"…"}; {"restart":true} if a model fails part way.
  if (raw.stream === true) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: object) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        try {
          const answers = await chatStream(
            messages,
            options,
            (delta) => send({ delta }),
            () => send({ restart: true }),
          );
          send({ done: true, answers: await fixLaws(await fixCopiedPhrases(answers)) });
        } catch (err) {
          if (!(err instanceof OpenRouterError)) console.error("answer failed", err);
          send({ error: err instanceof OpenRouterError ? err.message : "Something went wrong while writing answers." });
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, {
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
    });
  }

  try {
    const answers = await fixLaws(await fixCopiedPhrases(await chat(messages, options)));
    return Response.json({ answers });
  } catch (err) {
    if (err instanceof OpenRouterError) return error(err.message, err.status);
    console.error("answer failed", err);
    return error("Something went wrong while writing answers.", 500);
  }
}

function error(message: string, status: number) {
  return Response.json({ error: message }, { status });
}
