// Server-only. Holds the parts of a large upload until they are joined.
// Vercel refuses request bodies over 4.5 MB, so the browser sends a file in parts
// (UPLOAD_PART_BYTES each) to /api/uploads, then names the upload id when it asks for the scan.
// Parts are kept in MongoDB, never on disk, and expire on their own after an hour if left behind.
import { Binary, type Collection } from "mongodb";
import { getDb } from "./db";
import { MAX_UPLOAD_MB, UPLOAD_PART_BYTES } from "./course-types";
import { StoreError } from "./store";

const MAX_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
export const MAX_PARTS = Math.ceil(MAX_BYTES / UPLOAD_PART_BYTES);
const EXPIRE_SECONDS = 60 * 60;

type PartDoc = { uploadId: string; index: number; data: Binary; createdAt: Date };

let indexesReady: Promise<unknown> | undefined;

async function parts(): Promise<Collection<PartDoc>> {
  const col = (await getDb()).collection<PartDoc>("uploadParts");
  indexesReady ??= Promise.all([
    col.createIndex({ uploadId: 1, index: 1 }, { unique: true }),
    col.createIndex({ createdAt: 1 }, { expireAfterSeconds: EXPIRE_SECONDS }),
  ]).catch((err) => {
    indexesReady = undefined;
    throw err;
  });
  await indexesReady;
  return col;
}

/** Upload ids are random UUIDs made by the browser. */
export function checkUploadId(value: unknown): string {
  const id = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    throw new StoreError("The upload id is not valid.", 400);
  }
  return id;
}

export function checkPartIndex(value: unknown, label: string, max: number): number {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > max) throw new StoreError(`${label} is not valid.`, 400);
  return n;
}

/** Saves one part. Sending the same part again replaces it, so a retry is safe. */
export async function savePart(uploadId: string, index: number, bytes: Buffer) {
  if (bytes.length === 0) throw new StoreError("The upload part is empty.", 400);
  if (bytes.length > UPLOAD_PART_BYTES) throw new StoreError("The upload part is too large.", 413);
  await (await parts()).updateOne(
    { uploadId, index },
    { $set: { data: new Binary(bytes), createdAt: new Date() } },
    { upsert: true },
  );
}

/** Removes the parts of an upload that was cancelled. */
export async function dropUpload(uploadId: string) {
  await (await parts()).deleteMany({ uploadId });
}

/** Joins the parts of an upload (0..total-1) into one file and removes them. */
export async function takeUpload(uploadId: string, total: number, fileName: string): Promise<File> {
  if (!Number.isInteger(total) || total < 1 || total > MAX_PARTS) throw new StoreError("The upload is not valid.", 400);
  const col = await parts();
  try {
    const docs = await col.find({ uploadId }).sort({ index: 1 }).toArray();
    if (docs.length !== total || docs.some((d, i) => d.index !== i)) {
      throw new StoreError("Part of the file did not arrive. Upload it again.", 400);
    }
    const buffer = Buffer.concat(docs.map((d) => Buffer.from(d.data.buffer)));
    if (buffer.length > MAX_BYTES) {
      throw new StoreError(
        `The file is larger than ${MAX_UPLOAD_MB} MB. Save it without images or as a smaller PDF, then try again.`,
        413,
      );
    }
    return new File([buffer], fileName);
  } finally {
    await col.deleteMany({ uploadId }).catch(() => undefined); // expiry cleans up if this fails
  }
}
