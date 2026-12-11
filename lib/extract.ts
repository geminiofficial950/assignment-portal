// Server-only text extraction for uploaded assessments.
import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";

import { MAX_UPLOAD_MB } from "./course-types";

export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
export const MAX_DOCUMENT_CHARS = 60_000;

export type SupportedKind = "pdf" | "docx" | "text";

export function detectKind(fileName: string): SupportedKind | null {
  const ext = fileName.toLowerCase().split(".").pop();
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "txt" || ext === "md") return "text";
  return null;
}

export async function extractDocumentText(file: File, kind: SupportedKind): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (kind === "pdf") {
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    return normalize(text);
  }
  if (kind === "docx") {
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return normalize(value);
  }
  return normalize(new TextDecoder().decode(bytes));
}

function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
