"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AREA_NAMES,
  LAW_LIMITS,
  MANUAL_AREAS,
  type AreaRules,
  type Law,
  type LawUpdate,
  type RulesArea,
} from "@/lib/state-laws";
import { AlertIcon, CheckIcon, InfoIcon, PlusIcon, RetryIcon, SpinnerIcon, XIcon } from "./icons";
import { RULES_CHANGED, RULES_CHECKED } from "./rules-badge";
import { api, btnIcon, btnPrimary, btnPrimarySmall, btnSecondary, card, glassBar, inputBase, TabButton } from "./ui";
import { Modal } from "./unit-modal";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });

const updateText = (u: LawUpdate) =>
  u.kind === "amended"
    ? `Update available: new version ${u.version}`
    : u.kind === "renamed"
      ? `Update available: now called ${u.name}`
      : "No longer in force. Not used in answers until you edit it to the law that replaced it.";

/** The Rules and regulations page: the laws answers use, one state or territory at a time. */
export function RulesManager({ initialRules }: { initialRules: AreaRules[] }) {
  const [rules, setRules] = useState(initialRules);
  const [area, setArea] = useState<RulesArea>("CTH");
  const [editing, setEditing] = useState<Law | "new" | null>(null);
  const [refreshing, setRefreshing] = useState<RulesArea | null>(null);
  const [message, setMessage] = useState<{ area: RulesArea; error: boolean; lines: string[] } | null>(null);

  useEffect(() => {
    const reload = () =>
      void api<{ rules: AreaRules[] }>("/api/rules").then(
        (res) => setRules(res.rules),
        () => {}, // the page keeps what it shows; the next visit loads it again
      );
    window.addEventListener(RULES_CHECKED, reload);
    return () => window.removeEventListener(RULES_CHECKED, reload);
  }, []);

  const current = rules.find((r) => r.area === area) ?? { area, laws: [], checkedAt: null };
  const name = AREA_NAMES[area];
  const manual = MANUAL_AREAS.includes(area);
  const updates = current.laws.filter((l) => l.update).length;
  const canApply = current.laws.some((l) => l.update && l.update.kind !== "ended");
  const topics = [...new Set(current.laws.map((l) => l.topic))];

  const store = (next: AreaRules) => {
    setRules((prev) => prev.map((r) => (r.area === next.area ? next : r)));
    window.dispatchEvent(new Event(RULES_CHANGED));
  };

  async function refresh() {
    setRefreshing(area);
    setMessage(null);
    try {
      const res = await api<{ changes: string[]; rules: AreaRules }>(
        `/api/rules/${area}/refresh`,
        { method: "POST" },
        manual ? undefined : `Refreshing ${name}`,
      );
      store(res.rules);
      setMessage({
        area,
        error: false,
        lines: res.changes.length ? res.changes : [manual ? "Marked as checked today." : "Everything is up to date."],
      });
    } catch (err) {
      setMessage({ area, error: true, lines: [err instanceof Error ? err.message : "Could not refresh the rules."] });
    } finally {
      setRefreshing(null);
    }
  }

  async function remove(law: Law) {
    if (!confirm(`Delete ${law.name}? Answers will no longer use it.`)) return;
    setMessage(null);
    try {
      store((await api<{ rules: AreaRules }>(`/api/rules/${area}/laws/${law.id}`, { method: "DELETE" })).rules);
    } catch (err) {
      setMessage({ area, error: true, lines: [err instanceof Error ? err.message : "Could not delete the law."] });
    }
  }

  return (
    <main className="min-w-0 flex-1">
      <div className={`sticky top-14 z-30 md:top-0 ${glassBar}`}>
        <div className="mx-auto flex h-[52px] max-w-[1440px] items-center gap-3 px-6 lg:px-8">
          <h1 className="truncate text-[21px] font-semibold leading-[1.19]">Rules and regulations</h1>
          <button type="button" className={`${btnPrimarySmall} ml-auto shrink-0`} onClick={() => setEditing("new")}>
            <PlusIcon />
            Add law
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1440px] px-6 pb-24 pt-8 lg:px-8">
        <p className="max-w-[44rem] text-[17px] leading-[1.47] text-ink-2">
          Laws in Australia are made by each state and territory, so every city follows its state. Choose a state in the
          brief and answers use the laws saved here.
        </p>

        <div role="tablist" aria-label="State or territory" className="mt-6 flex flex-wrap gap-1">
          {rules.map((r) => {
            const count = r.laws.filter((l) => l.update).length;
            return (
              <TabButton key={r.area} selected={r.area === area} onClick={() => setArea(r.area)}>
                {AREA_NAMES[r.area]}
                {count > 0 && (
                  <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[12px] font-semibold text-white">
                    {count}
                    <span className="sr-only">{count === 1 ? " update" : " updates"}</span>
                  </span>
                )}
              </TabButton>
            );
          })}
        </div>

        <section aria-label={name} className={`mt-6 overflow-hidden ${card}`}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-6 py-4">
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] font-semibold leading-[1.24]">
                {area === "CTH" ? "Commonwealth laws, used in every state" : name}
              </h2>
              <p className="mt-0.5 text-[14px] text-ink-3">
                {current.laws.length} {current.laws.length === 1 ? "law" : "laws"} ·{" "}
                {current.checkedAt ? `Last checked ${day(current.checkedAt)}` : "Not checked yet"}
                {updates > 0 && (
                  <span className="font-semibold text-accent">
                    {" "}
                    · {updates} {updates === 1 ? "update" : "updates"} found
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              className={canApply ? btnPrimarySmall : btnSecondary}
              disabled={refreshing !== null}
              onClick={() => void refresh()}
            >
              {refreshing === area ? <SpinnerIcon /> : manual ? <CheckIcon width={14} height={14} /> : <RetryIcon width={14} height={14} />}
              {refreshing === area ? "Refreshing" : manual ? "Mark as checked" : canApply ? "Refresh to update" : "Refresh"}
            </button>
          </div>

          {(manual || refreshing === area) && (
            <p className="flex items-start gap-2 border-b border-line px-6 py-3 text-[14px] text-ink-2">
              <InfoIcon className="mt-0.5 shrink-0" />
              {manual
                ? `The ${name} website does not allow automatic checks. Open each law’s official page, edit it here if it changed, then mark the list as checked.`
                : "Reading the official websites. This can take a few minutes."}
            </p>
          )}
          {message?.area === area && (
            <div
              role={message.error ? "alert" : "status"}
              className={`flex items-start gap-2 border-b border-line px-6 py-3 text-[14px] ${message.error ? "text-negative" : "text-ink-2"}`}
            >
              {message.error ? <AlertIcon className="mt-0.5 shrink-0" /> : <CheckIcon className="mt-0.5 shrink-0" />}
              <ul>
                {message.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {current.laws.length === 0 && (
            <p className="px-6 py-8 text-[14px] text-ink-3">No laws saved. Add one so answers can name it.</p>
          )}
          <div className="divide-y divide-line">
            {topics.map((topic) => (
              <div key={topic} className="grid gap-x-6 gap-y-2 px-6 py-4 lg:grid-cols-[220px_minmax(0,1fr)]">
                <h3 className="text-[14px] font-semibold text-ink-2">{topic}</h3>
                <ul className="space-y-4">
                  {current.laws
                    .filter((l) => l.topic === topic)
                    .map((l) => (
                      <li key={l.id} className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-[17px] leading-[1.24]">{l.name}</p>
                          {l.note && <p className="mt-1 text-[14px] text-ink-2">{l.note}</p>}
                          <p className="mt-1 text-[14px] text-ink-3">
                            {l.version && `Version: ${l.version}`}
                            {l.version && l.url && " · "}
                            {l.url && (
                              <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                                Official page<span className="sr-only"> of {l.name} (opens in a new tab)</span>
                              </a>
                            )}
                          </p>
                          {l.update && (
                            <p className={`mt-1 flex items-start gap-1.5 text-[14px] ${l.update.kind === "ended" ? "text-negative" : "font-semibold text-accent"}`}>
                              <AlertIcon width={14} height={14} className="mt-0.5 shrink-0" />
                              {updateText(l.update)}
                            </p>
                          )}
                          {l.problem && <p className="mt-1 text-[14px] text-ink-3">Not checked: {l.problem}.</p>}
                        </div>
                        <button type="button" className={btnSecondary} aria-label={`Edit ${l.name}`} onClick={() => setEditing(l)}>
                          Edit
                        </button>
                        <button type="button" className={btnIcon} aria-label={`Delete ${l.name}`} title="Delete law" onClick={() => void remove(l)}>
                          <XIcon />
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>

      {editing && (
        <Modal size="sm" eyebrow={name} title={editing === "new" ? "Add law" : "Edit law"} onClose={() => setEditing(null)}>
          <LawForm
            area={area}
            law={editing === "new" ? undefined : editing}
            topics={topics}
            onSaved={(next) => {
              store(next);
              setEditing(null);
            }}
          />
        </Modal>
      )}
    </main>
  );
}

function LawForm({ area, law, topics, onSaved }: { area: RulesArea; law?: Law; topics: string[]; onSaved: (rules: AreaRules) => void }) {
  const [topic, setTopic] = useState(law?.topic ?? "");
  const [name, setName] = useState(law?.name ?? "");
  const [note, setNote] = useState(law?.note ?? "");
  const [url, setUrl] = useState(law?.url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ rules: AreaRules }>(law ? `/api/rules/${area}/laws/${law.id}` : `/api/rules/${area}/laws`, {
        method: law ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, name, note, url }),
      });
      onSaved(res.rules);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the law.");
      setBusy(false);
    }
  }

  const label = "mb-2 block text-[14px] font-semibold";
  const optional = <span className="font-normal text-ink-3">(optional)</span>;
  return (
    <form onSubmit={submit} className="space-y-5">
      <label className="block">
        <span className={label}>Topic</span>
        <input
          className={inputBase}
          list="law-topics"
          placeholder="Work health and safety"
          value={topic}
          maxLength={LAW_LIMITS.topic}
          onChange={(e) => setTopic(e.target.value)}
          data-autofocus
        />
        <datalist id="law-topics">
          {topics.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </label>
      <label className="block">
        <span className={label}>Full name of the law</span>
        <input
          className={inputBase}
          placeholder="Disability Act 2006 (Vic)"
          value={name}
          maxLength={LAW_LIMITS.name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="block">
        <span className={label}>Regulator or note {optional}</span>
        <input className={inputBase} placeholder="Regulator: WorkSafe Victoria" value={note} maxLength={LAW_LIMITS.note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className="block">
        <span className={label}>Official page {optional}</span>
        <input type="url" className={inputBase} placeholder="https://www.legislation…" value={url} maxLength={LAW_LIMITS.url} onChange={(e) => setUrl(e.target.value)} />
        <span className="mt-2 block text-[14px] text-ink-3">A page on an official legislation website. It is used to check for updates.</span>
      </label>
      {error && (
        <p role="alert" className="flex items-start gap-2 text-[14px] text-negative">
          <AlertIcon className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
      <div className="flex justify-end pt-2">
        <button type="submit" className={btnPrimary} disabled={busy || !topic.trim() || !name.trim()}>
          {busy && <SpinnerIcon />}
          {law ? "Save law" : "Add law"}
        </button>
      </div>
    </form>
  );
}
