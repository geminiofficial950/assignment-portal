// Client-side DOCX/ZIP export. Libraries load on demand so they stay out of the first page load.
// A Word assessment is exported as the uploaded document itself, filled in (see docx-fill.ts);
// anything else (a PDF, or a document whose questions had no answer boxes) as a new document from the copy.
import { parseMarkdown, splitSignatures, type Inline, type Signatures } from "./markdown";
import { UPLOAD_PART_BYTES } from "./course-types";
import type { Question, StudentField } from "./types";

/** The uploaded Word document to fill in, with the questions and details found in it. */
export type WordTemplate = { load: () => Promise<Uint8Array>; questions: Question[]; fields: StudentField[] };

/** `folder` puts the file in a folder inside the zip, e.g. one folder per student. */
export type ExportItem = { fileName: string; markdown: string; folder?: string; signatures?: Signatures; template?: WordTemplate };

/** What the export could not place: by file, the answers and details that have no blank in the document. */
export type ExportReport = { fileName: string; missed: string[] }[];

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Whether this unit's copies are written into its own uploaded Word file. */
export function fillsWordFile(assessment: { fileName: string; questions: Question[] }): boolean {
  return /\.docx$/i.test(assessment.fileName) && assessment.questions.some((q) => q.slot);
}

const templates = new Map<string, Promise<Uint8Array>>();

/** Loads a unit's uploaded file once per upload (in parts, see the file route), then reuses it. */
export function loadUploadedFile(courseId: string, unitId: string, uploadedAt: string): () => Promise<Uint8Array> {
  const key = `${courseId}|${unitId}|${uploadedAt}`;
  return () => {
    let p = templates.get(key);
    if (!p) {
      p = fetchParts(`/api/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/assessment/file`);
      p.catch(() => templates.delete(key)); // try again next time
      templates.set(key, p);
    }
    return p;
  };
}

async function fetchParts(url: string): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = Infinity;
  let got = 0;
  for (let part = 0; got < size; part++) {
    const res = await fetch(`${url}?part=${part}`, { cache: "no-store" });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? "Could not load the assessment file.");
    }
    size = Number(res.headers.get("X-File-Size"));
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!Number.isFinite(size) || (bytes.length === 0 && got < size) || part > Math.ceil(size / UPLOAD_PART_BYTES)) {
      throw new Error("Could not load the assessment file.");
    }
    parts.push(bytes);
    got += bytes.length;
  }
  const out = new Uint8Array(got);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function itemBlob(item: ExportItem): Promise<{ blob: Blob; missed: string[] }> {
  if (item.template) {
    const { fillDocx, readCopy } = await import("./docx-fill");
    const { questions, fields } = item.template;
    const { answers, details } = readCopy(item.markdown, questions);
    const filled = await fillDocx(await item.template.load(), { questions, fields, answers, details, signatures: item.signatures });
    return { blob: new Blob([filled.bytes as BlobPart], { type: DOCX_TYPE }), missed: filled.missed };
  }
  return { blob: await markdownToDocxBlob(item.markdown, item.signatures), missed: [] };
}

export async function markdownToDocxBlob(markdown: string, signatures: Signatures = {}): Promise<Blob> {
  const { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } = await import("docx");

  // Text runs, with signature placeholders swapped for the signature images (180×60 px).
  const runs = (content: Inline[]) =>
    content.flatMap((c) =>
      splitSignatures(c.text).flatMap((part, i): (InstanceType<typeof TextRun> | InstanceType<typeof ImageRun>)[] => {
        if (i % 2 === 0) return part ? [new TextRun({ text: part, bold: c.bold })] : [];
        const data = signatures[part];
        return data ? [new ImageRun({ type: "png", data, transformation: { width: 180, height: 60 } })] : [];
      }),
    );
  const headingLevels = [HeadingLevel.TITLE, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2] as const;

  const children = parseMarkdown(markdown).flatMap((block) => {
    if (block.type === "heading") {
      return [new Paragraph({ heading: headingLevels[block.level - 1], children: runs(block.content) })];
    }
    if (block.type === "paragraph") {
      return [new Paragraph({ children: runs(block.content), spacing: { after: 160 } })];
    }
    return block.items.map((item, i) =>
      block.ordered
        ? new Paragraph({
            children: [new TextRun(`${i + 1}. `), ...runs(item)],
            indent: { left: 360, hanging: 360 },
          })
        : new Paragraph({ children: runs(item), bullet: { level: 0 } }),
    );
  });

  const doc = new Document({
    styles: { default: { document: { run: { font: "Calibri", size: 24 } } } },
    sections: [{ children }],
  });
  return Packer.toBlob(doc);
}

export async function downloadDocx(item: ExportItem): Promise<ExportReport> {
  const { blob, missed } = await itemBlob(item);
  saveBlob(blob, `${item.fileName}.docx`);
  return missed.length ? [{ fileName: item.fileName, missed }] : [];
}

export async function downloadZip(items: ExportItem[], zipName: string): Promise<ExportReport> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const used = new Set<string>();
  const report: ExportReport = [];
  for (const item of items) {
    const base = item.folder ? `${item.folder}/${item.fileName}` : item.fileName;
    let name = `${base}.docx`;
    for (let n = 2; used.has(name); n++) name = `${base} (${n}).docx`;
    used.add(name);
    const { blob, missed } = await itemBlob(item);
    zip.file(name, blob);
    if (missed.length) report.push({ fileName: name, missed });
  }
  saveBlob(await zip.generateAsync({ type: "blob" }), `${zipName}.zip`);
  return report;
}

export function safeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "assessment";
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
