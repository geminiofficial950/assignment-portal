// Server-only. The laws of each state and territory, stored in MongoDB (one document per area).
// Writing answers only reads this list: no AI and no website is asked.
import { randomUUID } from "node:crypto";
import type { Collection } from "mongodb";
import { lawProblems } from "./copy-check";
import { getDb } from "./db";
import { checkDelay, checkLaw, type Found } from "./rules-check";
import { RULES_SEED } from "./rules-seed";
import { StoreError } from "./store";
import {
  AREA_NAMES,
  CHECK_EVERY_DAYS,
  isOfficialUrl,
  LAW_LIMITS,
  MANUAL_AREAS,
  RULES_AREAS,
  type AreaRules,
  type Law,
  type LawUpdate,
  type RulesArea,
  type StateCode,
} from "./state-laws";

type RulesDoc = {
  _id: RulesArea;
  laws: Law[];
  checkedAt: Date | null;
  /** Set while a check is running, so two open tabs do not read the websites twice. */
  checkingUntil: Date | null;
};

/** A check stops asking websites after this long; route handlers may run for 300 seconds. */
const CHECK_BUDGET_MS = 240_000;
const CLAIM_MS = 6 * 60_000;

async function rules(): Promise<Collection<RulesDoc>> {
  return (await getDb()).collection<RulesDoc>("state_rules");
}

const toArea = (doc: RulesDoc): AreaRules => ({ area: doc._id, laws: doc.laws, checkedAt: doc.checkedAt?.toISOString() ?? null });

const seedLaws = (area: RulesArea): Law[] =>
  RULES_SEED[area].map(([topic, name, note, url]) => ({ id: randomUUID(), topic, name, note, url, version: null, update: null, problem: null }));

async function loadDocs(areas: readonly RulesArea[]): Promise<RulesDoc[]> {
  const col = await rules();
  const read = () => col.find({ _id: { $in: [...areas] } }).toArray();
  let docs = await read();
  const missing = areas.filter((a) => !docs.some((d) => d._id === a));
  if (missing.length > 0) {
    // First use: copy the starting list in. $setOnInsert never touches an area that exists already.
    await col.bulkWrite(
      missing.map((a) => ({
        updateOne: {
          filter: { _id: a },
          update: { $setOnInsert: { laws: seedLaws(a), checkedAt: null, checkingUntil: null } },
          upsert: true,
        },
      })),
      { ordered: false },
    );
    docs = await read();
  }
  return areas.map((a) => docs.find((d) => d._id === a)).filter((d): d is RulesDoc => Boolean(d));
}

export async function listRules(): Promise<AreaRules[]> {
  return (await loadDocs(RULES_AREAS)).map(toArea);
}

export async function getAreaRules(area: RulesArea): Promise<AreaRules> {
  return toArea((await loadDocs([area]))[0]);
}

/** For the menu: how many laws have an update, and which areas are due for their weekly check. */
export async function rulesStatus(): Promise<{ updates: number; due: RulesArea[] }> {
  const docs = await loadDocs(RULES_AREAS);
  const now = Date.now();
  return {
    updates: docs.reduce((sum, d) => sum + d.laws.filter((l) => l.update).length, 0),
    due: docs
      .filter(
        (d) =>
          !MANUAL_AREAS.includes(d._id) &&
          (!d.checkedAt || now - d.checkedAt.getTime() > CHECK_EVERY_DAYS * 86_400_000) &&
          (!d.checkingUntil || d.checkingUntil.getTime() < now),
      )
      .map((d) => d._id),
  };
}

const plain = (name: string) =>
  name
    .replace(/\s*\([A-Za-z]{2,3}\)$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The official title with this list's "(Qld)" ending, or null when the law still has the same title. */
function newName(law: Law, found: string | null): string | null {
  const title = found?.match(/^(.{3,140}?(?:Act|Regulations?|Rules|Code) \d{4})\b/)?.[1];
  if (!title || plain(title) === plain(law.name)) return null;
  const ending = law.name.match(/\s\([A-Za-z]{2,3}\)$/)?.[0] ?? "";
  return `${title}${ending}`;
}

function updateFrom(law: Law, found: Found): LawUpdate | null {
  if (found.status === "ended") return { kind: "ended" };
  if (found.status === "problem") return law.update; // keep what an earlier check found
  const name = newName(law, found.name);
  if (name) return { kind: "renamed", version: found.version, name };
  return law.version !== null && law.version !== found.version ? { kind: "amended", version: found.version } : null;
}

/** Stores the changes that are waiting: new versions and new names. An ended law needs a person. */
async function applyUpdates(area: RulesArea): Promise<string[]> {
  const col = await rules();
  const [doc] = await loadDocs([area]);
  const changes: string[] = [];
  for (const law of doc.laws) {
    const u = law.update;
    if (!u || u.kind === "ended") continue;
    const set = { "laws.$.version": u.version, "laws.$.update": null, ...(u.kind === "renamed" ? { "laws.$.name": u.name } : {}) };
    const res = await col.updateOne({ _id: area, laws: { $elemMatch: { id: law.id, name: law.name, url: law.url } } }, { $set: set });
    if (res.matchedCount === 0) continue; // edited meanwhile
    changes.push(u.kind === "renamed" ? `${law.name} is now ${u.name}` : `${law.name}: new version ${u.version}`);
  }
  return changes;
}

/** Reads the official page of every law in one area and records what is new. */
async function readWebsites(area: RulesArea): Promise<void> {
  const col = await rules();
  await loadDocs([area]);
  const now = new Date();
  const doc = await col.findOneAndUpdate(
    { _id: area, $or: [{ checkingUntil: null }, { checkingUntil: { $lt: now } }] },
    { $set: { checkingUntil: new Date(now.getTime() + CLAIM_MS) } },
  );
  if (!doc) throw new StoreError(`${AREA_NAMES[area]} is being checked right now. Try again in a few minutes.`, 409);

  try {
    const results = new Map<string, Found>();
    for (const url of new Set(doc.laws.map((l) => l.url).filter(Boolean))) {
      const wait = results.size > 0 ? checkDelay(url) : 0;
      if (Date.now() + wait - now.getTime() > CHECK_BUDGET_MS) {
        results.set(url, { status: "problem", message: "There was no time left to check this law" });
        continue;
      }
      await new Promise((done) => setTimeout(done, wait));
      results.set(url, await checkLaw(url));
    }
    // Every law gone at once means the website changed its addresses, not that the laws ended.
    const found = [...results.values()];
    const moved = found.length > 2 && found.every((f) => f.status === "ended");

    for (const law of doc.laws) {
      let result = results.get(law.url);
      if (!result) continue;
      if (moved) result = { status: "problem", message: "The official website has moved its pages" };
      const update = updateFrom(law, result);
      const set: Record<string, unknown> = {
        "laws.$.update": update,
        "laws.$.problem": result.status === "problem" ? result.message : null,
      };
      // First check of a law: this is the version it starts from.
      if (law.version === null && result.status === "ok") set["laws.$.version"] = result.version;
      // Matching name and link too: a law edited during the check keeps the edit.
      await col.updateOne({ _id: area, laws: { $elemMatch: { id: law.id, name: law.name, url: law.url } } }, { $set: set });
    }
    await col.updateOne({ _id: area }, { $set: { checkedAt: new Date(), checkingUntil: null } });
  } catch (err) {
    await col.updateOne({ _id: area }, { $set: { checkingUntil: null } }).catch(() => {});
    throw err;
  }
}

/** The weekly check: only records that something is new, so the menu and the page can show it. */
export async function checkArea(area: RulesArea): Promise<void> {
  if (MANUAL_AREAS.includes(area)) return;
  if (!(await rulesStatus()).due.includes(area)) return; // another tab has done it
  await readWebsites(area);
}

/** The Refresh button: stores the updates already found, or reads the websites when there are none. */
export async function refreshArea(area: RulesArea): Promise<string[]> {
  if (MANUAL_AREAS.includes(area)) {
    await loadDocs([area]);
    await (await rules()).updateOne({ _id: area }, { $set: { checkedAt: new Date() } });
    return [];
  }
  const waiting = await applyUpdates(area);
  if (waiting.length > 0) return waiting;
  await readWebsites(area);
  return applyUpdates(area);
}

export type LawInput = Pick<Law, "topic" | "name" | "note" | "url">;

/** Checks and tidies what the browser sent. Throws a 400 StoreError with a plain message. */
export function parseLaw(body: Record<string, unknown>): LawInput {
  const text = (value: unknown, label: string, max: number, required: boolean) => {
    const v = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
    if (required && !v) throw new StoreError(`${label} is required.`, 400);
    if (v.length > max) throw new StoreError(`${label} is longer than ${max} characters.`, 400);
    return v;
  };
  const url = text(body.url, "The official link", LAW_LIMITS.url, false);
  if (url && !isOfficialUrl(url)) {
    throw new StoreError("Use a link from an official legislation website, for example https://www.legislation.vic.gov.au/…", 400);
  }
  return {
    topic: text(body.topic, "Topic", LAW_LIMITS.topic, true),
    name: text(body.name, "Name", LAW_LIMITS.name, true),
    note: text(body.note, "Regulator or note", LAW_LIMITS.note, false),
    url,
  };
}

export async function addLaw(area: RulesArea, input: LawInput): Promise<void> {
  await loadDocs([area]);
  const law: Law = { id: randomUUID(), ...input, version: null, update: null, problem: null };
  const res = await (await rules()).updateOne(
    { _id: area, [`laws.${LAW_LIMITS.perArea - 1}`]: { $exists: false } },
    { $push: { laws: law } },
  );
  if (res.matchedCount === 0) throw new StoreError(`At most ${LAW_LIMITS.perArea} laws per state.`, 400);
}

export async function updateLaw(area: RulesArea, id: string, input: LawInput): Promise<void> {
  const col = await rules();
  const law = (await loadDocs([area]))[0].laws.find((l) => l.id === id);
  if (!law) throw new StoreError("This law is no longer in the list.", 404);
  // A new link is a different page, so its version starts again.
  const version = law.url === input.url ? law.version : null;
  const res = await col.updateOne(
    { _id: area, "laws.id": id },
    { $set: { "laws.$": { id, ...input, version, update: null, problem: null } } },
  );
  if (res.matchedCount === 0) throw new StoreError("This law is no longer in the list.", 404);
}

export async function deleteLaw(area: RulesArea, id: string): Promise<void> {
  const res = await (await rules()).updateOne({ _id: area, "laws.id": id }, { $pull: { laws: { id } } });
  if (res.matchedCount === 0) throw new StoreError("This law is no longer in the list.", 404);
}

/** One line per topic. A law that is no longer in force is left out until someone replaces it. */
function byTopic(laws: Law[]): string {
  const topics = new Map<string, string[]>();
  for (const l of laws) {
    if (l.update?.kind === "ended") continue;
    topics.set(l.topic, [...(topics.get(l.topic) ?? []), l.note ? `${l.name} (${l.note})` : l.name]);
  }
  return [...topics].map(([topic, names]) => `- ${topic}: ${names.join("; ")}`).join("\n");
}

/** Checks answers against the saved laws. Returns what is wrong with an answer, or nothing. No AI. */
export async function lawChecker(state: StateCode | null): Promise<(question: string, answer: string) => string[]> {
  if (!state) return () => [];
  const all = await listRules();
  return (question, answer) => lawProblems(state, all, question, answer);
}

/** Prompt text: which state the college works under and the laws saved for it. */
export async function stateInstructions(state: StateCode): Promise<string> {
  const name = AREA_NAMES[state];
  const [commonwealth, own] = await loadDocs(["CTH", state]);
  return `State or territory: ${name} (${state}). The training and the workplace in these answers are in ${name}.
When a question touches on a law, regulation, regulator, worker check, tribunal or complaints body, use the ones for ${name} from this list, named exactly as written:
${byTopic(own.laws)}
Commonwealth laws that apply in every state and territory:
${byTopic(commonwealth.laws)}
State law rules (they come before anything the assessment or a guide passage suggests):
- Never name another state's or territory's law, regulator or scheme as the one that applies, unless the question itself asks about that state or asks for a comparison.
- Commonwealth laws still apply alongside state law: name them too where relevant (for example the Privacy Act 1988 (Cth) for private providers).
- If the topic is not in the list and you are not certain of the ${name} law, say "the relevant ${name} legislation" instead of guessing a name.
- Call the regulator, worker check or tribunal by the name in the brackets.
- Only bring in laws where the question calls for them.`;
}
