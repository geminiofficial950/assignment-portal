// Server-only: reads the OpenRouter key from the environment. Never import from client components.

import { generate, PROVIDERS, type ProviderId, type Usage } from "./ai-providers";
import { activeAi, recordUsage, type ActiveAi } from "./ai-settings";
import { discoverFreeChatModels, MAX_ATTEMPTS, PREFERRED_MODELS } from "./models";

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
/** Longest one model may take for a whole reply. */
const ATTEMPT_TIMEOUT_MS = 120_000;
/** A model that sends nothing for this long is given up on, and the next one is tried. */
const STALL_TIMEOUT_MS = 30_000;
/** How long a model that just failed is skipped: gone models for an hour, busy ones for a minute. */
const COOLDOWN_GONE_MS = 60 * 60 * 1000;
const COOLDOWN_BUSY_MS = 60 * 1000;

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
  /** Cancels the call: the request to the AI is dropped and no other model is tried. Throws the signal's reason. */
  signal?: AbortSignal;
};

// Shared by every request on this server: the model that answered last is tried first,
// and models that just failed are skipped, so one dead or busy model does not slow every request.
let lastGood: string | null = null;
const coolUntil = new Map<string, number>();

function rememberFailure(model: string, status: number) {
  const wait = status === 404 ? COOLDOWN_GONE_MS : status === 429 || status === 408 || status >= 500 ? COOLDOWN_BUSY_MS : 0;
  if (wait) coolUntil.set(model, Date.now() + wait);
  if (lastGood === model) lastGood = null;
}

/** Models to try, in order: the last one that worked, the preferred ones, then other free ones. Cooling models go last. */
async function candidates(): Promise<string[]> {
  const all = [...new Set([...(lastGood ? [lastGood] : []), ...PREFERRED_MODELS, ...(await discoverFreeChatModels())])];
  const now = Date.now();
  const ready = all.filter((m) => (coolUntil.get(m) ?? 0) <= now);
  const cooling = all.filter((m) => (coolUntil.get(m) ?? 0) > now);
  return [...ready, ...cooling];
}

/**
 * Sends the chat to one model at a time and returns the first good answer.
 * Any failure (error response, rate limit, timeout, empty or unparsable reply) moves on to the next model.
 * The reply is streamed even here, so a model that stops sending is noticed within seconds.
 */
export async function chat<T = string>(messages: ChatMessage[], options: ChatOptions<T> = {}): Promise<T> {
  return chatStream(messages, options, () => undefined, () => undefined);
}

type Failure = { status: number; message: string };

const isAccountProblem = (f: Failure) =>
  f.status === 401 || f.status === 402 || /insufficient|credit|key limit|quota|payment/i.test(f.message);

/** One short, plain message for the user, saying what happened and what to do. */
function friendlyError(failures: Failure[]): OpenRouterError {
  const any = (test: (f: Failure) => boolean) => failures.some(test);
  if (any((f) => f.status === 401 || /invalid.*key|no auth|user not found/i.test(f.message))) {
    return new OpenRouterError("The AI key is not valid. Check it in Settings and try again.", 502);
  }
  // Checked before credits: OpenRouter's daily-limit message also mentions credits ("Add 10 credits to unlock…").
  if (any((f) => f.status === 429 && /per.?day|daily|free-models/i.test(f.message))) {
    return new OpenRouterError(
      "Today's free AI limit is used up (it counts per OpenRouter account, not per key). Add credits on OpenRouter, add another AI key in Settings, or try again tomorrow.",
      429,
    );
  }
  if (any((f) => f.status === 402 || /insufficient|credit|payment/i.test(f.message))) {
    return new OpenRouterError("AI credits have run out. Please add credits on OpenRouter and try again.", 402);
  }
  if (any((f) => /key limit|quota/i.test(f.message))) {
    return new OpenRouterError("The AI key has reached its limit. Please raise the limit on OpenRouter and try again.", 402);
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

/** Pulls the first JSON object out of a model reply that may be wrapped in a code fence. */
export function parseJsonObject(text: string): Record<string, unknown> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new OpenRouterError("reply was not JSON", 502);
  const raw = text.slice(start, end + 1);
  // Models often put real line breaks and tabs inside strings, which JSON does not allow: escape them and try again.
  for (const candidate of [raw, escapeControlCharsInStrings(raw)]) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      // try the next form
    }
  }
  throw new OpenRouterError("reply had malformed JSON", 502);
}

/** Escapes raw newlines, carriage returns and tabs that appear inside JSON strings. */
export function escapeControlCharsInStrings(json: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of json) {
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      else if (ch === "\n") {
        out += "\\n";
        continue;
      } else if (ch === "\r") {
        out += "\\r";
        continue;
      } else if (ch === "\t") {
        out += "\\t";
        continue;
      }
    } else if (ch === '"') inString = true;
    out += ch;
  }
  return out;
}

/**
 * The answers in a reply, as [id, answer] pairs. Models do not always keep the asked shape, so both
 * { "answers": [ { "<idKey>": "q1", "answer": "…" } ] } and { "answers": { "q1": "…" } } are read.
 */
export function readAnswers(json: Record<string, unknown>, idKey: string): [string, string][] {
  const list = json.answers;
  const pairs: [unknown, unknown][] = Array.isArray(list)
    ? list.map((a) => (a && typeof a === "object" ? [(a as Record<string, unknown>)[idKey] ?? (a as Record<string, unknown>).id, (a as Record<string, unknown>).answer] : [null, null]))
    : list && typeof list === "object"
      ? Object.entries(list)
      : [];
  return pairs.flatMap(([id, answer]) =>
    typeof id === "string" && typeof answer === "string" && answer.trim() ? [[id.trim(), answer.trim()] as [string, string]] : [],
  );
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
  // The provider and model chosen in Settings; nothing chosen means OpenRouter free models.
  const ai = await activeAi().catch((err) => {
    console.error("[ai] could not read the AI settings", err instanceof Error ? err.message : err);
    return null;
  });
  if (ai?.provider && ai.provider !== "openrouter") return viaProvider(ai as ActiveAi & { provider: ProviderId; model: string }, messages, options, onDelta);

  const apiKey = ai?.key ?? process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new OpenRouterError("The AI key is missing. Add an OpenRouter key in Settings.", 500);
  }
  const failures: Failure[] = [];
  let attempts = 0;
  let shown = false;
  // A model chosen in Settings goes first; free models stay as the fallback.
  const order = ai?.provider === "openrouter" && ai.model ? [...new Set([ai.model, ...(await candidates())])] : await candidates();

  for (const model of order) {
    // Problems with the key or account (bad key, no credits) are the same for every model, so stop early.
    if (attempts >= MAX_ATTEMPTS || failures.some(isAccountProblem)) break;
    options.signal?.throwIfAborted();
    attempts++;
    options.onAttempt?.(model, attempts);
    if (shown) {
      onRestart();
      shown = false;
    }
    let replied = false;
    let lastText = "";
    try {
      let usage: Usage | undefined;
      const text = await streamModel(
        apiKey,
        model,
        messages,
        options,
        (d) => {
          shown = true;
          onDelta(d);
        },
        (u) => (usage = u),
      );
      if (usage) void recordUsage("openrouter", model, usage).catch(() => undefined);
      lastText = text;
      replied = true;
      const value = options.parse ? options.parse(text) : (text as T);
      lastGood = model;
      return value;
    } catch (err) {
      options.signal?.throwIfAborted(); // cancelled, so the model did not fail
      const failure: Failure = {
        status: err instanceof OpenRouterError ? err.status : 0,
        message: err instanceof Error ? err.message : String(err),
      };
      failures.push(failure);
      // A reply that did not pass the check says nothing about the model being down.
      if (!replied) rememberFailure(model, failure.status);
      console.warn(`[openrouter] ${model} failed (${failure.status}): ${failure.message}`);
      if (replied) console.warn(`[openrouter] start of the rejected reply: ${lastText.slice(0, 300)}`);
    }
  }
  console.error("[openrouter] all models failed", failures);
  throw friendlyError(failures);
}

/**
 * Asks for no reasoning: reasoning models otherwise think for a long time before the first word,
 * and can spend the whole token budget on it. A model that cannot turn it off is asked for little.
 */
async function streamModel(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  options: { temperature?: number; maxTokens?: number; signal?: AbortSignal },
  onDelta: (text: string) => void,
  onUsage: (usage: Usage) => void,
): Promise<string> {
  try {
    return await streamOnce(apiKey, model, messages, options, { enabled: false }, onDelta, onUsage);
  } catch (err) {
    if (err instanceof OpenRouterError && err.status === 400 && /reasoning/i.test(err.message)) {
      return streamOnce(apiKey, model, messages, options, { effort: "low" }, onDelta, onUsage);
    }
    throw err;
  }
}

/** Reads OpenRouter's server-sent events and returns the full text, reporting each piece as it arrives. */
async function streamOnce(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  options: { temperature?: number; maxTokens?: number; signal?: AbortSignal },
  reasoning: { enabled: false } | { effort: "low" },
  onDelta: (text: string) => void,
  onUsage: (usage: Usage) => void,
): Promise<string> {
  // Gives up when the whole reply takes too long, or when nothing arrives for a while.
  const controller = new AbortController();
  let stalled = false;
  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, STALL_TIMEOUT_MS);
  };
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(ATTEMPT_TIMEOUT_MS), ...(options.signal ? [options.signal] : [])]);
  const timeoutError = () => new OpenRouterError(stalled ? "stopped sending" : "timed out", 408);
  const isAbort = (err: unknown) => err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");

  alive();
  try {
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
          reasoning,
          stream: true,
          usage: { include: true }, // token counts arrive in the last event, for Settings
        }),
        signal,
      });
    } catch (err) {
      throw isAbort(err) ? timeoutError() : new OpenRouterError("could not reach OpenRouter", 0);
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
        alive(); // any bytes, including keep-alive comments and reasoning, show the model is working
        buffer += decoder.decode(value, { stream: true });
        let end = buffer.indexOf("\n");
        while (end !== -1) {
          const line = buffer.slice(0, end).trim();
          buffer = buffer.slice(end + 1);
          end = buffer.indexOf("\n");
          if (!line.startsWith("data:")) continue; // comments like ": OPENROUTER PROCESSING"
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") return finish(text);
          let event: {
            error?: { message?: string; code?: number };
            choices?: { delta?: { content?: string } }[];
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          try {
            event = JSON.parse(payload);
          } catch {
            continue;
          }
          if (event.error) {
            throw new OpenRouterError(event.error.message ?? "stream error", event.error.code ?? 502);
          }
          if (event.usage) onUsage({ input: event.usage.prompt_tokens ?? 0, output: event.usage.completion_tokens ?? 0 });
          const piece = event.choices?.[0]?.delta?.content;
          if (piece) {
            text += piece;
            onDelta(piece);
          }
        }
      }
    } catch (err) {
      if (err instanceof OpenRouterError) throw err;
      throw isAbort(err) ? timeoutError() : new OpenRouterError("the reply stopped part way", 502);
    }
    return finish(text);
  } finally {
    clearTimeout(stallTimer);
  }
}

/**
 * OpenAI, Anthropic or Gemini, as chosen in Settings. Their reply comes in one piece (the page types
 * it out), and a failed or unusable reply is tried once more before giving up.
 */
async function viaProvider<T>(
  ai: ActiveAi & { provider: ProviderId; model: string },
  messages: ChatMessage[],
  options: ChatOptions<T>,
  onDelta: (text: string) => void,
): Promise<T> {
  const name = PROVIDERS.find((p) => p.id === ai.provider)?.label ?? ai.provider;
  if (!ai.key) throw new OpenRouterError(`There is no API key for ${name}. Add one in Settings.`, 500);
  const prompt = {
    system: messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n"),
    user: messages.filter((m) => m.role === "user").map((m) => m.content).join("\n\n"),
    temperature: options.temperature ?? 0.7,
    maxTokens: options.maxTokens ?? 8000,
    signal: options.signal,
  };
  const failures: Failure[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    options.signal?.throwIfAborted();
    options.onAttempt?.(ai.model, attempt);
    let reply: Awaited<ReturnType<typeof generate>>;
    try {
      reply = await generate(ai.provider, ai.key, ai.model, prompt);
    } catch (err) {
      options.signal?.throwIfAborted();
      const timedOut = err instanceof DOMException && err.name === "TimeoutError";
      failures.push({ status: timedOut ? 408 : 0, message: timedOut ? "timed out" : `could not reach ${name}` });
      continue;
    }
    if (reply.usage) void recordUsage(ai.provider, ai.model, reply.usage, ai.context).catch(() => undefined);
    if (!reply.ok) {
      const status = /key rejected/.test(reply.error) ? 401 : /model not found/.test(reply.error) ? 404 : Number(reply.error.match(/HTTP (\d+)/)?.[1] ?? 502);
      failures.push({ status, message: reply.error });
      console.warn(`[ai] ${ai.provider}/${ai.model} failed (${status}): ${reply.error}`);
      if (!reply.retry && !/truncated|empty/.test(reply.error)) break;
      continue;
    }
    try {
      const value = options.parse ? options.parse(reply.text) : (reply.text as T);
      onDelta(reply.text);
      return value;
    } catch (err) {
      failures.push({ status: 502, message: err instanceof Error ? err.message : "unusable reply" });
      console.warn(`[ai] ${ai.provider}/${ai.model} reply rejected: ${reply.text.slice(0, 300)}`);
    }
  }
  if (failures.some((f) => f.status === 404)) {
    throw new OpenRouterError(`The model chosen in Settings is not available from ${name} any more. Choose another one.`, 502);
  }
  if (failures.some((f) => /truncated/.test(f.message))) {
    throw new OpenRouterError("The AI reply was cut off. Try again, or choose a model with a larger limit in Settings.", 502);
  }
  throw friendlyError(failures);
}

function finish(text: string): string {
  if (!text.trim()) throw new OpenRouterError("empty answer", 502);
  return text.trim();
}
