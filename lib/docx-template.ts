// Finds the questions of a Word assessment from the document itself: every empty answer box (a table cell
// to write in) after a "Question" heading is a question, numbered and worded as the document shows it.
// Each question remembers its box, so the filled copy puts the answer exactly there and nowhere else.
import JSZip from "jszip";
import {
  allTables,
  blockChildren,
  bodyOf,
  norm,
  parseXml,
  tableCells,
  textOf,
  UNCHECKED,
  type XmlNode,
} from "./docx-xml";
import { LIMITS, type AnswerSlot, type Question, type SlotPart } from "./types";

const QUESTION_HEADING = /^question\s*(\d+(?:\.\d+)*)?\s*[:.]?\s*$/i;
/** A new task's information page: the questions part is over until the next "Question" heading. */
const SECTION_END = /^assessment task information\b/i;

const MAX_SCENARIO = 600;
const MAX_PROMPT = 700;
const MAX_LABEL = 300;

type Cell = { text: string; blank: boolean; options: string[] | null };

/** Reads a Word file's title (its first lines) and its questions. */
export async function readWordQuestions(bytes: Uint8Array): Promise<{ title: string; questions: Question[] }> {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) return { title: "", questions: [] };
  const lines: string[] = [];
  for (const el of blockChildren(bodyOf(parseXml(xml)))) {
    if (el.name !== "w:p") continue;
    const text = textOf(xml, el).replace(/\s+/g, " ").trim();
    if (text) lines.push(text);
    if (lines.length === 2) break;
  }
  return { title: lines.join(" – ").slice(0, 120), questions: findQuestions(xml) };
}

/** Reads the questions from word/document.xml. Returns [] when the document has no "Question" headings. */
export function findQuestions(documentXml: string): Question[] {
  const root = parseXml(documentXml);
  const tables = allTables(root);
  const tableIndex = new Map(tables.map((t, i) => [t, i]));

  type Group = { prompt: string; scenario: string; slots: { slot: AnswerSlot; label: string; key: string; partsNote: string }[] };
  type Block = { number: string; groups: Group[] };
  const blocks: Block[] = [];

  let current: Block | null = null;
  let lastNumber = 0;
  let pending: string[] = [];
  let lastPrompt = "";
  let scenario = "";
  /** A case study told before its questions ("Case Study: Edna"): context for every question after it in the task. */
  let caseStudy = "";
  let header: { cols: number; labels: string[] } | null = null;

  for (const el of blockChildren(bodyOf(root))) {
    if (el.name === "w:p") {
      const text = textOf(documentXml, el).replace(/\s+/g, " ").trim();
      if (!text) continue;
      const heading = QUESTION_HEADING.exec(text);
      if (heading) {
        const n = heading[1] ?? String(lastNumber + 1);
        lastNumber = parseInt(n, 10) || lastNumber + 1;
        current = { number: n, groups: [] };
        blocks.push(current);
        pending = [];
        lastPrompt = "";
        scenario = caseStudy;
        header = null;
        continue;
      }
      if (SECTION_END.test(text)) {
        current = null;
        caseStudy = "";
        continue;
      }
      if (current) pending.push(text);
      continue;
    }

    const rows = tableCells(el).map((r) => r.map((c) => readCell(documentXml, c)));
    const hasBlank = rows.some((r) => r.some((c) => c.blank || c.options));
    if (!hasBlank) {
      // A scenario or case study box: context for the questions after it.
      const text = rows.flat().map((c) => c.text).join(" ").replace(/\s+/g, " ").replace(/^scenario\b:?\s*/i, "").trim();
      if (/^case stud(y|ies)\b/i.test(text)) {
        // "Case Study : Edna : Part 2" starts a new part: the questions after it are about that part.
        if (/\bpart\s*\d+\s*$/i.test(text) && text.length < 80) caseStudy = "";
        else caseStudy = (caseStudy ? `${caseStudy} ` : "") + text;
        if (current) scenario = caseStudy;
      } else if (current && text) scenario = (scenario ? `${scenario} ` : "") + text;
      continue;
    }
    if (!current) continue;

    const prompt = pending.length ? pending.join(" ") : lastPrompt;
    if (pending.length || current.groups.length === 0) {
      current.groups.push({ prompt, scenario, slots: [] });
      pending = [];
      lastPrompt = prompt;
    }
    const group = current.groups[current.groups.length - 1];
    const table = tableIndex.get(el)!;
    const result = readTable(rows, header);
    header = result.header;
    for (const s of result.slots) group.slots.push({ ...s, slot: { table, parts: s.parts } });
  }

  const questions: Question[] = [];
  for (const block of blocks) {
    const groups = block.groups.filter((g) => g.slots.length);
    groups.forEach((g, gi) => {
      const letter = groups.length > 1 ? String.fromCharCode(97 + gi) : "";
      for (const s of g.slots) {
        if (questions.length >= LIMITS.questions) return;
        const base = `${block.number}${letter}`;
        const number = !s.key ? base : /^[a-z]$/.test(s.key) ? (letter ? `${base}-${s.key}` : `${base}${s.key}`) : `${base}.${s.key}`;
        const text = [
          g.scenario ? `Scenario: ${clip(g.scenario, MAX_SCENARIO)}` : "",
          clip(g.prompt, MAX_PROMPT) || "Answer in the space provided.",
          s.label ? clip(s.label, MAX_LABEL) : "",
          s.partsNote,
        ]
          .filter(Boolean)
          .join("\n");
        questions.push({ id: `s${questions.length + 1}`, number, text: text.slice(0, LIMITS.questionChars), slot: s.slot });
      }
    });
  }
  return questions;
}

function readCell(xml: string, tc: XmlNode): Cell {
  const text = textOf(xml, tc);
  if (text.includes(UNCHECKED)) {
    const options = text
      .split(/\n|\u2610/)
      .map((o) => o.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    return { text: text.replace(/\s+/g, " ").trim(), blank: false, options };
  }
  return { text: text.replace(/\s+/g, " ").trim(), blank: !text.trim(), options: null };
}

type TableSlot = { parts: SlotPart[]; label: string; key: string; partsNote: string };

/**
 * Turns one table into answer slots:
 *  - every cell blank: one answer box (a list when it has several rows);
 *  - rows with a label ("a) Alzheimer's disease"): one question per row, one part per blank cell or tick-box cell,
 *    named by its column heading;
 *  - a heading row over blank rows (no labels): one question, one part per column, one point per row.
 * A table right after another with the same number of columns and no heading row uses the previous headings.
 */
function readTable(
  rows: Cell[][],
  previous: { cols: number; labels: string[] } | null,
): { slots: TableSlot[]; header: { cols: number; labels: string[] } | null } {
  const cols = Math.max(...rows.map((r) => r.length));
  const all = rows.flat();

  if (all.every((c) => c.blank)) {
    const cells = rows.flatMap((r, ri) => r.map((_, ci) => [ri, ci] as [number, number]));
    return { slots: [{ parts: [{ label: "", cells }], label: "", key: "", partsNote: pointsNote(cells.length) }], header: null };
  }

  // A heading row: the first row has text over every column that is blank further down, and no tick boxes.
  let header: { cols: number; labels: string[] } | null = null;
  let body = rows.map((r, ri) => ({ r, ri }));
  if (rows.length > 1 && rows[0].every((c) => !c.options)) {
    const below = new Set<number>();
    rows.slice(1).forEach((r) => r.forEach((c, ci) => (c.blank || c.options) && below.add(ci)));
    if (below.size && [...below].every((ci) => rows[0][ci] && !rows[0][ci].blank)) {
      header = { cols, labels: rows[0].map((c) => c.text) };
      body = body.slice(1);
    }
  }
  if (!header && previous && previous.cols === cols) header = previous;

  const colName = (ci: number, fallback: string) => {
    const name = header?.labels[ci]?.trim();
    return name && !/^(question|answer)s?$/i.test(name) ? name : fallback;
  };

  const labelled = body.filter(({ r }) => r.some((c) => !c.blank && !c.options) && r.some((c) => c.blank || c.options));
  if (labelled.length) {
    const slots: TableSlot[] = [];
    labelled.forEach(({ r, ri }, i) => {
      const label = r.filter((c) => !c.blank && !c.options).map((c) => c.text).join(" — ");
      const parts: SlotPart[] = [];
      r.forEach((c, ci) => {
        if (c.options) parts.push({ label: colName(ci, "Tick"), cells: [[ri, ci]], options: c.options });
        else if (c.blank) parts.push({ label: colName(ci, "Answer"), cells: [[ri, ci]] });
      });
      uniqueLabels(parts);
      const key = /^\(?([a-z])[).]\s/i.exec(label)?.[1].toLowerCase() ?? String(i + 1);
      const labelCol = r.findIndex((c) => !c.blank && !c.options);
      const heading = header?.labels[labelCol]?.trim();
      const shown = heading && !/^(question|scenario)s?$/i.test(heading) ? `${heading}: ${label}` : label;
      slots.push({ parts, label: shown, key, partsNote: partsNote(parts) });
    });
    return { slots, header };
  }

  // Heading row over blank rows: one part per column, one point per row.
  const parts: SlotPart[] = [];
  for (let ci = 0; ci < cols; ci++) {
    const cells = body.filter(({ r }) => r[ci]?.blank).map(({ ri }) => [ri, ci] as [number, number]);
    if (cells.length) parts.push({ label: colName(ci, `Column ${ci + 1}`), cells });
  }
  uniqueLabels(parts);
  return { slots: parts.length ? [{ parts, label: "", key: "", partsNote: partsNote(parts) }] : [], header };
}

function uniqueLabels(parts: SlotPart[]) {
  const seen = new Map<string, number>();
  for (const p of parts) {
    const k = norm(p.label);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n > 1) p.label = `${p.label} ${n}`;
  }
}

function pointsNote(n: number): string {
  return n > 1 ? `(Write ${n} points, one per line.)` : "";
}

/** How the answer must be laid out so each part lands in its own box. */
function partsNote(parts: SlotPart[]): string {
  if (parts.length === 1) {
    const p = parts[0];
    if (p.options) return `Tick: ${p.options.join(" / ")} (write the one that applies).`;
    return pointsNote(p.cells.length);
  }
  const lines = parts.map((p) => {
    if (p.options) return `${p.label}: one of ${p.options.join(" / ")}`;
    return `${p.label}: …${p.cells.length > 1 ? ` (${p.cells.length} points, one per line)` : ""}`;
  });
  return `Answer each part on its own line, starting with its name:\n${lines.join("\n")}`;
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
