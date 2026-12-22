// Server-only. Text of each unit's Trainer and Assessment guides, kept in their own collection so the
// course record (one MongoDB document, capped at 16 MB) stays small. The course record only keeps a
// summary per unit (see UnitInfo.guides).
import type { Collection } from "mongodb";
import { getDb } from "./db";
import { GUIDE_LABELS, type GuideKind } from "./course-types";
import { pickPassages, splitPassages, type Passage } from "./guide-passages";

/** Longest guide text kept. */
export const MAX_GUIDE_CHARS = 400_000;
/** Guide text sent to the AI per question, and per request. */
const PER_QUESTION_CHARS = 1500;
const PER_REQUEST_CHARS = 12_000;

type GuideDoc = { _id: string; courseId: string; unitId: string; kind: GuideKind; text: string; updatedAt: Date };

let indexReady: Promise<unknown> | undefined;

async function guides(): Promise<Collection<GuideDoc>> {
  const col = (await getDb()).collection<GuideDoc>("unitGuides");
  indexReady ??= col.createIndex({ courseId: 1, unitId: 1 }).catch((err) => {
    indexReady = undefined;
    throw err;
  });
  await indexReady;
  return col;
}

const docId = (courseId: string, unitId: string, kind: GuideKind) => `${courseId}:${unitId}:${kind}`;

/** Saves (or replaces) one guide's text. */
export async function saveGuide(courseId: string, unitId: string, kind: GuideKind, text: string) {
  const _id = docId(courseId, unitId, kind);
  await (await guides()).replaceOne(
    { _id },
    { courseId, unitId, kind, text: text.slice(0, MAX_GUIDE_CHARS), updatedAt: new Date() },
    { upsert: true },
  );
}

/** Removes the guides of a course, of one unit, or one guide of a unit. */
export async function deleteGuides(courseId: string, unitId?: string, kind?: GuideKind) {
  const filter: Partial<GuideDoc> = { courseId };
  if (unitId) filter.unitId = unitId;
  if (unitId && kind) filter.kind = kind;
  await (await guides()).deleteMany(filter);
}

/** All passages of a unit's guides, Trainer guide first. Empty when the unit has none. */
export async function loadGuidePassages(courseId: string, unitId: string): Promise<Passage[]> {
  const docs = await (await guides()).find({ courseId, unitId }).toArray();
  docs.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "trainer" ? -1 : 1));
  return docs.flatMap((d) => splitPassages(GUIDE_LABELS[d.kind], d.text));
}

/**
 * Guide passages for each question, within the per-question and per-request limits.
 * Questions with no matching passage are left out.
 */
export function guideReference(passages: Passage[], questions: { id: string; number: string; text: string }[]) {
  const out: { id: string; number: string; passages: Passage[] }[] = [];
  if (passages.length === 0) return out;
  let left = PER_REQUEST_CHARS;
  for (const q of questions) {
    const picked = pickPassages(passages, q, Math.min(PER_QUESTION_CHARS, left));
    if (picked.length === 0) continue;
    left -= picked.reduce((n, p) => n + p.text.length, 0);
    out.push({ id: q.id, number: q.number, passages: picked });
    if (left < 200) break;
  }
  return out;
}
