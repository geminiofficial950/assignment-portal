// Server-only: reads the OpenRouter key from the environment. Never import from client components.

import { discoverFreeChatModels, MAX_ATTEMPTS, PREFERRED_MODELS } from "./models";

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const ATTEMPT_TIMEOUT_MS = 120_000;

export class OpenRouterError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type ChatMessage = { role: "system" | "user"; content: string };

type ChatOptions<T> = {
  temperature?: number;
  maxTokens?: number;
  /** Checks the reply. Throw to reject it, and the next model is tried. */
  parse?: (text: string) => T;
  /** Called before each model is tried (1 for the first), e.g. to show progress. */
  onAttempt?: (model: string, attempt: number) => void;
};

/**
 * Sends the chat to one model at a time and returns the first good answer.
 * Any failure (error response, rate limit, timeout, empty or unparsable reply) moves on to the next model.
 */
export async function chat<T = string>(messages: ChatMessage[], options: ChatOptions<T> = {}): Promise<T> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new OpenRouterError("The AI key is missing. Add OPENROUTER_API_KEY in the server settings.", 500);
  }

  const tried = new Set<string>();
  const failures: Failure[] = [];
  // Problems with the key or account (bad key, no credits) are the same for every model, so stop early.
  const stopNow = () => failures.some(isAccountProblem);

  const attempt = async (model: string): Promise<{ ok: true; value: T } | { ok: false }> => {
    tried.add(model);
    options.onAttempt?.(model, tried.size);
    try {
      const text = await callModel(apiKey, model, messages, options);
      const value = options.parse ? options.parse(text) : (text as T);
      return { ok: true, value };
    } catch (err) {
      const failure: Failure = {
        status: err instanceof OpenRouterError ? err.status : 0,
        message: err instanceof Error ? err.message : String(err),
      };
      failures.push(failure);
      console.warn(`[openrouter] ${model} failed (${failure.status}): ${failure.message}`);
      return { ok: false };
    }
  };

  for (const model of PREFERRED_MODELS) {
    if (tried.size >= MAX_ATTEMPTS || stopNow()) break;
    const r = await attempt(model);
    if (r.ok) return r.value;
  }
  if (!stopNow()) {
    for (const model of await discoverFreeChatModels()) {
      if (tried.size >= MAX_ATTEMPTS || stopNow()) break;
      if (tried.has(model)) continue;
      const r = await attempt(model);
      if (r.ok) return r.value;
    }
  }

  console.error("[openrouter] all models failed", failures);
  throw friendlyError(failures);
}

type Failure = { status: number; message: string };

const isAccountProblem = (f: Failure) =>
  f.status === 401 || f.status === 402 || /insufficient|credit|key limit|quota|payment/i.test(f.message);

/** One short, plain message for the user, saying what happened and what to do. */
function friendlyError(failures: Failure[]): OpenRouterError {
  const any = (test: (f: Failure) => boolean) => failures.some(test);
  if (any((f) => f.status === 401 || /invalid.*key|no auth|user not found/i.test(f.message))) {
    return new OpenRouterError("The AI key is not valid. Please check the OpenRouter key and try again.", 502);
  }
  if (any((f) => f.status === 402 || /insufficient|credit|payment/i.test(f.message))) {
    return new OpenRouterError("AI credits have run out. Please add credits on OpenRouter and try again.", 402);
  }
  if (any((f) => /key limit|quota/i.test(f.message))) {
    return new OpenRouterError("The AI key has reached its limit. Please raise the limit on OpenRouter and try again.", 402);
  }
  if (any((f) => f.status === 429 && /per.?day|daily|free-models/i.test(f.message))) {
    return new OpenRouterError("Today's free AI limit is used up. Add credits on OpenRouter or try again tomorrow.", 429);
  }
  if (any((f) => f.status === 429)) {
    return new OpenRouterError("The AI is busy right now. Please wait a minute and try again.", 429);
  }
  if (failures.length && failures.every((f) => f.status === 408)) {
    return new OpenRouterError("The AI took too long to answer. Please try again.", 504);
  }
  if (failures.length && failures.every((f) => f.status === 0)) {
    return new OpenRouterError("Could not reach the AI service. Check the internet connection and try again.", 502);
  }
  return new OpenRouterError("The AI could not finish this right now. Please try again in a minute.", 503);
}

async function callModel(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  options: { temperature?: number; maxTokens?: number },
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Assessment writer",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 8000,
      }),
      signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    throw new OpenRouterError(timedOut ? "timed out" : "could not reach OpenRouter", timedOut ? 408 : 0);
  }

  const data = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string; code?: number };
  } | null;

  if (!res.ok || data?.error) {
    // OpenRouter can report an error inside a 200 reply, with its own code.
    const status = typeof data?.error?.code === "number" ? data.error.code : res.status;
    throw new OpenRouterError(data?.error?.message ?? `HTTP ${res.status}`, status);
  }
  const content = data?.choices?.[0]?.message?.content?.trim();
  if (!content) throw new OpenRouterError("empty answer", 502);
  return content;
}

/** Pulls the first JSON object out of a model reply that may be wrapped in a code fence. */
export function parseJsonObject(text: string): Record<string, unknown> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new OpenRouterError("reply was not JSON", 502);
  try {
    const value = JSON.parse(text.slice(start, end + 1));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new OpenRouterError("reply had malformed JSON", 502);
  }
}

/**
 * Like chat(), but streams the reply: onDelta receives each new piece of text as the model writes it.
 * If a model fails, the next one is tried; onRestart tells the caller to clear what was shown so far.
 */
export async function chatStream<T = string>(
  messages: ChatMessage[],
  options: ChatOptions<T>,
  onDelta: (text: string) => void,
  onRestart: () => void,
): Promise<T> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new OpenRouterError("The AI key is missing. Add OPENROUTER_API_KEY in the server settings.", 500);
  }
  const tried = new Set<string>();
  const failures: Failure[] = [];
  const stopNow = () => failures.some(isAccountProblem);
  let shown = false;

  const attempt = async (model: string): Promise<{ ok: true; value: T } | { ok: false }> => {
    tried.add(model);
    if (shown) {
      onRestart();
      shown = false;
    }
    try {
      const text = await streamModel(apiKey, model, messages, options, (d) => {
        shown = true;
        onDelta(d);
      });
      return { ok: true, value: options.parse ? options.parse(text) : (text as T) };
    } catch (err) {
      const failure: Failure = {
        status: err instanceof OpenRouterError ? err.status : 0,
        message: err instanceof Error ? err.message : String(err),
      };
      failures.push(failure);
      console.warn(`[openrouter] ${model} failed while streaming (${failure.status}): ${failure.message}`);
      return { ok: false };
    }
  };

  for (const model of PREFERRED_MODELS) {
    if (tried.size >= MAX_ATTEMPTS || stopNow()) break;
    const r = await attempt(model);
    if (r.ok) return r.value;
  }
  if (!stopNow()) {
    for (const model of await discoverFreeChatModels()) {
      if (tried.size >= MAX_ATTEMPTS || stopNow()) break;
      if (tried.has(model)) continue;
      const r = await attempt(model);
      if (r.ok) return r.value;
    }
  }
  console.error("[openrouter] all models failed while streaming", failures);
  throw friendlyError(failures);
}

/** Reads OpenRouter's server-sent events and returns the full text, reporting each piece as it arrives. */
async function streamModel(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  options: { temperature?: number; maxTokens?: number },
  onDelta: (text: string) => void,
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "Assessment writer" },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 8000,
        stream: true,
      }),
      signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    throw new OpenRouterError(timedOut ? "timed out" : "could not reach OpenRouter", timedOut ? 408 : 0);
  }
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null;
    const status = typeof data?.error?.code === "number" ? data.error.code : res.status;
    throw new OpenRouterError(data?.error?.message ?? `HTTP ${res.status}`, status);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end = buffer.indexOf("\n");
      while (end !== -1) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        end = buffer.indexOf("\n");
        if (!line.startsWith("data:")) continue; // comments like ": OPENROUTER PROCESSING"
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") return finish(text);
        let event: { error?: { message?: string; code?: number }; choices?: { delta?: { content?: string } }[] };
        try {
          event = JSON.parse(payload);
        } catch {
          continue;
        }
        if (event.error) {
          throw new OpenRouterError(event.error.message ?? "stream error", event.error.code ?? 502);
        }
        const piece = event.choices?.[0]?.delta?.content;
        if (piece) {
          text += piece;
          onDelta(piece);
        }
      }
    }
  } catch (err) {
    if (err instanceof OpenRouterError) throw err;
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    throw new OpenRouterError(timedOut ? "timed out" : "the reply stopped part way", timedOut ? 408 : 502);
  }
  return finish(text);
}

function finish(text: string): string {
  if (!text.trim()) throw new OpenRouterError("empty answer", 502);
  return text.trim();
}
