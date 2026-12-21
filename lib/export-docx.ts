// Client-side DOCX/ZIP export. Libraries load on demand so they stay out of the first page load.
import { parseMarkdown, splitSignatures, type Inline, type Signatures } from "./markdown";

/** `folder` puts the file in a folder inside the zip, e.g. one folder per student. */
export type ExportItem = { fileName: string; markdown: string; folder?: string; signatures?: Signatures };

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

export async function downloadDocx(item: ExportItem) {
  saveBlob(await markdownToDocxBlob(item.markdown, item.signatures), `${item.fileName}.docx`);
}

export async function downloadZip(items: ExportItem[], zipName: string) {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const used = new Set<string>();
  for (const item of items) {
    const base = item.folder ? `${item.folder}/${item.fileName}` : item.fileName;
    let name = `${base}.docx`;
    for (let n = 2; used.has(name); n++) name = `${base} (${n}).docx`;
    used.add(name);
    zip.file(name, await markdownToDocxBlob(item.markdown, item.signatures));
  }
  saveBlob(await zip.generateAsync({ type: "blob" }), `${zipName}.zip`);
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
