// Picks the parts of a unit's guides that go with one question, without an AI call.
// Pure functions, so they can be checked on their own (no database, no Next.js).

export type Passage = { source: string; text: string };

const PASSAGE_CHARS = 800;

/** Splits a guide's text into passages of about 800 characters, on paragraph breaks where possible. */
export function splitPassages(source: string, text: string): Passage[] {
  const pieces: string[] = [];
  for (const para of text.split(/\n\s*\n/)) {
    const p = para.trim();
    if (!p) continue;
    // A very long paragraph is cut on line or sentence ends, so no passage is huge.
    if (p.length <= PASSAGE_CHARS * 2) pieces.push(p);
    else pieces.push(...cutLong(p));
  }
  const out: Passage[] = [];
  let current = "";
  for (const piece of pieces) {
    // A line that names a question starts a new passage, so a question and its answer stay together.
    const startsQuestion = QUESTION_START.test(piece);
    if (current && (current.length + piece.length > PASSAGE_CHARS || startsQuestion)) {
      out.push({ source, text: current });
      current = "";
    }
    current = current ? `${current}\n\n${piece}` : piece;
  }
  if (current) out.push({ source, text: current });
  return out;
}

const QUESTION_START = /^\s*(question|q|task|activity)\s*\.?\s*\d/i;

function cutLong(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > PASSAGE_CHARS * 2) {
    const window = rest.slice(0, PASSAGE_CHARS * 2);
    const at = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(". "));
    const cut = at > PASSAGE_CHARS / 2 ? at + 1 : PASSAGE_CHARS;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

const STOP_WORDS = new Set(
  "about above after again also answer answers because been before being below between both could describe does doing during each explain from have having here identify into list more most must other outline over provide question should some such than that their them then there these they this those through under until very what when where which while will with within would your words least example examples give".split(
    " ",
  ),
);

function keyWords(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z][a-z'-]{3,}/g) ?? [];
  return [...new Set(words.filter((w) => !STOP_WORDS.has(w)))];
}

/** The plain number of a question ("Question 3", "Q3", "3." → "3"; "2a" stays "2a"). */
function questionNumber(number: string): string {
  return number.replace(/^\s*(question|q)\s*\.?\s*/i, "").replace(/[.)\s]+$/, "").trim();
}

function score(passage: string, number: string, words: string[]): number {
  let s = 0;
  if (number && /^[\w.]{1,8}$/.test(number)) {
    const n = number.replace(/\./g, "\\.");
    if (new RegExp(`\\b(question|q|task)\\s*\\.?\\s*0*${n}\\b`, "i").test(passage)) s += 6;
    else if (new RegExp(`^\\s*0*${n}[.)]\\s`, "m").test(passage)) s += 3;
  }
  if (words.length > 0) {
    const lower = passage.toLowerCase();
    const hits = words.filter((w) => lower.includes(w)).length;
    s += (10 * hits) / words.length;
  }
  return s;
}

/**
 * The passages that best match one question, best first, up to `maxChars` in all.
 * The passage right after the best match comes with it: guides usually put the expected answer just
 * below the question. Returns nothing when no passage matches well enough.
 */
export function pickPassages(passages: Passage[], question: { number: string; text: string }, maxChars: number): Passage[] {
  if (passages.length === 0 || maxChars <= 0) return [];
  const words = keyWords(question.text);
  const number = questionNumber(question.number);
  const ranked = passages
    .map((p, i) => ({ i, s: score(p.text, number, words) }))
    .filter((r) => r.s >= 4)
    .sort((a, b) => b.s - a.s);
  if (ranked.length === 0) return [];

  const order: number[] = [];
  const add = (i: number) => {
    if (i >= 0 && i < passages.length && !order.includes(i)) order.push(i);
  };
  const best = ranked[0].i;
  add(best);
  if (passages[best + 1]?.source === passages[best].source) add(best + 1);
  for (const r of ranked.slice(1)) add(r.i);

  const out: Passage[] = [];
  let used = 0;
  for (const i of order) {
    const p = passages[i];
    const room = maxChars - used;
    if (room < 200) break;
    const text = p.text.length > room ? `${p.text.slice(0, room).trimEnd()}…` : p.text;
    out.push({ source: p.source, text });
    used += text.length;
  }
  return out;
}

const tokens = (text: string) => text.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) ?? [];
const norm = (t: string) => t.toLowerCase().replace(/’/g, "'");

/**
 * Runs of `minWords` or more words in a row that an answer copies from the guide, longest first.
 * Runs also found in `ignore` (the question and the assessment) don't count, and neither do runs
 * that are mostly names (laws, standards, techniques): capitalised words and numbers.
 */
export function copiedRuns(answer: string, guide: string, ignore: string, minWords = 6): string[] {
  const key = (words: string[]) => words.map(norm).join(" ");
  const grams = (text: string) => {
    const words = tokens(text);
    const set = new Set<string>();
    for (let i = 0; i + minWords <= words.length; i++) set.add(key(words.slice(i, i + minWords)));
    return set;
  };
  const guideGrams = grams(guide);
  const ignoreGrams = grams(ignore);
  const words = tokens(answer);
  const copied = (i: number) => {
    const k = key(words.slice(i, i + minWords));
    return guideGrams.has(k) && !ignoreGrams.has(k);
  };

  const runs: string[] = [];
  let i = 0;
  while (i + minWords <= words.length) {
    if (!copied(i)) {
      i++;
      continue;
    }
    let end = i + minWords;
    while (end + 1 <= words.length && copied(end + 1 - minWords)) end++;
    const run = words.slice(i, end);
    const plain = run.filter((w) => !/^[A-Z0-9]/.test(w)).length;
    if (plain >= 4) runs.push(run.join(" "));
    i = end;
  }
  return runs.sort((a, b) => b.length - a.length);
}
