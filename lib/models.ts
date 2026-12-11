// Server-only. The app picks the model automatically.
//
// PREFERRED models are tried first, in order. If all of them fail, free chat models
// discovered from OpenRouter's model list are tried next.
//
// Not usable here (they do not work with the chat/completions endpoint):
// - perplexity/pplx-decider-flash-v1.3:free  (decisions model, /api/alpha/decisions)
// - nvidia/nemotron-3.5-rerank-8b:free       (reranker, scores text but does not write it)
export const PREFERRED_MODELS = ["meta/muse-ember-1.1:free"];

/** At most this many models are tried for one request. */
export const MAX_ATTEMPTS = 5;

const MODELS_URL = "https://openrouter.ai/api/v1/models";
const CACHE_MS = 10 * 60 * 1000;
// Model families that are not chat models even when they are listed with text output.
const NON_CHAT = /rerank|embed|decider|decision|guard|moderation|tts|whisper|transcrib|image|vision-only/i;

let cache: { at: number; ids: string[] } | null = null;

/** Free chat models currently listed on OpenRouter, best-effort. Never throws. */
export async function discoverFreeChatModels(): Promise<string[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.ids;
  try {
    const res = await fetch(MODELS_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: {
        id?: string;
        context_length?: number;
        pricing?: { prompt?: string; completion?: string };
        architecture?: { input_modalities?: string[]; output_modalities?: string[] };
      }[];
    };
    const ids = (json.data ?? [])
      .filter(
        (m) =>
          typeof m.id === "string" &&
          m.id.endsWith(":free") &&
          Number(m.pricing?.prompt) === 0 &&
          Number(m.pricing?.completion) === 0 &&
          (m.architecture?.input_modalities ?? ["text"]).includes("text") &&
          (m.architecture?.output_modalities ?? ["text"]).includes("text") &&
          !NON_CHAT.test(m.id),
      )
      // Long context first: assessments can be long.
      .sort((a, b) => (b.context_length ?? 0) - (a.context_length ?? 0))
      .map((m) => m.id as string)
      .filter((id) => !PREFERRED_MODELS.includes(id));
    cache = { at: Date.now(), ids };
    return ids;
  } catch {
    return [];
  }
}
