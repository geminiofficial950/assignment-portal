// Live answer writing: reads the streamed reply from /api/answer and pulls out each answer
// while it is still being written, so the boxes fill word by word.
import { friendlyStatus, OFFLINE_MESSAGE } from "../errors";

/**
 * Answers found so far in a partly written reply like {"answers":[{"id":"q1","answer":"Diversity is…
 * The last answer may be unfinished; that is the point, it shows the words as they arrive.
 */
export function partialAnswers(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /"id"\s*:\s*"([^"]+)"\s*,\s*"answer"\s*:\s*"((?:[^"\\]|\\.)*)/g;
  for (const m of raw.matchAll(re)) out[m[1]] = unescapeJson(m[2]);
  return out;
}

function unescapeJson(s: string): string {
  // Drop a half-received escape at the end (a lone "\" or an incomplete "\u12").
  const safe = s.replace(/\\(u[0-9a-fA-F]{0,3})?$/, "");
  try {
    return JSON.parse(`"${safe}"`);
  } catch {
    return safe.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
}

/** How far along an answer is, from the characters written so far (it never claims 100% until done). */
export const liveFraction = (chars: number) => Math.min(0.95, 1 - Math.exp(-chars / 450));

/**
 * Streams one request's answers. onText gets the answers written so far each time new words arrive;
 * resolves with the final checked answers, or rejects with a short message.
 */
export async function streamAnswers(
  body: object,
  onText: (partial: Record<string, string>) => void,
): Promise<Record<string, string>> {
  let res: Response;
  try {
    res = await fetch("/api/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, stream: true }),
    });
  } catch {
    throw new Error(OFFLINE_MESSAGE);
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error ?? friendlyStatus(res.status));
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let raw = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end = buffer.indexOf("\n");
    while (end !== -1) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      end = buffer.indexOf("\n");
      if (!line) continue;
      let event: { delta?: string; restart?: boolean; done?: boolean; answers?: Record<string, string>; error?: string };
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event.error) throw new Error(event.error);
      if (event.done) return event.answers ?? {};
      if (event.restart) raw = "";
      if (event.delta) raw += event.delta;
      onText(partialAnswers(raw));
    }
  }
  throw new Error("The answer stopped part way. Please try again.");
}

/**
 * Types answers into their boxes a few words at a time, at a steady pace, however the AI sends them
 * (some models send whole paragraphs at once). Call setTarget as text arrives and finish at the end.
 */
export function createTypewriter(onFrame: (shown: Record<string, string>) => void) {
  const target: Record<string, string> = {};
  const shown: Record<string, string> = {};
  let done: (() => void) | null = null;

  const tick = () => {
    let changed = false;
    let behind = false;
    for (const id of Object.keys(target)) {
      const want = target[id];
      const have = shown[id] ?? "";
      if (!want.startsWith(have)) {
        // The reply was restarted or corrected: start this box again from the new text.
        shown[id] = "";
        changed = true;
        behind = true;
        continue;
      }
      if (have.length >= want.length) continue;
      // Catch up within about a second, a word at a time.
      const step = Math.max(3, Math.ceil((want.length - have.length) / 25));
      let next = want.indexOf(" ", have.length + step);
      if (next === -1) next = want.length;
      shown[id] = want.slice(0, next + 1);
      changed = true;
      if (shown[id].length < want.length) behind = true;
    }
    if (changed) onFrame({ ...shown });
    if (!behind && done) {
      clearInterval(timer);
      done();
    }
  };
  const timer = setInterval(tick, 40);

  return {
    setTarget(texts: Record<string, string>) {
      Object.assign(target, texts);
    },
    /** Shows the final text (typing out whatever is left) and resolves once every box is complete. */
    finish(final: Record<string, string>): Promise<void> {
      Object.assign(target, final);
      return new Promise<void>((resolve) => {
        done = resolve;
      });
    },
    stop() {
      clearInterval(timer);
    },
    shownLength: (id: string) => (shown[id] ?? "").length,
  };
}

/** While the AI is still thinking, the bar creeps forward with time so it never looks stuck. */
export const waitingFraction = (elapsedMs: number) => 0.3 * (1 - Math.exp(-elapsedMs / 8000));
