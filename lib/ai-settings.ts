// Server-only. The AI choice (provider + model) and the provider keys, stored in MongoDB.
// Keys are encrypted; only the last 4 characters ever leave the server.
import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { isProvider, PROVIDERS, type ProviderId, type Usage } from "./ai-providers";
import { open, seal, type Sealed } from "./secrets";

if (typeof window !== "undefined") throw new Error("server only");

type StoredKey = Sealed & { last4: string; savedAt: string };
/** An extra OpenRouter account's key. The free daily limit counts per account, so several can be kept. */
type OpenRouterAccount = StoredKey & { id: string; name: string };
/** "env" = the OPENROUTER_API_KEY from .env; otherwise the id of a saved account. */
type OpenRouterChoice = "env" | string;
interface AiSettingsDoc {
  _id: "ai";
  openrouterAccounts?: OpenRouterAccount[];
  /** Which OpenRouter key is in use. Unset: the older single saved key if any, else .env. */
  openrouterActive?: OpenRouterChoice;
  provider?: ProviderId;
  model?: string;
  /** Token limit of the chosen model, when the provider publishes it. */
  context?: number;
  updatedAt?: string;
  keys: Partial<Record<ProviderId, StoredKey>>;
}

const col = async () => (await getDb()).collection<AiSettingsDoc>("settings");

async function load(): Promise<AiSettingsDoc> {
  const doc = await (await col()).findOne({ _id: "ai" });
  // The record can exist without keys (a model chosen with a .env key), so default the map.
  return { _id: "ai", ...doc, keys: doc?.keys ?? {} };
}

/** .env keys still work as a fallback (OPENROUTER_API_KEY was the original setup). */
const ENV_KEY: Partial<Record<ProviderId, string>> = { openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY", openrouter: "OPENROUTER_API_KEY" };

/** The usable key for a provider: the saved one first, then .env. Server-side only. */
export async function keyFor(provider: ProviderId, doc?: AiSettingsDoc): Promise<string | null> {
  const d = doc ?? (await load());
  if (provider === "openrouter" && d.openrouterActive) {
    if (d.openrouterActive === "env") return process.env.OPENROUTER_API_KEY || null;
    const account = d.openrouterAccounts?.find((a) => a.id === d.openrouterActive);
    if (account) return open(account);
  }
  const stored = d.keys[provider];
  if (stored) return open(stored);
  const env = ENV_KEY[provider];
  return (env && process.env[env]) || null;
}

/** What the Settings page may see: never a key, only whether one exists and its last 4 characters. */
export async function publicSettings() {
  const d = await load();
  const accounts = d.openrouterAccounts ?? [];
  const activeAccount = accounts.find((a) => a.id === d.openrouterActive);
  const envOpenRouter = Boolean(process.env.OPENROUTER_API_KEY);
  return {
    provider: d.provider ?? null,
    model: d.model ?? null,
    updatedAt: d.updatedAt ?? null,
    providers: PROVIDERS.map((p) => {
      // OpenRouter: what the chosen account is (a saved account, .env, or the older single saved key).
      const stored = p.id === "openrouter" && d.openrouterActive === "env" ? undefined : p.id === "openrouter" && activeAccount ? activeAccount : d.keys[p.id];
      const env = ENV_KEY[p.id];
      return {
        ...p,
        keySource: stored ? ("saved" as const) : env && process.env[env] ? ("env" as const) : null,
        last4: stored?.last4 ?? null,
        savedAt: stored?.savedAt ?? null,
      };
    }),
    openrouter: {
      hasEnvKey: envOpenRouter,
      active: activeAccount ? activeAccount.id : d.openrouterActive === "env" || (!d.keys.openrouter && envOpenRouter) ? "env" : null,
      accounts: accounts.map((a) => ({ id: a.id, name: a.name, last4: a.last4, savedAt: a.savedAt })),
    },
  };
}

export async function saveKey(provider: ProviderId, key: string) {
  const entry: StoredKey = { ...seal(key), last4: key.slice(-4), savedAt: new Date().toISOString() };
  await (await col()).updateOne({ _id: "ai" }, { $set: { [`keys.${provider}`]: entry } }, { upsert: true });
  cached = null;
}

export async function removeKey(provider: ProviderId) {
  const c = await col();
  await c.updateOne({ _id: "ai" }, { $unset: { [`keys.${provider}`]: "" } }, { upsert: true });
  // Without a key the provider cannot be the active choice any more (unless .env still has one).
  const d = await load();
  if (d.provider === provider && !(await keyFor(provider, d))) await c.updateOne({ _id: "ai" }, { $unset: { provider: "", model: "" } });
  cached = null;
}

/** Saves another OpenRouter account's key and switches to it. */
export async function addOpenRouterAccount(name: string, key: string) {
  const id = randomUUID();
  const account: OpenRouterAccount = { id, name, ...seal(key), last4: key.slice(-4), savedAt: new Date().toISOString() };
  await (await col()).updateOne(
    { _id: "ai" },
    { $push: { openrouterAccounts: account }, $set: { openrouterActive: id } },
    { upsert: true },
  );
  cached = null;
}

/** Switches the OpenRouter key in use: "env" or a saved account's id. */
export async function switchOpenRouterAccount(choice: OpenRouterChoice) {
  const d = await load();
  if (choice === "env" ? !process.env.OPENROUTER_API_KEY : !d.openrouterAccounts?.some((a) => a.id === choice)) {
    throw new Error("unknown account");
  }
  await (await col()).updateOne({ _id: "ai" }, { $set: { openrouterActive: choice } }, { upsert: true });
  cached = null;
}

/** Removes a saved OpenRouter account. If it was in use, the .env key is used again. */
export async function removeOpenRouterAccount(id: string) {
  const c = await col();
  const d = await load();
  const update: Record<string, unknown> = { $pull: { openrouterAccounts: { id } } };
  if (d.openrouterActive === id) update.$unset = { openrouterActive: "" };
  await c.updateOne({ _id: "ai" }, update);
  cached = null;
}

export async function selectModel(provider: ProviderId, model: string, context: number | undefined) {
  const c = await col();
  await c.updateOne({ _id: "ai" }, { $set: { provider, model, updatedAt: new Date().toISOString() } }, { upsert: true });
  await c.updateOne({ _id: "ai" }, context ? { $set: { context } } : { $unset: { context: "" } });
  cached = null;
}

/** Goes back to the default: OpenRouter free models, tried in turn. Saved keys are kept. */
export async function clearModel() {
  await (await col()).updateOne({ _id: "ai" }, { $unset: { provider: "", model: "", context: "" } }, { upsert: true });
  cached = null;
}

export type ActiveAi = { provider: ProviderId | null; model: string | null; context: number | null; key: string | null };

// Every AI request asks for the choice, so it is kept for a few seconds instead of read each time.
// A change made in Settings on this server clears it at once.
const CACHE_MS = 15_000;
let cached: { at: number; value: ActiveAi } | null = null;

/** What the AI routes use. null provider = nothing chosen yet: OpenRouter free models. */
export async function activeAi(): Promise<ActiveAi> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  const d = await load();
  const value: ActiveAi =
    d.provider && isProvider(d.provider) && d.model
      ? { provider: d.provider, model: d.model, context: d.context ?? null, key: await keyFor(d.provider, d) }
      : { provider: null, model: null, context: null, key: await keyFor("openrouter", d) };
  cached = { at: Date.now(), value };
  return value;
}

// ---------- token usage ----------

interface UsageDoc { _id: string; provider: ProviderId; model: string; requests: number; input: number; output: number; context?: number; firstUsed: string; lastUsed: string }
const usageCol = async () => (await getDb()).collection<UsageDoc>("ai_usage");

/** Add one request's tokens to that model's running totals (atomic, safe under concurrent requests). */
export async function recordUsage(provider: ProviderId, model: string, usage: Usage, context?: number | null) {
  const now = new Date().toISOString();
  await (await usageCol()).updateOne(
    { _id: `${provider}/${model}` },
    {
      $inc: { requests: 1, input: usage.input, output: usage.output },
      $set: { provider, model, lastUsed: now, ...(context ? { context } : {}) },
      $setOnInsert: { firstUsed: now },
    },
    { upsert: true },
  );
}

/** Per-model totals plus the overall total, for the Settings page. */
export async function usageSummary() {
  const rows = (await (await usageCol()).find({}).sort({ lastUsed: -1 }).toArray()).map((u) => ({
    provider: u.provider, model: u.model, requests: u.requests, input: u.input, output: u.output, total: u.input + u.output,
    context: u.context ?? null, firstUsed: u.firstUsed, lastUsed: u.lastUsed,
  }));
  const sum = (k: "requests" | "input" | "output" | "total") => rows.reduce((n, r) => n + r[k], 0);
  return { rows, overall: { requests: sum("requests"), input: sum("input"), output: sum("output"), total: sum("total") } };
}
