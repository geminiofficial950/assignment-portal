// Server-only. Trainers (name, email, signature and any added fields), stored in MongoDB.
import { randomUUID } from "node:crypto";
import type { Collection } from "mongodb";
import { getDb } from "./db";
import { StoreError } from "./store";
import {
  isEmail,
  isSignatureImage,
  TRAINER_LIMITS,
  type TrainerExtra,
  type TrainerInfo,
  type TrainerInput,
} from "./trainer-types";

type TrainerDoc = TrainerInfo & { _id: string; nameLower: string };

async function trainers(): Promise<Collection<TrainerDoc>> {
  return (await getDb()).collection<TrainerDoc>("trainers");
}

const toInfo = ({ id, name, email, signature, extras, createdAt }: TrainerDoc): TrainerInfo => ({
  id,
  name,
  email: email ?? "",
  signature,
  extras: extras ?? [],
  createdAt,
});

export async function listTrainers(): Promise<TrainerInfo[]> {
  const docs = await (await trainers()).find({}).sort({ nameLower: 1 }).toArray();
  return docs.map(toInfo);
}

const text = (value: unknown, max: number, label: string): string => {
  const v = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (v.length > max) throw new StoreError(`${label} is longer than ${max} characters.`, 400);
  return v;
};

/** Checks and tidies what the browser sent. Throws a 400 StoreError with a plain message. */
export function parseTrainer(body: Record<string, unknown>): TrainerInput {
  const name = text(body.name, TRAINER_LIMITS.name, "Trainer name");
  if (!name) throw new StoreError("Trainer name is required.", 400);
  const email = text(body.email, TRAINER_LIMITS.email, "Trainer email");
  if (email && !isEmail(email)) throw new StoreError("Trainer email is not a valid email address.", 400);
  const signature = typeof body.signature === "string" ? body.signature : "";
  if (!signature) throw new StoreError("Trainer signature is required.", 400);
  if (signature.length > TRAINER_LIMITS.signatureChars || !isSignatureImage(signature)) {
    throw new StoreError("The trainer signature is not a valid image.", 400);
  }

  const rawExtras = Array.isArray(body.extras) ? body.extras : [];
  if (rawExtras.length > TRAINER_LIMITS.extras) throw new StoreError(`Add at most ${TRAINER_LIMITS.extras} fields.`, 400);
  const extras: TrainerExtra[] = [];
  for (const raw of rawExtras) {
    if (!raw || typeof raw !== "object") throw new StoreError("Added fields are malformed.", 400);
    const f = raw as Record<string, unknown>;
    const kind = f.kind === "signature" ? "signature" : "text";
    const id = typeof f.id === "string" && /^[\w-]{1,40}$/.test(f.id) ? f.id : randomUUID().slice(0, 8);
    const label = text(f.label, TRAINER_LIMITS.label, "A field name");
    let value: string;
    if (kind === "signature") {
      value = typeof f.value === "string" ? f.value : "";
      if (value && (value.length > TRAINER_LIMITS.signatureChars || !isSignatureImage(value))) {
        throw new StoreError(`${label || "A signature field"} is not a valid image.`, 400);
      }
    } else {
      value = text(f.value, TRAINER_LIMITS.value, label || "A field");
    }
    if (!label && !value) continue; // an empty row the user added and left
    if (!label) throw new StoreError("Give each added field a name.", 400);
    if (!value) throw new StoreError(`${label} is empty. Fill it in or remove it.`, 400);
    extras.push({ id, label, value, kind });
  }
  if (new Set(extras.map((e) => e.id)).size !== extras.length) throw new StoreError("Added fields are malformed.", 400);
  return { name, email, signature, extras };
}

export async function createTrainer(input: TrainerInput): Promise<string> {
  const id = randomUUID();
  await (await trainers()).insertOne({
    _id: id,
    id,
    ...input,
    nameLower: input.name.toLowerCase(),
    createdAt: new Date().toISOString(),
  });
  return id;
}

export async function updateTrainer(id: string, input: TrainerInput): Promise<void> {
  const res = await (await trainers()).updateOne(
    { _id: id },
    { $set: { ...input, nameLower: input.name.toLowerCase() } },
  );
  if (res.matchedCount === 0) throw new StoreError("Trainer not found.", 404);
}

export async function deleteTrainer(id: string): Promise<void> {
  const res = await (await trainers()).deleteOne({ _id: id });
  if (res.deletedCount === 0) throw new StoreError("Trainer not found.", 404);
}
