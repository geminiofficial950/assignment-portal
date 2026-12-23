// Shared by the client and the server. Checks written answers with plain code, so checking costs no AI.
import type { AreaRules, StateCode } from "./state-laws";

const wordsOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Whether two answers read the same: the same words, or a longer answer with hardly a word changed. */
export function readsTheSame(a: string, b: string): boolean {
  const x = wordsOf(a);
  const y = wordsOf(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const xs = x.split(" ");
  const ys = y.split(" ");
  if (Math.min(xs.length, ys.length) < 20) return false;
  // Pairs of neighbouring words, so the same facts told in another order do not count as the same.
  const pairs = (w: string[]) => new Set(w.slice(1).map((word, i) => `${w[i]} ${word}`));
  const p = pairs(xs);
  const q = pairs(ys);
  const shared = [...p].filter((k) => q.has(k)).length;
  return shared / Math.max(p.size, q.size) >= 0.85;
}

const STATE_WORDS: Record<StateCode, { name: string; ending: string }> = {
  NSW: { name: "New South Wales", ending: "NSW" },
  VIC: { name: "Victoria", ending: "Vic" },
  QLD: { name: "Queensland", ending: "Qld" },
  WA: { name: "Western Australia", ending: "WA" },
  SA: { name: "South Australia", ending: "SA" },
  TAS: { name: "Tasmania", ending: "Tas" },
  ACT: { name: "Australian Capital Territory", ending: "ACT" },
  NT: { name: "Northern Territory", ending: "NT" },
};
const COMPARES = /\b(?:each|every|other|another|different|all|two|three|both) (?:australian )?(?:states?|territor(?:y|ies)|jurisdictions?)\b|\bcompar/i;
const GENERIC_CHECK = "working with children check";

const plainLaw = (name: string) => wordsOf(name.replace(/\s*\([A-Za-z]{2,3}\)$/, ""));
const regulatorOf = (note: string) => note.match(/^Regulator: ([^.;]+)/)?.[1].trim() ?? null;
const has = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);

/**
 * Finds laws, regulators and worker checks of another state in an answer. Returns what is wrong in
 * plain words, or nothing. A question that asks about other states is left alone.
 */
export function lawProblems(state: StateCode, rules: AreaRules[], question: string, answer: string): string[] {
  if (COMPARES.test(question)) return [];
  const own = rules.find((r) => r.area === state)?.laws ?? [];
  /** States the question itself names: their laws are expected in the answer. */
  const asked = (Object.keys(STATE_WORDS) as StateCode[]).filter(
    (code) =>
      code !== state &&
      (has(wordsOf(question), wordsOf(STATE_WORDS[code].name)) || new RegExp(`\\b(?:${STATE_WORDS[code].ending}|${code})\\b`).test(question)),
  );
  // Several states have an Act with the same name and year.
  const allowed = new Set(
    rules
      .filter((r) => r.area === "CTH" || r.area === state || asked.some((code) => code === r.area))
      .flatMap((r) => r.laws.map((l) => plainLaw(l.name))),
  );
  const ownNotes = own.map((l) => wordsOf(l.note)).join(" | ");
  const text = wordsOf(answer);
  const here = STATE_WORDS[state].name;
  // Right names go first, longest first: "Anti-Discrimination Act 1991" contains the ACT's "Discrimination Act 1991".
  const rest = [...allowed].sort((a, b) => b.length - a.length).reduce((t, name) => t.replaceAll(name, " | "), text);
  const problems = new Set<string>();
  const endings: string[] = [];
  let lawNamed = false;

  for (const code of Object.keys(STATE_WORDS) as StateCode[]) {
    if (code === state || asked.includes(code)) continue;
    const { name, ending } = STATE_WORDS[code];
    if (new RegExp(`\\d{4} \\((?:${ending}|${code})\\)`).test(answer)) endings.push(name);
    for (const law of rules.find((r) => r.area === code)?.laws ?? []) {
      const law_ = plainLaw(law.name);
      // The Commonwealth has Acts with the same name, for example the Work Health and Safety Act 2011 (Cth).
      if (/\d{4}$/.test(law_) && !allowed.has(law_) && has(rest.replaceAll(`${law_} cth`, " "), law_)) {
        // Without its "(Qld)" ending: states share names, and one mistake needs one line.
        problems.add(`it names the ${law.name.replace(/\s*\([A-Za-z]{2,3}\)$/, "")}, which is not a law of ${here}`);
        lawNamed = true;
      }
      const regulator = regulatorOf(law.note);
      if (regulator && !ownNotes.includes(wordsOf(regulator)) && has(text, wordsOf(regulator))) {
        problems.add(`it names ${regulator}, which is not the regulator of ${here}`);
      }
    }
  }

  // A law of another state that is not in the saved list, or the right name with the wrong ending.
  if (!lawNamed) for (const name of endings) problems.add(`it names a law of ${name}, not of ${here}`);

  // "Working with Children Check" is not what every state calls it.
  const check = own.find((l) => l.topic === "Worker checks" && l.note);
  if (check && !has(wordsOf(check.note), GENERIC_CHECK) && !has(wordsOf(question), GENERIC_CHECK)) {
    if (has(text.replaceAll(plainLaw(check.name), " "), GENERIC_CHECK)) {
      problems.add(`in ${here} this check is called "${check.note}", not "Working with Children Check"`);
    }
  }
  return [...problems];
}
