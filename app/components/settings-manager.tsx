"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertIcon, CheckIcon } from "./icons";
import { api, btnGhost, btnPrimary, btnSecondary, card, glassBar, inputBase, SelectBox } from "./ui";

type ProviderId = "openai" | "anthropic" | "gemini" | "openrouter";
type ProviderView = { id: ProviderId; label: string; keyHint: string; keySource: "saved" | "env" | null; last4: string | null; savedAt: string | null };
type UsageRow = { provider: ProviderId; model: string; requests: number; input: number; output: number; total: number; context: number | null; lastUsed: string };
type UsageTotals = { requests: number; input: number; output: number; total: number };
type SettingsView = {
  provider: ProviderId | null;
  model: string | null;
  updatedAt: string | null;
  providers: ProviderView[];
  openrouter: OpenRouterView;
  usage?: { rows: UsageRow[]; overall: UsageTotals };
};
type OpenRouterView = {
  hasEnvKey: boolean;
  /** "env", a saved account's id, or null (an older single saved key is in use, or no key). */
  active: string | null;
  accounts: { id: string; name: string; last4: string; savedAt: string }[];
};
type Model = { id: string; label: string; free?: boolean; context?: number };

const json = (body: object): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const num = (n: number) => n.toLocaleString("en-AU");
/** 128000 -> "128K", 1048576 -> "1M" */
const short = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
const when = (iso: string | null | undefined, time = false) =>
  iso ? new Date(iso).toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", ...(time ? { hour: "numeric", minute: "2-digit" } : {}) }) : "";

/** Which AI provider and model the app uses, and the provider API keys. */
export function SettingsManager() {
  const [view, setView] = useState<SettingsView | null>(null);
  const [loadError, setLoadError] = useState("");
  const [picked, setPicked] = useState<ProviderId | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [models, setModels] = useState<Model[] | null>(null);
  const [modelsError, setModelsError] = useState("");
  const [model, setModel] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  useEffect(() => {
    api<SettingsView>("/api/settings", { cache: "no-store" })
      .then((d) => {
        setView(d);
        if (d.provider) setPicked(d.provider);
      })
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  const p = view?.providers.find((x) => x.id === picked) ?? null;
  const hasKey = !!p?.keySource;

  // Load the provider's live model list once a key is available (OpenRouter's list is public).
  useEffect(() => {
    if (!picked || !view) return;
    const prov = view.providers.find((x) => x.id === picked);
    if (!prov?.keySource && picked !== "openrouter") return;
    let live = true;
    api<{ models: Model[] }>("/api/settings", json({ op: "models", provider: picked }), `Loading ${prov?.label ?? ""} models`)
      .then((r) => {
        if (!live) return;
        setModels(r.models);
        setModelsError("");
        // Show the saved model when this is the active provider; otherwise wait for a choice.
        setModel(view.provider === picked && view.model && r.models.some((m) => m.id === view.model) ? view.model : "");
      })
      .catch((e: Error) => live && setModelsError(e.message));
    return () => {
      live = false;
    };
  }, [picked, view]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (models ?? []).filter((m) => !q || m.label.toLowerCase().includes(q));
  }, [models, search]);

  const header = (
    <div className={`sticky top-14 z-30 md:top-0 ${glassBar}`}>
      <div className="mx-auto flex h-[52px] max-w-[1440px] items-center gap-3 px-6 lg:px-8">
        <h1 className="text-[21px] font-semibold leading-[1.19]">Settings</h1>
        <span className="text-[14px] text-ink-3">AI provider and model</span>
      </div>
    </div>
  );

  if (loadError || !view) {
    return (
      <main className="flex-1">
        {header}
        <div className="mx-auto max-w-[1440px] px-6 lg:px-8 pt-8">
          {loadError ? <Notice bad>{loadError}</Notice> : <p className="text-[14px] text-ink-3">Loading settings…</p>}
        </div>
      </main>
    );
  }

  /** Runs a settings change, shows it in the progress panel, and keeps the usage figures. */
  async function run(body: object, label: string, done: string, after?: () => void) {
    setBusy(true);
    setMessage(null);
    try {
      const r = await api<SettingsView>("/api/settings", json(body), label);
      setView((v) => ({ ...r, usage: v?.usage }));
      after?.();
      setMessage({ text: done });
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  }

  const choose = (id: ProviderId) => {
    if (id === picked) return;
    setPicked(id);
    setModels(null);
    setModelsError("");
    setModel("");
    setSearch("");
    setKeyInput("");
    setReplacing(false);
    setMessage(null);
  };

  const active = view.providers.find((x) => x.id === view.provider);
  const isActive = view.provider === picked && view.model === model;
  const envOpenRouter = view.providers.find((x) => x.id === "openrouter")?.keySource;

  return (
    <main className="flex-1">
      {header}
      <div className="mx-auto w-full max-w-[1440px] space-y-4 px-6 lg:px-8 pb-24 pt-8">
        {message && <Notice bad={message.bad}>{message.text}</Notice>}

        <Section title="AI model in use">
          <div className="flex flex-wrap items-center gap-4">
            <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent">
              <CheckIcon />
            </span>
            {active && view.model ? (
              <div className="min-w-0 flex-1">
                <p className="text-[17px] font-semibold">
                  {active.label} · <span className="font-mono text-[15px]">{view.model}</span>
                </p>
                <p className="text-[14px] text-ink-3">Chosen on {when(view.updatedAt, true)}</p>
              </div>
            ) : (
              <div className="min-w-0 flex-1">
                <p className="text-[17px] font-semibold">Default: OpenRouter free models</p>
                <p className="text-[14px] text-ink-3">
                  Nothing chosen yet. The fastest free model is tried first, then others.
                  {envOpenRouter ? "" : " No OpenRouter key is set, so the AI is off until you add one."}
                </p>
              </div>
            )}
            {active && view.model && (
              <button type="button" className={btnGhost} disabled={busy} onClick={() => void run({ op: "default" }, "Going back to the default", "Now using OpenRouter free models.")}>
                Use the default
              </button>
            )}
          </div>
        </Section>

        <Section title="1. Choose a provider">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" role="radiogroup" aria-label="AI provider">
            {view.providers.map((x) => (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={picked === x.id}
                onClick={() => choose(x.id)}
                className={`flex flex-col items-start gap-3 rounded-[18px] border p-5 text-left transition-colors ${
                  picked === x.id ? "border-ink bg-ink text-white" : "border-line bg-pearl text-ink hover:bg-raised"
                }`}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-[15px] font-semibold">{x.label}</span>
                  {view.provider === x.id && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-positive/15 px-2 py-0.5 text-[12px] text-positive">
                      <CheckIcon width={12} height={12} />
                      In use
                    </span>
                  )}
                </span>
                <span className={`text-[12px] ${picked === x.id ? "text-white/80" : "text-ink-3"}`}>
                  {x.keySource === "saved" ? `Key saved, ending ${x.last4}` : x.keySource === "env" ? "Key from .env" : "No key yet"}
                </span>
              </button>
            ))}
          </div>
        </Section>

        {p && (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Section
              title={p.id === "openrouter" ? "2. OpenRouter accounts" : `2. ${p.label} API key`}
              description={
                p.id === "openrouter"
                  ? "The free daily limit counts per OpenRouter account. Add a key from another account and switch to it when one runs out. Keys are stored encrypted; only the last 4 characters are shown."
                  : "Stored encrypted. Only the last 4 characters are ever shown."
              }
            >
              {p.id === "openrouter" ? (
                <OpenRouterAccounts
                  view={view.openrouter}
                  busy={busy}
                  onUse={(account, name) => void run({ op: "useAccount", account }, `Switching to ${name}`, `Now using ${name}.`)}
                  onRemove={(account, name) =>
                    confirm(`Remove the OpenRouter account "${name}"?`) &&
                    void run({ op: "removeAccount", account }, `Removing ${name}`, `${name} removed.`)
                  }
                  onAdd={(name, key, done) =>
                    void run({ op: "addAccount", name, key }, "Checking and saving the OpenRouter key", "Account added and now in use.", done)
                  }
                />
              ) : hasKey && !replacing ? (
                <div className="space-y-3">
                  <p className="text-[14px]">
                    {p.keySource === "saved" ? (
                      <>
                        Saved key ending <span className="font-mono">{p.last4}</span>
                        {p.savedAt && <span className="text-ink-3"> · {when(p.savedAt)}</span>}
                      </>
                    ) : (
                      <>
                        Using the key from <span className="font-mono">.env</span>
                      </>
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnSecondary} disabled={busy} onClick={() => setReplacing(true)}>
                      {p.keySource === "env" ? "Save a different key" : "Replace key"}
                    </button>
                    {p.keySource === "saved" && (
                      <button
                        type="button"
                        className={`${btnGhost} text-negative`}
                        disabled={busy}
                        onClick={() =>
                          confirm(`Remove the saved ${p.label} key?`) &&
                          void run({ op: "removeKey", provider: p.id }, `Removing ${p.label} key`, "Key removed.", () => {
                            setModels(null);
                            setModel("");
                          })
                        }
                      >
                        Remove key
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block">
                    <span className="mb-2 block text-[14px] font-semibold">API key</span>
                    <input
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Paste the key here"
                      className={inputBase}
                      value={keyInput}
                      onChange={(e) => setKeyInput(e.target.value)}
                    />
                    <span className="mt-1 block text-[12px] text-ink-3">
                      {p.keyHint}. Checked with {p.label} before it is saved.
                    </span>
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={busy || keyInput.trim().length < 20}
                      onClick={() =>
                        void run({ op: "saveKey", provider: p.id, key: keyInput.trim() }, `Checking and saving ${p.label} key`, `${p.label} key saved. Now choose a model.`, () => {
                          setKeyInput("");
                          setReplacing(false);
                        })
                      }
                    >
                      Save key
                    </button>
                    {replacing && (
                      <button
                        type="button"
                        className={btnSecondary}
                        onClick={() => {
                          setReplacing(false);
                          setKeyInput("");
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              )}
            </Section>

            <Section
              title="3. Choose a model"
              description={p.id === "openrouter" ? "Free OpenRouter models only, live from OpenRouter." : "The live list from the provider for this key."}
            >
              {!hasKey && p.id !== "openrouter" ? (
                <p className="text-[14px] text-ink-3">Save the API key first. The model list loads from {p.label} once the key works.</p>
              ) : modelsError ? (
                <Notice bad>{modelsError}</Notice>
              ) : !models ? (
                <p className="text-[14px] text-ink-3">Loading models…</p>
              ) : (
                <div className="space-y-3">
                  <input
                    aria-label="Search models"
                    className={inputBase}
                    placeholder={`Search ${models.length} ${p.id === "openrouter" ? "free " : ""}models`}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <SelectBox ariaLabel="Model" value={model} onChange={setModel}>
                    <option value="">Select a model…</option>
                    {shown.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                        {m.context ? ` · ${short(m.context)} tokens` : ""}
                        {m.free ? " · free" : ""}
                      </option>
                    ))}
                  </SelectBox>
                  {shown.length === 0 && <p className="text-[12px] text-ink-3">No models match.</p>}
                  {model &&
                    (() => {
                      const m = models.find((x) => x.id === model);
                      return (
                        <p className="text-[12px] text-ink-3">
                          Token limit per request: {m?.context ? `${num(m.context)} tokens` : "not published by the provider"}
                        </p>
                      );
                    })()}
                  {p.id === "openrouter" && !hasKey && <Notice>Save an OpenRouter key before using a model.</Notice>}
                  <button
                    type="button"
                    className={btnPrimary}
                    disabled={busy || !model || isActive || !hasKey}
                    onClick={() => void run({ op: "select", provider: p.id, model }, "Saving AI model", `The app now uses ${p.label} · ${model}.`)}
                  >
                    {isActive ? "In use" : "Save and use this model"}
                  </button>
                </div>
              )}
            </Section>
          </div>
        )}

        <TokenUsage usage={view.usage} />
      </div>
    </main>
  );
}

/** OpenRouter keys: the .env key plus any saved accounts, one of them in use. */
function OpenRouterAccounts({
  view,
  busy,
  onUse,
  onRemove,
  onAdd,
}: {
  view: OpenRouterView;
  busy: boolean;
  onUse: (account: string, name: string) => void;
  onRemove: (account: string, name: string) => void;
  onAdd: (name: string, key: string, done: () => void) => void;
}) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const rows = [
    ...(view.hasEnvKey ? [{ id: "env", name: "Main key (.env)", detail: "From the server's .env file", removable: false }] : []),
    ...view.accounts.map((a) => ({ id: a.id, name: a.name, detail: `Key ending ${a.last4} · added ${when(a.savedAt)}`, removable: true })),
  ];

  return (
    <div className="space-y-4">
      {rows.length === 0 ? (
        <p className="text-[14px] text-ink-3">No OpenRouter key yet. Add one below.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line">
          {rows.map((r) => {
            const inUse = view.active === r.id;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-[160px] flex-1">
                  <div className="text-[14px] font-semibold">{r.name}</div>
                  <div className="text-[12px] text-ink-3">{r.detail}</div>
                </div>
                {inUse ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-positive/15 px-2 py-0.5 text-[12px] text-positive">
                    <CheckIcon width={12} height={12} />
                    In use
                  </span>
                ) : (
                  <button type="button" className={btnSecondary} disabled={busy} onClick={() => onUse(r.id, r.name)} aria-label={`Use ${r.name}`}>
                    Use this
                  </button>
                )}
                {r.removable && (
                  <button type="button" className={`${btnGhost} text-negative`} disabled={busy} onClick={() => onRemove(r.id, r.name)} aria-label={`Remove ${r.name}`}>
                    Remove
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="space-y-3 rounded-[14px] border border-line p-4"
        onSubmit={(e) => {
          e.preventDefault();
          onAdd(name.trim(), key.trim(), () => {
            setName("");
            setKey("");
          });
        }}
      >
        <p className="text-[14px] font-semibold">Add another account</p>
        <label className="block">
          <span className="mb-1 block text-[12px] text-ink-2">Name (to tell accounts apart)</span>
          <input className={inputBase} value={name} maxLength={40} placeholder="For example: Second account" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[12px] text-ink-2">OpenRouter API key</span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            className={inputBase}
            value={key}
            placeholder="Paste the key here"
            onChange={(e) => setKey(e.target.value)}
          />
          <span className="mt-1 block text-[12px] text-ink-3">Checked with OpenRouter before it is saved, then used straight away.</span>
        </label>
        <button type="submit" className={btnPrimary} disabled={busy || key.trim().length < 20}>
          Add and use
        </button>
      </form>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className={`p-6 ${card}`}>
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {description && <p className="mt-1 text-[14px] text-ink-3">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Notice({ bad, children }: { bad?: boolean; children: ReactNode }) {
  return (
    <p
      role={bad ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-[14px] px-4 py-3 text-[14px] ${bad ? "bg-negative/[0.06] text-negative" : "bg-accent-soft text-ink"}`}
    >
      {bad ? <AlertIcon className="mt-0.5 shrink-0" /> : <CheckIcon className="mt-0.5 shrink-0 text-accent" />}
      {children}
    </p>
  );
}

function TokenUsage({ usage }: { usage?: { rows: UsageRow[]; overall: UsageTotals } }) {
  const label = (id: ProviderId) => ({ openai: "OpenAI", anthropic: "Anthropic", gemini: "Gemini", openrouter: "OpenRouter" })[id];
  return (
    <Section title="Token usage" description="Tokens counted by each provider for the app's AI requests. Token limit is the most a model accepts in one request.">
      {!usage || usage.rows.length === 0 ? (
        <p className="text-[14px] text-ink-3">No AI requests yet. Usage appears here after the first AI request.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            {(
              [
                ["Total tokens used", usage.overall.total],
                ["Input tokens", usage.overall.input],
                ["Output tokens", usage.overall.output],
                ["AI requests", usage.overall.requests],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-[14px] bg-pearl px-4 py-3">
                <p className="text-[12px] text-ink-3">{k}</p>
                <p className="tnum mt-1 text-[24px] font-semibold tracking-tight">{num(v)}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-[12px] text-ink-3">
                  {["Provider", "Model", "Token limit", "Requests", "Input", "Output", "Total used", "Last used"].map((h) => (
                    <th key={h} className="px-2 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {usage.rows.map((r) => (
                  <tr key={`${r.provider}/${r.model}`}>
                    <td className="px-2 py-2">{label(r.provider)}</td>
                    <td className="px-2 py-2 font-mono text-[12px]">{r.model}</td>
                    <td className="tnum px-2 py-2">{r.context ? num(r.context) : <span className="text-ink-3">not published</span>}</td>
                    <td className="tnum px-2 py-2">{num(r.requests)}</td>
                    <td className="tnum px-2 py-2">{num(r.input)}</td>
                    <td className="tnum px-2 py-2">{num(r.output)}</td>
                    <td className="tnum px-2 py-2 font-semibold">{num(r.total)}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-[12px] text-ink-3">{when(r.lastUsed, true)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="px-2 py-2" colSpan={3}>
                    All models
                  </td>
                  <td className="tnum px-2 py-2">{num(usage.overall.requests)}</td>
                  <td className="tnum px-2 py-2">{num(usage.overall.input)}</td>
                  <td className="tnum px-2 py-2">{num(usage.overall.output)}</td>
                  <td className="tnum px-2 py-2">{num(usage.overall.total)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </Section>
  );
}
