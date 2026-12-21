// Minimal parser for the restricted markdown the model is told to produce.
// Used for both the on-screen preview and DOCX export, so they always match.

/** Placeholder written where a student's signature goes; swapped for the image in the preview and Word file. */
export const SIGNATURE_TOKEN = "[[signature]]";

/** Placeholder for any other signature, such as the trainer's: "[[signature:trainer_signature]]". */
export const signatureToken = (key: string) => `[[signature:${key}]]`;

/** Signature images (PNG data URLs) by placeholder key; "" is the student's own signature. */
export type Signatures = Record<string, string>;

/**
 * Splits text at signature placeholders. Even items are text; odd items are the key of the
 * signature that goes there ("" for the student's).
 */
export function splitSignatures(text: string): string[] {
  return text.split(/\[\[signature(?::([\w-]+))?\]\]/).map((part) => part ?? "");
}

export type Inline = { text: string; bold: boolean };

export type Block =
  | { type: "heading"; level: 1 | 2 | 3; content: Inline[] }
  | { type: "paragraph"; content: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] };

export function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), bold: false });
    parts.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), bold: false });
  return parts;
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: Inline[][] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ type: "paragraph", content: parseInline(paragraph.join(" ")) });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push({ type: "list", ...list });
      list = null;
    }
  };

  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = Math.min(heading[1].length, 3) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, content: parseInline(heading[2]) });
      continue;
    }

    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push(parseInline((bullet ?? numbered)![1]));
      continue;
    }

    // "**Label:** value" lines are student details: keep each on its own line.
    if (/^\*\*[^*]+:\*\*/.test(line)) {
      flushParagraph();
      flushList();
      blocks.push({ type: "paragraph", content: parseInline(line) });
      continue;
    }

    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  return blocks;
}
