// Fills the uploaded Word assessment itself: each answer goes into its own answer box, tick boxes are ticked
// and the blanks of the document's forms (case notes, incident report, supervisor approval) are filled in.
// Nothing else changes: the copy keeps the document's pages, headings, tables, fonts and wording.
import JSZip from "jszip";
import {
  ancestor,
  CHECKED,
  child,
  childrenNamed,
  decodeXml,
  encodeXml,
  findAll,
  findAllDeep,
  inner,
  isBlankText,
  norm,
  outer,
  parseXml,
  tableCells,
  textOf,
  UNCHECKED,
  allTables,
  type XmlNode,
} from "./docx-xml";
import { parseInline, splitSignatures, type Signatures } from "./markdown";
import type { Question, SlotPart, StudentField } from "./types";

export type FillInput = {
  questions: Question[];
  /** Answer text by question id, as written in the copy. */
  answers: Map<string, string>;
  fields: StudentField[];
  /** Details as written in the copy ("Label" → value). */
  details: { label: string; value: string }[];
  signatures?: Signatures;
};

export type FillResult = {
  bytes: Uint8Array;
  /** Answers and details that had no place in the document, by number or label. */
  missed: string[];
};

type Edit = { start: number; end: number; text: string };

class Edits {
  private list: Edit[] = [];
  /** Adds a replacement; refuses one that overlaps a replacement already made. */
  add(start: number, end: number, text: string): boolean {
    if (this.list.some((e) => start < e.end && e.start < end)) return false;
    this.list.push({ start, end, text });
    return true;
  }
  apply(xml: string): string {
    let out = xml;
    for (const e of [...this.list].sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
    return out;
  }
}

const IMAGE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";

/** Makes a filled copy of a Word assessment. */
export async function fillDocx(template: ArrayBuffer | Uint8Array, input: FillInput): Promise<FillResult> {
  const zip = await JSZip.loadAsync(template);
  const docFile = zip.file("word/document.xml");
  if (!docFile) throw new Error("This Word file has no document body.");
  const xml = await docFile.async("string");
  const root = parseXml(xml);
  const tables = allTables(root);
  const edits = new Edits();
  const images = new Images(zip, input.signatures ?? {});
  const missed: string[] = [];
  const ctx: Ctx = { xml, edits, images, used: new Set() };

  // Answers, each in its own box.
  for (const q of input.questions) {
    const answer = input.answers.get(q.id)?.trim();
    if (!answer || !q.slot) continue;
    const table = tables[q.slot.table];
    if (!table) {
      missed.push(q.number);
      continue;
    }
    const grid = tableCells(table);
    const parts = splitParts(answer, q.slot.parts);
    let placed = false;
    q.slot.parts.forEach((part, i) => {
      const content = parts[i];
      if (!content.length) return;
      if (part.options) {
        const cell = cellAt(grid, part.cells[0]);
        if (cell && tickOptions(ctx, cell, chosenOptions(content.join(" "), part.options))) placed = true;
        return;
      }
      const cells = part.cells.map((c) => cellAt(grid, c)).filter((c): c is XmlNode => Boolean(c));
      if (!cells.length) return;
      const items = cells.length > 1 ? spread(content, cells.length) : [content];
      cells.forEach((cell, ci) => {
        if (items[ci]?.length && writeCell(ctx, cell, items[ci])) placed = true;
      });
    });
    if (!placed) missed.push(q.number);
  }

  // Details: the blanks of the document's forms and declarations.
  const sites = labelSites(xml, root);
  const byLabel = new Map(input.fields.map((f) => [norm(f.label), f]));
  for (const d of input.details) {
    const field = byLabel.get(norm(d.label));
    if (!field || !d.value.trim()) continue;
    if (!fillDetail(ctx, sites, field, d.value)) missed.push(field.label);
  }

  zip.file("word/document.xml", edits.apply(xml));
  await images.save();
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return { bytes, missed };
}

type Ctx = { xml: string; edits: Edits; images: Images; used: Set<XmlNode> };

function cellAt(grid: XmlNode[][], [r, c]: [number, number]): XmlNode | undefined {
  return grid[r]?.[c];
}

// ---- Answers ----

/** Lines of an answer, without empty lines. */
function answerLines(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * Splits an answer into its parts. A part starts at a line that begins with its name ("Life domain: Physical").
 * An answer that names no part goes to the first part, and tick-box parts look for their options in all of it.
 */
function splitParts(answer: string, parts: SlotPart[]): string[][] {
  const lines = answerLines(answer);
  if (parts.length === 1) return [lines];
  const out: string[][] = parts.map(() => []);
  const starts = parts.map((p) => norm(p.label).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  let current = -1;
  for (const line of lines) {
    const plain = norm(line.replace(/\*\*/g, "")).replace(/^[-•*]\s*/, "");
    const hit = starts.findIndex((s) => s && new RegExp(`^${s}\\s*[:\\-]`).test(plain));
    if (hit >= 0) {
      current = hit;
      const rest = line.replace(/\*\*/g, "").replace(/^[-•*]\s*/, "").slice(parts[hit].label.length).replace(/^\s*[:\-–]\s*/, "").trim();
      if (rest) out[hit].push(rest);
    } else if (current >= 0) out[current].push(line);
    else out[Math.max(0, parts.findIndex((p) => !p.options))].push(line);
  }
  // Nothing named a tick-box part: look for its options anywhere in the answer.
  parts.forEach((p, i) => {
    if (p.options && !out[i].length) out[i] = [lines.join(" ")];
  });
  return out;
}

/** One point per cell; if there are more points than cells, the last cell takes the rest. */
function spread(lines: string[], cells: number): string[][] {
  const out: string[][] = Array.from({ length: cells }, () => []);
  lines.forEach((line, i) => out[Math.min(i, cells - 1)].push(line));
  // A point on its own in its box needs no bullet.
  return out.map((o) => (o.length === 1 ? [stripBullet(o[0])] : o));
}

function stripBullet(line: string): string {
  return line.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, "");
}

function chosenOptions(text: string, options: string[]): string[] {
  const t = norm(text);
  const ticked = /[\u2611\u2612\u2713\u2714]\s*([^\u2610\u2611\u2612\u2713\u2714]+)/g;
  const marked = [...text.matchAll(ticked)].map((m) => norm(m[1]));
  return options.filter((o) => {
    const n = norm(o);
    if (!n) return false;
    if (marked.length) return marked.some((m) => m.startsWith(n));
    return new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z])`).test(t);
  });
}

/** Ticks the tick boxes in a cell or paragraph whose option is chosen. Returns whether any was ticked. */
function tickOptions(ctx: Ctx, scope: XmlNode, chosen: string[]): boolean {
  if (!chosen.length) return false;
  const want = new Set(chosen.map(norm));
  let any = false;
  for (const p of findAllDeep(scope, "w:p")) {
    const text = textOf(ctx.xml, p);
    if (!text.includes(UNCHECKED)) continue;
    if (want.has(norm(text.replace(new RegExp(UNCHECKED, "g"), "")))) any = tickParagraph(ctx, p) || any;
  }
  return any;
}

/** Ticks the first tick box in a paragraph: a Word check box control, or a plain ☐ character. */
function tickParagraph(ctx: Ctx, p: XmlNode): boolean {
  const t = findAllDeep(p, "w:t").find((n) => decodeXml(inner(ctx.xml, n)).includes(UNCHECKED));
  if (!t) return false;
  const text = decodeXml(inner(ctx.xml, t)).replace(UNCHECKED, CHECKED);
  if (!ctx.edits.add(t.innerStart, t.innerEnd, encodeXml(text))) return false;
  const sdt = ancestor(t, "w:sdt");
  const pr = sdt && child(sdt, "w:sdtPr");
  const box = pr && findAllDeep(pr, "w14:checked")[0];
  if (box) ctx.edits.add(box.start, box.end, '<w14:checked w14:val="1"/>');
  return true;
}

/** Replaces what is in a cell with these lines, keeping the cell's own paragraph and font settings. */
function writeCell(ctx: Ctx, tc: XmlNode, lines: string[]): boolean {
  const { xml } = ctx;
  const tcPr = child(tc, "w:tcPr");
  const firstP = findAll(tc, "w:p")[0];
  const pPr = firstP && child(firstP, "w:pPr");
  const pPrXml = pPr ? outer(xml, pPr) : "";
  const listed = /<w:numPr\b/.test(pPrXml);
  const rPr = runProps(xml, tc, pPr);
  const paragraphs = lines.map((line) => {
    const plain = listed ? stripBullet(line) : line.replace(/^\s*[-*]\s+/, "• ");
    return `<w:p>${pPrXml}${runsXml(ctx, plain, rPr)}</w:p>`;
  });
  const start = tcPr ? tcPr.end : tc.innerStart;
  return ctx.edits.add(start, tc.innerEnd, paragraphs.join("") || "<w:p/>");
}

/** The run settings (font, size) to write with: the first written run in the scope, else the paragraph mark's. */
function runProps(xml: string, scope: XmlNode, pPr?: XmlNode): string {
  for (const r of findAllDeep(scope, "w:r")) {
    const rp = child(r, "w:rPr");
    if (rp && findAll(r, "w:t").length) return outer(xml, rp);
  }
  const mark = pPr && child(pPr, "w:rPr");
  return mark ? outer(xml, mark) : "";
}

function withBold(rPr: string): string {
  if (!rPr) return "<w:rPr><w:b/></w:rPr>";
  if (/<w:b\/>|<w:b\s/.test(rPr)) return rPr;
  const after = /<w:rFonts\b[^>]*\/>|<w:rStyle\b[^>]*\/>/.exec(rPr);
  const at = after ? after.index + after[0].length : rPr.indexOf(">") + 1;
  return rPr.slice(0, at) + "<w:b/>" + rPr.slice(at);
}

/** Runs for one line: **bold** parts in bold, signature placeholders as images. */
function runsXml(ctx: Ctx, line: string, rPr: string): string {
  return parseInline(line)
    .flatMap((part) =>
      splitSignatures(part.text).map((piece, i) => {
        if (i % 2 === 1) return ctx.images.run(piece);
        if (!piece) return "";
        return `<w:r>${part.bold ? withBold(rPr) : rPr}<w:t xml:space="preserve">${encodeXml(piece)}</w:t></w:r>`;
      }),
    )
    .join("");
}

// ---- Details ----

type Site = { p: XmlNode; text: string; n: string; index: number };

/** Every non-empty paragraph, in document order, for finding a detail's label. */
function labelSites(xml: string, root: XmlNode): Site[] {
  return findAllDeep(root, "w:p")
    .map((p, index) => {
      const text = textOf(xml, p);
      return { p, text, n: norm(text.replace(new RegExp(UNCHECKED, "g"), "")), index };
    })
    .filter((s) => s.n);
}

const TRUTHY = /^(yes|y|true|ticked|checked|x|[\u2611\u2612\u2713\u2714])$/i;

function fillDetail(ctx: Ctx, sites: Site[], field: StudentField, value: string): boolean {
  let done = false;
  // <<Supervisor's name>> placeholders: every one in the document.
  for (const label of labelVariants(field)) {
    for (const s of sites) {
      if (loose(s.n).includes(`<<${loose(label)}>>`) && replacePlaceholder(ctx, s, label, oneLine(value))) done = true;
    }
  }

  const site = findSite(sites, field, ctx.used);
  if (!site) return tickOwnOptions(ctx, sites, field, value) || done;
  ctx.used.add(site.p);
  done = fillSite(ctx, sites, site, field, value) || done;
  // The supervisor's details are asked for more than once on their pages ("Supervisor's name:" in the
  // approval, "Supervisor Name:" in the sign-off): fill each one in that section.
  if (field.owner === "supervisor") {
    for (let more = findSite(sites, field, ctx.used, NEAR_SECTION); more; more = findSite(sites, field, ctx.used, NEAR_SECTION)) {
      ctx.used.add(more.p);
      fillSite(ctx, sites, more, field, value);
    }
  }
  return done;
}

/**
 * A choice with no label of its own, only its tick boxes ("☐ Employee ☐ Client ☐ Visitor"): find the
 * first place with two or more of its options as tick boxes, and tick the chosen one there.
 */
function tickOwnOptions(ctx: Ctx, sites: Site[], field: StudentField, value: string): boolean {
  const options = field.options ?? [];
  if (options.length < 2) return false;
  const chosen = chosenOptions(value, options);
  if (!chosen.length) return false;
  const isOption = (s: Site) => s.text.includes(UNCHECKED) && options.some((o) => norm(o) === s.n);
  for (const s of sites) {
    if (!isOption(s) || ctx.used.has(s.p)) continue;
    const scope = ancestor(s.p, "w:tc") ?? s.p;
    const inScope = sites.filter((o) => isOption(o) && (o.p === scope || ancestor(o.p, "w:tc") === scope));
    if (inScope.length < 2) continue;
    inScope.forEach((o) => ctx.used.add(o.p));
    return tickOptions(ctx, scope, chosen);
  }
  return false;
}

/** Labels match with or without "'s": "Supervisor's name" is the same blank as "Supervisor Name". */
function loose(text: string): string {
  return text.replace(/'s\b/g, "");
}

/** Fills one place a detail's label is: ticks its box, ticks the chosen option under it, or writes the value beside it. */
function fillSite(ctx: Ctx, sites: Site[], site: Site, field: StudentField, value: string): boolean {
  const choice = optionSites(sites, site);

  if (site.text.includes(UNCHECKED)) {
    // A tick box with the label beside it ("☐ Fall").
    return (TRUTHY.test(value.trim()) || /^[\u2611\u2612]/.test(value.trim()) ? tickParagraph(ctx, site.p) : true);
  }
  if (choice.length) {
    const options = choice.map((s) => s.text.replace(new RegExp(UNCHECKED, "g"), "").trim());
    const chosen = chosenOptions(value, options);
    if (chosen.length) {
      for (const s of choice) {
        if (chosen.some((c) => norm(c) === s.n)) tickParagraph(ctx, s.p);
      }
      return true;
    }
  }
  return writeAtLabel(ctx, site, field, value);
}

function oneLine(value: string): string {
  return answerLines(value).map(stripBullet).join("; ");
}

/** The label as written in the document, and without the words that only name its section ("Supervisor Date" → "date"). */
function labelVariants(field: StudentField): string[] {
  const label = norm(field.label).replace(/[:?]+$/, "").trim();
  const out = [label];
  const section = norm(field.section ?? "");
  const words = label.split(" ");
  for (let i = 1; i < words.length; i++) {
    const head = words.slice(0, i).join(" ");
    if (section.includes(head.replace(/'s$/, ""))) out.push(words.slice(i).join(" "));
  }
  return out;
}

function matchesLabel(n: string, raw: string): boolean {
  const plain = loose(n.replace(/^[\s\u2610\u2611\u2612]+/, ""));
  const label = loose(raw);
  if (plain === label || plain === `${label}:` || plain === `${label}?`) return true;
  if (plain.startsWith(`${label}:`) || plain.startsWith(`${label}?`)) return isBlankText(plain.slice(label.length + 1));
  // Long labels were cut to 60 characters when scanned.
  return label.length >= 40 && plain.startsWith(label);
}

/** A label without its section words ("Date" for "Supervisor Date") only counts this close after the section heading. */
const NEAR_SECTION = 150;

/**
 * Where the field's label is. A label can be in the document many times ("Date", "Name"), so the one
 * closest after the field's section heading wins, and a label already filled is never used twice.
 */
function findSite(sites: Site[], field: StudentField, used: Set<XmlNode>, within?: number): Site | undefined {
  const section = norm(field.section ?? "").replace(/^at\d+\s+/, "").replace(/[:]$/, "");
  const marks = section
    ? sites.filter((s) => s.n.replace(/[:]$/, "") === section || (s.n.includes(section) && s.n.length < section.length + 40)).map((s) => s.index)
    : [];
  const distance = (s: Site) => {
    const before = marks.filter((m) => m <= s.index);
    return before.length ? s.index - before[before.length - 1] : Infinity;
  };
  const [label, ...shorter] = labelVariants(field);
  const pick = (variant: string, near: boolean) => {
    let best: Site | undefined;
    let bestD = Infinity;
    for (const s of sites) {
      if (used.has(s.p) || !matchesLabel(s.n, variant)) continue;
      const d = distance(s);
      if (near && d > (within ?? NEAR_SECTION)) continue;
      if (!best || d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  };
  if (within !== undefined) return [label, ...shorter].map((v) => pick(v, true)).find(Boolean);
  return pick(label, false) ?? shorter.map((v) => pick(v, true)).find(Boolean);
}

/** The tick boxes that answer a question label ("First Aid provided?" → ☐ Yes ☐ No): the next lines with ☐. */
function optionSites(sites: Site[], site: Site): Site[] {
  const i = sites.indexOf(site);
  const out: Site[] = [];
  for (const s of sites.slice(i + 1, i + 6)) {
    if (!s.text.includes(UNCHECKED)) break;
    out.push(s);
  }
  return out;
}

/** Writes a detail next to its label: in the blank cell beside or below it, else on the label's line. */
function writeAtLabel(ctx: Ctx, site: Site, field: StudentField, raw: string): boolean {
  // "☑ Yes ☐ No" with no tick boxes in the document: write the ticked option.
  const ticked = /[\u2610\u2611\u2612]/.test(raw) ? [...raw.matchAll(/[\u2611\u2612]\s*([^\u2610\u2611\u2612]+)/g)].map((m) => m[1].trim()) : null;
  const value = ticked ? ticked.join(", ") : raw;
  if (!value) return false;
  const lines = answerLines(value);
  const tc = ancestor(site.p, "w:tc");
  if (tc) {
    const tr = ancestor(tc, "w:tr")!;
    const tbl = ancestor(tr, "w:tbl")!;
    const grid = tableCells(tbl);
    const ri = childrenNamed(tbl, "w:tr").indexOf(tr);
    const ci = grid[ri]?.indexOf(tc) ?? -1;
    const cellText = textOf(ctx.xml, tc).trim();
    const labelOnly = matchesLabel(norm(cellText), labelVariants(field).find((l) => matchesLabel(site.n, l)) ?? "");
    if (labelOnly && ci >= 0) {
      const right = grid[ri][ci + 1];
      if (right && isBlankText(textOf(ctx.xml, right))) return writeCell(ctx, right, lines);
      // "If yes to First Aid – by who? | Name: | ____": the blank after the short label beside it.
      const after = grid[ri][ci + 2];
      if (right && after && /^[^:]{1,20}:$/.test(textOf(ctx.xml, right).trim()) && isBlankText(textOf(ctx.xml, after))) {
        return writeCell(ctx, after, lines);
      }
      // A column heading ("Date | Initials | Activity") with blank rows below it.
      for (let r = ri + 1; r < grid.length; r++) {
        const below = grid[r][ci];
        if (below && isBlankText(textOf(ctx.xml, below))) return writeCell(ctx, below, lines);
        if (below) break;
      }
    }
  }
  // On the label's own line: over the "____" if there is one, else after the label.
  const rPr = runProps(ctx.xml, site.p, child(site.p, "w:pPr"));
  const text = ` ${oneLine(value)}`;
  const line = findAllDeep(site.p, "w:t").find((t) => /_{2,}/.test(decodeXml(inner(ctx.xml, t))));
  if (line) {
    const old = decodeXml(inner(ctx.xml, line));
    return ctx.edits.add(line.innerStart, line.innerEnd, encodeXml(old.replace(/_{2,}[\s_]*/, text.trim() + " ")));
  }
  return ctx.edits.add(site.p.innerEnd, site.p.innerEnd, runsXml(ctx, text, rPr));
}

/** Replaces "<<Label>>" in a paragraph, even when Word split it over several runs. */
function replacePlaceholder(ctx: Ctx, site: Site, label: string, value: string): boolean {
  const ts = findAllDeep(site.p, "w:t").map((t) => ({ t, text: decodeXml(inner(ctx.xml, t)) }));
  const full = ts.map((x) => x.text).join("");
  const re = /<<([^<>]{1,80})>>/g;
  let changed = false;
  const out = ts.map((x) => x.text);
  for (const m of [...full.matchAll(re)].reverse()) {
    if (loose(norm(m[1])) !== loose(label)) continue;
    const a = m.index;
    const b = a + m[0].length;
    let pos = 0;
    let first = true;
    ts.forEach((x, i) => {
      const s = pos;
      const e = pos + x.text.length;
      pos = e;
      if (e <= a || s >= b) return;
      const from = Math.max(a, s) - s;
      const to = Math.min(b, e) - s;
      out[i] = out[i].slice(0, from) + (first ? value : "") + out[i].slice(to);
      first = false;
    });
    changed = true;
  }
  if (!changed) return false;
  let ok = true;
  ts.forEach((x, i) => {
    if (out[i] !== x.text) ok = ctx.edits.add(x.t.innerStart, x.t.innerEnd, encodeXml(out[i])) && ok;
  });
  return ok;
}

// ---- Signature images ----

class Images {
  private added: { id: string; path: string; data: Uint8Array }[] = [];
  private ids = new Map<string, string>();
  constructor(
    private zip: JSZip,
    private signatures: Signatures,
  ) {}

  /** An image run for a signature placeholder key ("" is the student's own). Empty when there is no image. */
  run(key: string): string {
    const data = this.signatures[key];
    if (!data) return "";
    let id = this.ids.get(key);
    if (!id) {
      const bytes = dataUrlBytes(data);
      if (!bytes) return "";
      id = `rIdSignature${this.added.length + 1}`;
      this.added.push({ id, path: `media/signature${this.added.length + 1}.png`, data: bytes });
      this.ids.set(key, id);
    }
    const n = this.added.findIndex((a) => a.id === id) + 1;
    const cx = 180 * 9525;
    const cy = 60 * 9525;
    return (
      `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">` +
      `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${90000 + n}" name="Signature ${n}"/>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${90000 + n}" name="signature${n}.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
      `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    );
  }

  async save() {
    if (!this.added.length) return;
    const relsPath = "word/_rels/document.xml.rels";
    let rels = (await this.zip.file(relsPath)?.async("string")) ?? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    for (const a of this.added) {
      this.zip.file(`word/${a.path}`, a.data);
      rels = rels.replace("</Relationships>", `<Relationship Id="${a.id}" Type="${IMAGE_REL}" Target="${a.path}"/></Relationships>`);
    }
    this.zip.file(relsPath, rels);
    const typesFile = this.zip.file("[Content_Types].xml");
    const types = typesFile ? await typesFile.async("string") : "";
    if (types && !/Extension="png"/i.test(types)) {
      this.zip.file("[Content_Types].xml", types.replace("<Default ", '<Default Extension="png" ContentType="image/png"/><Default '));
    }
  }
}

function dataUrlBytes(data: string): Uint8Array | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(data.trim());
  if (!m) return null;
  const bin = atob(m[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---- Reading a written copy ----

/**
 * Reads a written copy (the markdown the writer produced and the user may have edited) back into
 * answers by question id and details by label. Questions are found by their "## number. text" headings, in order.
 */
export function readCopy(markdown: string, questions: Question[]): { answers: Map<string, string>; details: { label: string; value: string }[] } {
  const answers = new Map<string, string>();
  const outside: string[] = [];
  let next = 0;
  let current: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    if (current) {
      const text = buf.join("\n").trim();
      if (text) answers.set(current, text);
    }
    buf = [];
  };
  for (const line of markdown.replace(/\r/g, "").split("\n")) {
    const h = /^(#{1,3})\s+(.*)$/.exec(line.trim());
    if (h) {
      flush();
      current = null;
      if (h[1].length === 2) {
        for (let j = next; j < questions.length; j++) {
          if (h[2].startsWith(`${questions[j].number}. `) || h[2].trim() === `${questions[j].number}.`) {
            current = questions[j].id;
            next = j + 1;
            break;
          }
        }
      }
      continue;
    }
    if (current) buf.push(line);
    else outside.push(line);
  }
  flush();
  return { answers, details: readDetails(outside) };
}

/** "**Label:** value" lines, and "**Label:**" followed by a list. */
function readDetails(lines: string[]): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  let open: { label: string; items: string[] } | null = null;
  const close = () => {
    if (open && open.items.length) out.push({ label: open.label, value: open.items.join("\n") });
    open = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    const m = /^\*\*(.+?):\*\*\s*(.*)$/.exec(line);
    if (m) {
      close();
      if (m[2]) out.push({ label: m[1].trim(), value: m[2].trim() });
      else open = { label: m[1].trim(), items: [] };
      continue;
    }
    if (open && /^([-*]|\d+\.)\s+/.test(line)) (open as { items: string[] }).items.push(line);
    else if (open && line) close();
  }
  close();
  return out;
}
