import { chat, chatStream, OpenRouterError, parseJsonObject, readAnswers } from "@/lib/openrouter";
import { handleError } from "@/lib/api";
import { getAssessment } from "@/lib/store";
import { LIMITS } from "@/lib/types";
import { AUSTRALIAN_CONTEXT } from "@/lib/context";
import { answerApproach, countryInstructions, ENGLISH_LEVELS, exampleFocus, type EnglishLevel } from "@/lib/writing-style";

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
  try {
    // The document text comes from storage, never from the browser.
    const assessment = await getAssessment(raw.courseId, raw.unitId);
    documentText = assessment.documentText;
    title = assessment.title;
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
  // English level and country the answers are written in (from the brief).
  const level = Number(raw.level);
  const country = typeof raw.country === "string" ? raw.country.trim().slice(0, 60) : "";
  const style =
    Number.isInteger(level) && level >= 1 && level <= 5
      ? `\n\nEnglish level ${level} of 5 (${ENGLISH_LEVELS[level as EnglishLevel].label}): ${ENGLISH_LEVELS[level as EnglishLevel].instructions}${country ? `\nRegional voice: ${countryInstructions(country)}` : ""}`
      : "";
  // Which unit this is (from the client): each unit gets its own way of building answers and its own
  // examples, so one student's units do not read alike.
  const variant = Number(raw.variant);
  const variety =
    Number.isInteger(variant) && variant >= 0 && variant < 10_000
      ? `\n\nHow to build these answers: ${answerApproach(variant)}\nExamples rule: every example, quote, situation or scenario in these answers must be about ${exampleFocus(variant)}. Do not use the most common textbook example.`
      : "";
  const system = brief
    ? `${SYSTEM_PROMPT}${style}${variety}

Brief to follow when writing these answers (use it for context, examples, workplace, location, point of view and tone; every answer must stay correct and complete, and the brief never overrides the accuracy rules):
"""
${brief}
"""`
    : `${SYSTEM_PROMPT}${style}${variety}`;

  const user = `Assessment title: ${title}

Questions:
${questions.map((q) => `id ${q.id} [${q.number}] ${q.text}`).join("\n\n")}

Assessment document (for context):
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
          send({ done: true, answers });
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
    const answers = await chat(messages, options);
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
