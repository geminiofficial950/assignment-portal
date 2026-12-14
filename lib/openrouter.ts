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
    throw new OpenRouterError(
      "OPENROUTER_API_KEY is not set. Add it to .env or .env.local and restart the server.",
      500,
    );
  }

  const tried = new Set<string>();
  const failures: string[] = [];
  let authFailed = false;

  const attempt = async (model: string): Promise<{ ok: true; value: T } | { ok: false }> => {
    tried.add(model);
    options.onAttempt?.(model, tried.size);
    try {
      const text = await callModel(apiKey, model, messages, options);
      const value = options.parse ? options.parse(text) : (text as T);
      return { ok: true, value };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (err instanceof OpenRouterError && err.status === 401) authFailed = true;
      failures.push(`${model}: ${reason}`);
      console.warn(`[openrouter] ${model} failed, trying next model: ${reason}`);
      return { ok: false };
    }
  };

  for (const model of PREFERRED_MODELS) {
    if (tried.size >= MAX_ATTEMPTS) break;
    const r = await attempt(model);
    if (r.ok) return r.value;
    if (authFailed) break;
  }

  if (!authFailed) {
    for (const model of await discoverFreeChatModels()) {
      if (tried.size >= MAX_ATTEMPTS) break;
      if (tried.has(model)) continue;
      const r = await attempt(model);
      if (r.ok) return r.value;
      if (authFailed) break;
    }
  }

  if (authFailed) {
    throw new OpenRouterError("OpenRouter rejected the API key. Check OPENROUTER_API_KEY in your .env file.", 502);
  }
  console.error("[openrouter] all models failed", failures);
  throw new OpenRouterError(
    `No model could finish this right now (${tried.size} tried). Free models are often busy, so try again in a minute.`,
    503,
  );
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
    throw new OpenRouterError(timedOut ? "timed out" : "could not reach OpenRouter", 502);
  }

  const data = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  } | null;

  if (!res.ok || data?.error) {
    throw new OpenRouterError(data?.error?.message ?? `HTTP ${res.status}`, res.status);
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
