// Shared by the server (scan) and the pages: which details are the student's own, required ones.
import type { FieldKind, StudentField } from "./types";

/** Someone else's detail ("Client's name", "Witness contact number"). */
const OTHER_PERSON = /\b(client|resident|patient|witness|person|visitor|staff|employee|contact|family)\b/i;
/** What a student detail is: a name, ID, signature, date, course… ("Student Declaration" is a heading, not one). */
const DETAIL_WORD = /\b(name|id|no|number|signature|signed|sign|date|course|unit|class|cohort|batch|email|phone|mobile|address|dob|d\.o\.b)\b/i;

/** Whether a label can be a detail about the student at all. */
export function looksLikeStudentDetail(label: string): boolean {
  return !OTHER_PERSON.test(label) && DETAIL_WORD.test(label);
}

/**
 * A required column of the student table: the student's own detail. Scans before details had owners
 * count as the student's; the trainer's details are recognised by the caller.
 */
export function isMainStudentField(f: StudentField): boolean {
  return (!f.owner || f.owner === "student") && looksLikeStudentDetail(f.label); // older saves have owner null
}

// ---- How a detail is filled in ----

const BOX = /^[☐□☑☒✓✔■▢❑]\s*/;
const LONG = /\b(describe|explain|state exactly|what happened|summary|summari[sz]e|specify|details of|comments?|notes?|outline|reason)\b/i;

/** A line that is one option of a tick list ("☐  Yes"), without its box. */
export function boxOption(line: string): string | null {
  const t = line.trim();
  return BOX.test(t) ? t.replace(BOX, "").trim() || null : null;
}

/**
 * Reads how a detail is filled in from the document: its own line and the lines after it.
 * Used by the scan, which sees the whole document.
 */
export function detectKind(label: string, line: number, lines: string[]): { kind: FieldKind; options?: string[] } {
  const own = line ? lines[line - 1] ?? "" : "";
  if (boxOption(own)) return { kind: "check" };
  // Options right under the label: "☐ Yes", "☐ No" (blank lines between are fine).
  const options: string[] = [];
  let listItems = 0;
  let bulletItems = 0;
  for (let n = line + 1; line && n <= Math.min(lines.length, line + 14); n++) {
    const t = lines[n - 1].trim();
    if (!t) continue;
    const opt = boxOption(t);
    if (opt) {
      options.push(opt.slice(0, 40));
      continue;
    }
    if (options.length === 0 && /^(\d+[.)]|[a-z][.)])\s+/i.test(t)) {
      listItems++;
      continue;
    }
    if (options.length === 0 && /^[•●▪◦\-*]\s+/.test(t)) {
      bulletItems++;
      continue;
    }
    break;
  }
  if (options.length >= 2 && options.length <= 8) return { kind: "choice", options };
  if (listItems >= 2) return { kind: "list" };
  if (bulletItems >= 2) return { kind: "bullets" };
  const ownIsLabel = own.trim().toLowerCase().startsWith(label.toLowerCase().slice(0, 40));
  if (isYesNoQuestion(label) || (ownIsLabel && isYesNoQuestion(own))) {
    // Options written without boxes (Word's check boxes are not in the text): short lines right under it.
    const plain: string[] = [];
    for (let n = line + 1; line && n <= Math.min(lines.length, line + 12) && plain.length < 6; n++) {
      const t = lines[n - 1].trim();
      if (!t) continue;
      if (t.split(/\s+/).length > 3 || /[:?]$/.test(t)) break;
      plain.push(t.slice(0, 40));
    }
    const yesFirst = plain.length >= 2 && /^yes$/i.test(plain[0]);
    return { kind: "choice", options: yesFirst ? plain : ["Yes", "No"] };
  }
  return { kind: kindFromLabel(label) };
}

/** "First Aid provided?" is answered Yes or No; "If yes, who?" is not. */
const isYesNoQuestion = (label: string) =>
  /\?\s*$/.test(label.trim()) && !/\b(who|what|which|where|how|when|why)\b/i.test(label);

function kindFromLabel(label: string): FieldKind {
  // A declaration is a set of statements, written as bullet points in these documents.
  if (/\bdeclar(e|ation)\b/i.test(label)) return "bullets";
  if (/\bdate\b|\bd\.?o\.?b\b/i.test(label)) return "date";
  if (/\btime\b/i.test(label) && !/\bday\b/i.test(label)) return "time";
  if (LONG.test(label)) return "long";
  return "text";
}

/**
 * How to fill in a detail. Scans that stored it say so; older ones are read from the label
 * and the line it was found on: "☐ Fall" is a tick box, a question ending in "?" is Yes or No.
 */
export function inputFor(f: StudentField): { kind: FieldKind; options?: string[] } {
  if (f.kind) return { kind: f.kind, options: f.options };
  const own = f.source?.lines.find((l) => l.n === f.source?.line)?.text ?? "";
  if (boxOption(own)) return { kind: "check" };
  // The label may be cut short ("…has been notified i"), so its full line counts too, when it is that line.
  const ownIsLabel = own.toLowerCase().startsWith(f.label.toLowerCase().slice(0, 40));
  if (isYesNoQuestion(f.label) || (ownIsLabel && isYesNoQuestion(own))) return { kind: "choice", options: ["Yes", "No"] };
  // A short item right under an instruction to tick ("Tick the appropriate box", "indicate…").
  const before = f.source?.lines.filter((l) => l.n < (f.source?.line ?? 0)).at(-1)?.text ?? "";
  if (f.owner === "task" && f.label.split(/\s+/).length <= 3 && !/:\s*$/.test(own) && /\b(tick|indicate|select|circle)\b/i.test(before)) {
    return { kind: "check" };
  }
  return { kind: kindFromLabel(f.label) };
}

/** A short note under the input saying how the document wants it filled in. */
export function kindNote(kind: FieldKind): string {
  switch (kind) {
    case "check":
      return "Tick box in the document";
    case "choice":
      return "Choose one, as ticked in the document";
    case "list":
      return "One item per line; numbered 1. 2. 3. as in the document";
    case "bullets":
      return "One point per line; shown as bullet points (•) as in the document";
    case "long":
      return "A few sentences";
    case "date":
      return "Written as DD/MM/YYYY";
    case "time":
      return "Written as 10:30 a.m.";
    default:
      return "";
  }
}

/**
 * The value as it goes into the copy, in the document's own style: a ticked box, the chosen option
 * ticked among the others, a numbered list. Dates are formatted by the caller.
 */
export function formatFieldValue(f: StudentField, value: string): string {
  const v = value.trim();
  if (!v) return "";
  const { kind, options } = inputFor(f);
  if (kind === "check") return "☑";
  if (kind === "choice") return (options ?? [v]).map((o) => `${o === v ? "☑" : "☐"} ${o}`).join("   ");
  if (kind === "list" || kind === "bullets") {
    // One item per line, as a real list in the copy ("- " bullets or "1. " numbers).
    return listItems(v)
      .map((l, i) => (kind === "list" ? `${i + 1}. ${l}` : `- ${l}`))
      .join("\n");
  }
  if (kind === "time") {
    const m = v.match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
      const h = Number(m[1]);
      return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? "a.m." : "p.m."}`;
    }
  }
  return v.replace(/\s*\n+\s*/g, " ");
}

/** The items of a list typed one per line, without the bullets or numbers the user may have typed. */
export function listItems(value: string): string[] {
  return value
    .split(/\n+/)
    .map((l) => l.trim().replace(/^(\d+[.)]|[•●▪◦\-*])\s*/, "").trim())
    .filter(Boolean);
}
