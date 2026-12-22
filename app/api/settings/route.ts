// AI settings: provider keys (encrypted, never returned) and the model the app uses.
import { connection } from "next/server";
import { sameOrigin } from "@/lib/api";
import { isProvider, listModels, PROVIDERS, ProviderError } from "@/lib/ai-providers";
import {
  addOpenRouterAccount,
  clearModel,
  keyFor,
  publicSettings,
  removeKey,
  removeOpenRouterAccount,
  saveKey,
  selectModel,
  usageSummary,
  switchOpenRouterAccount,
} from "@/lib/ai-settings";

const label = (id: string) => PROVIDERS.find((p) => p.id === id)?.label ?? id;
const forbidden = () => Response.json({ error: "Forbidden" }, { status: 403 });

export async function GET() {
  await connection();
  try {
    const usage = await usageSummary();
    // OpenRouter publishes token limits without a key: fill them in for models used by default.
    if (usage.rows.some((r) => r.provider === "openrouter" && !r.context)) {
      const list = await listModels("openrouter", "").catch(() => []);
      for (const r of usage.rows) if (r.provider === "openrouter" && !r.context) r.context = list.find((m) => m.id === r.model)?.context ?? null;
    }
    return Response.json({ ...(await publicSettings()), usage });
  } catch (e) {
    console.error("settings GET failed:", (e as Error).message);
    return Response.json({ error: "Could not load settings." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbidden();
  const b = (await req.json().catch(() => ({}))) as { op?: string; provider?: string; key?: string; model?: string; name?: string; account?: string };

  try {
    if (b.op === "default") {
      await clearModel();
      return Response.json(await publicSettings());
    }

    // OpenRouter accounts: the .env key stays as it is; extra accounts are saved and switched between.
    if (b.op === "addAccount") {
      const key = String(b.key ?? "").trim();
      const name = String(b.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
      if (key.length < 20 || key.length > 400 || /\s/.test(key)) return Response.json({ error: "That does not look like an API key. Paste the whole key." }, { status: 422 });
      await listModels("openrouter", key); // proves the key works before it is stored
      const count = (await publicSettings()).openrouter.accounts.length;
      await addOpenRouterAccount(name || `Account ${count + 1}`, key);
      return Response.json(await publicSettings());
    }
    if (b.op === "useAccount" || b.op === "removeAccount") {
      const account = String(b.account ?? "");
      if (!account || account.length > 64) return Response.json({ error: "Choose an account." }, { status: 400 });
      if (b.op === "removeAccount") await removeOpenRouterAccount(account);
      else {
        try {
          await switchOpenRouterAccount(account);
        } catch {
          return Response.json({ error: "That account is not saved any more. Reload the page." }, { status: 404 });
        }
      }
      return Response.json(await publicSettings());
    }

    if (!isProvider(b.provider)) return Response.json({ error: "Choose a provider." }, { status: 400 });
    const provider = b.provider;

    if (b.op === "models") {
      const key = await keyFor(provider);
      if (!key && provider !== "openrouter") return Response.json({ error: `Add an API key for ${label(provider)} first.` }, { status: 422 });
      return Response.json({ models: await listModels(provider, key ?? "") });
    }

    if (b.op === "saveKey") {
      const key = String(b.key ?? "").trim();
      if (key.length < 20 || key.length > 400 || /\s/.test(key)) return Response.json({ error: "That does not look like an API key. Paste the whole key." }, { status: 422 });
      await listModels(provider, key); // proves the key works before it is stored
      await saveKey(provider, key);
      return Response.json(await publicSettings());
    }

    if (b.op === "removeKey") {
      await removeKey(provider);
      return Response.json(await publicSettings());
    }

    if (b.op === "select") {
      const model = String(b.model ?? "").trim();
      if (!model) return Response.json({ error: "Choose a model." }, { status: 400 });
      const key = await keyFor(provider);
      if (!key) return Response.json({ error: `Add an API key for ${label(provider)} first.` }, { status: 422 });
      // For OpenRouter the list holds free models only, so a paid model can never be chosen.
      const info = (await listModels(provider, key)).find((m) => m.id === model);
      if (!info) return Response.json({ error: provider === "openrouter" ? "Only free OpenRouter models can be used." : "That model is not available for this key." }, { status: 422 });
      await selectModel(provider, model, info.context);
      return Response.json(await publicSettings());
    }
    return Response.json({ error: "Unknown operation." }, { status: 400 });
  } catch (e) {
    if (e instanceof ProviderError) return Response.json({ error: e.message }, { status: e.status });
    const msg = (e as Error).message ?? "";
    if (/SETTINGS_SECRET/.test(msg)) return Response.json({ error: msg }, { status: 500 });
    console.error("settings POST failed:", b.op, b.provider, msg); // provider errors never contain the key
    return Response.json({ error: e instanceof Error && e.name === "TimeoutError" ? "The provider did not respond in time. Try again." : "Could not reach the provider or the database." }, { status: 502 });
  }
}
