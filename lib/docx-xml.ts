// Minimal reader for WordprocessingML (word/document.xml), shared by the server (scan) and the browser (fill).
// It builds a light element tree with the source offsets of each element, so a filled copy can be made by
// replacing small ranges of the original XML: everything not replaced stays byte-for-byte as it was.

export type XmlNode = {
  name: string;
  /** Offset of "<" of the opening tag. */
  start: number;
  /** Offset just after the opening tag (equals `end` for a self-closing tag). */
  innerStart: number;
  /** Offset of "<" of the closing tag (equals `end` for a self-closing tag). */
  innerEnd: number;
  /** Offset just after the closing tag. */
  end: number;
  children: XmlNode[];
  parent: XmlNode | null;
};

const TAG = /<(\/?)([A-Za-z_][\w.\-]*:?[\w.\-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g;

/** Parses XML into an element tree. Unbalanced closing tags are ignored rather than thrown on. */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: "#root", start: 0, innerStart: 0, innerEnd: xml.length, end: xml.length, children: [], parent: null };
  const stack: XmlNode[] = [root];
  TAG.lastIndex = 0;
  for (let m = TAG.exec(xml); m; m = TAG.exec(xml)) {
    if (!m[2]) continue; // declaration, comment or CDATA
    const top = stack[stack.length - 1];
    if (m[1]) {
      // Closing tag: close up to the matching element.
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].name === m[2]) {
          for (let j = stack.length - 1; j >= i; j--) {
            stack[j].innerEnd = m.index;
            stack[j].end = m.index + m[0].length;
          }
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const end = m.index + m[0].length;
    const node: XmlNode = { name: m[2], start: m.index, innerStart: end, innerEnd: end, end, children: [], parent: top };
    top.children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}

export function child(node: XmlNode, name: string): XmlNode | undefined {
  return node.children.find((c) => c.name === name);
}

export function childrenNamed(node: XmlNode, name: string): XmlNode[] {
  return node.children.filter((c) => c.name === name);
}

/** All descendants with this name, in document order. Does not look inside a match. */
export function findAll(node: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of node.children) {
    if (c.name === name) out.push(c);
    else findAll(c, name, out);
  }
  return out;
}

/** Descendants with this name, including ones nested inside other matches, in document order. */
export function findAllDeep(node: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of node.children) {
    if (c.name === name) out.push(c);
    findAllDeep(c, name, out);
  }
  return out;
}

export function ancestor(node: XmlNode, name: string): XmlNode | undefined {
  for (let p = node.parent; p; p = p.parent) if (p.name === name) return p;
  return undefined;
}

export function inner(xml: string, node: XmlNode): string {
  return xml.slice(node.innerStart, node.innerEnd);
}

export function outer(xml: string, node: XmlNode): string {
  return xml.slice(node.start, node.end);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, ent: string) => {
    if (ent[0] === "#") {
      const code = ent[1] === "x" || ent[1] === "X" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[ent] ?? whole;
  });
}

export function encodeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Paragraphs (w:p) of a block container, looking through content controls (w:sdt) but not into tables. */
export function blockChildren(node: XmlNode): XmlNode[] {
  const out: XmlNode[] = [];
  for (const c of node.children) {
    if (c.name === "w:sdt") {
      const content = child(c, "w:sdtContent");
      if (content) out.push(...blockChildren(content));
    } else if (c.name === "w:p" || c.name === "w:tbl") out.push(c);
  }
  return out;
}

/** The visible text of an element: w:t text, tabs and breaks; paragraphs separated by newlines. */
export function textOf(xml: string, node: XmlNode): string {
  let out = "";
  const walk = (n: XmlNode) => {
    for (const c of n.children) {
      if (c.name === "w:t") out += decodeXml(inner(xml, c));
      else if (c.name === "w:tab") out += "\t";
      else if (c.name === "w:br" || c.name === "w:cr") out += "\n";
      else if (c.name === "w:delText" || c.name === "w:instrText" || c.name === "w:rPr" || c.name === "w:pPr") continue;
      else {
        walk(c);
        if (c.name === "w:p") out += "\n";
      }
    }
  };
  walk(node);
  return out.replace(/\n+$/, "");
}

/** Text squeezed to single spaces, for matching. Curly quotes become straight ones. */
export function norm(text: string): string {
  return text
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export const UNCHECKED = "\u2610"; // ☐
export const CHECKED = "\u2612"; // ☒

/** A table as rows of cells (w:tc), in source order. */
export function tableCells(tbl: XmlNode): XmlNode[][] {
  return childrenNamed(tbl, "w:tr").map((tr) => {
    const cells: XmlNode[] = [];
    for (const c of tr.children) {
      if (c.name === "w:tc") cells.push(c);
      else if (c.name === "w:sdt") {
        const content = child(c, "w:sdtContent");
        if (content) cells.push(...childrenNamed(content, "w:tc"));
      }
    }
    return cells;
  });
}

/** All tables in document order (outer before inner), so an index means the same table when filling. */
export function allTables(root: XmlNode): XmlNode[] {
  return findAllDeep(root, "w:tbl");
}

/** The w:body of a parsed document.xml. */
export function bodyOf(root: XmlNode): XmlNode {
  const doc = child(root, "w:document");
  const body = doc && child(doc, "w:body");
  if (!body) throw new Error("This Word file has no document body.");
  return body;
}

/** A cell with nothing written in it, or only a line to write on ("____ / ____ / ____", "___ a.m. / p.m."). */
export function isBlankText(text: string): boolean {
  return /^[\s_./\-:]*(?:a\.?m\.?\s*\/\s*p\.?m\.?)?[\s_./\-:]*$/i.test(text);
}
