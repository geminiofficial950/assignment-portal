// Shapes shared by the server (store, API) and the client (pages) for trainers.
import { signatureToken, type Signatures } from "./markdown";
import type { FieldOwner } from "./types";

/** A field added to a trainer beyond name, email and signature, e.g. "Trainer ID" or "Assessor Signature". */
export type TrainerExtra = { id: string; label: string; value: string; kind: "text" | "signature" };

export type TrainerInfo = {
  id: string;
  name: string;
  /** Optional. */
  email: string;
  /** PNG data URL. */
  signature: string;
  extras: TrainerExtra[];
  createdAt: string;
};

/** What the browser sends to create or change a trainer. */
export type TrainerInput = Pick<TrainerInfo, "name" | "email" | "signature" | "extras">;

export const TRAINER_LIMITS = {
  name: 100,
  email: 200,
  label: 60,
  value: 200,
  extras: 10,
  /** A 600×200 PNG signature is far smaller; this only stops abuse. */
  signatureChars: 400_000,
} as const;

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
export const isSignatureImage = (v: string) => /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v);

/** The trainer's details as they go into a copy: a closing section, plus its signature images. */
export type TrainerBlock = { markdown: string; signatures: Signatures };

/** Labels are written as "**Label:**", so stars and a trailing colon are taken out. */
const cleanLabel = (label: string) => label.replace(/\*/g, "").replace(/:+\s*$/, "").replace(/\s+/g, " ").trim();
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/** The closing "Trainer details" section of each copy. */
export function trainerBlock(t: TrainerInfo): TrainerBlock {
  const signatures: Signatures = { trainer_signature: t.signature };
  const lines = [`**Trainer Name:** ${oneLine(t.name)}`];
  if (t.email) lines.push(`**Trainer Email:** ${oneLine(t.email)}`);
  lines.push(`**Trainer Signature:** ${signatureToken("trainer_signature")}`);
  for (const f of t.extras) {
    const label = cleanLabel(f.label);
    if (!label || !f.value) continue;
    if (f.kind === "signature") {
      const key = `trainer_${f.id}`;
      signatures[key] = f.value;
      lines.push(`**${label}:** ${signatureToken(key)}`);
    } else {
      lines.push(`**${label}:** ${oneLine(f.value)}`);
    }
  }
  return { markdown: ["## Trainer details", "", ...lines].join("\n"), signatures };
}

/**
 * Whether the trainer fills in this detail, not the student. Fields scanned now carry an owner;
 * older ones are judged by their label ("Trainer Signature", "Assessor name").
 */
export function isTrainerField(f: { label: string; owner?: FieldOwner }): boolean {
  return f.owner ? f.owner === "trainer" : /\b(trainer|assessor)s?\b/i.test(f.label);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * A trainer detail in the document, taken from the trainer's profile: an added field with the same name
 * first, then signature, email, date (the day the copy is written) and name. Empty when the profile has nothing for it.
 */
export function trainerFieldValue(f: { label: string }, t: TrainerInfo, today: string): string {
  const extra = t.extras.find((e) => norm(e.label) === norm(f.label));
  if (extra) return extra.kind === "signature" ? signatureToken(`trainer_${extra.id}`) : extra.value;
  const label = f.label.toLowerCase();
  if (/signature|\bsign(ed)?\b/.test(label)) return signatureToken("trainer_signature");
  if (/e-?mail/.test(label)) return t.email;
  if (/\bdate\b/.test(label)) return today;
  if (/\bname\b/.test(label)) return t.name;
  return "";
}

/** A trainer detail that uploaded assessments ask for, and the units that ask for it. */
export type AskedTrainerField = { label: string; units: string[] };

/** The details the assessments ask for that this trainer's profile cannot fill. */
export function missingTrainerFields(t: TrainerInfo, asked: AskedTrainerField[]): AskedTrainerField[] {
  return asked.filter((f) => !trainerFieldValue(f, t, "date"));
}
