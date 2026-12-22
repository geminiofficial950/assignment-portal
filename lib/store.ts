// Server-only. Courses, units, scanned assessments and saved answers, stored in MongoDB.
//
// One document per course (units embedded). Changes go through `updateCourse`, which uses a
// version number so two changes to the same course at once never overwrite each other.
// Uploaded PDF/DOCX files are kept in MongoDB GridFS (bucket "assessmentFiles"), so nothing
// is written to the server's disk; that works on Vercel, where the disk is read-only.
import { randomUUID } from "node:crypto";
import { GridFSBucket, MongoServerError, ObjectId, type Collection } from "mongodb";
import { getDb } from "./db";
import type { AssessmentInfo, CourseInfo, UnitInfo } from "./course-types";

/** What is saved for a unit's assessment: the client view plus the text the AI needs. */
export type StoredAssessment = AssessmentInfo & { documentText: string; storedFile: string };
export type StoredUnit = Omit<UnitInfo, "assessment"> & { assessment: StoredAssessment | null };
export type StoredCourse = Omit<CourseInfo, "units"> & { units: StoredUnit[] };
type CourseDoc = StoredCourse & { _id: string; codeLower: string; version: number };

export class StoreError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let indexesReady: Promise<unknown> | undefined;

async function courses(): Promise<Collection<CourseDoc>> {
  const col = (await getDb()).collection<CourseDoc>("courses");
  indexesReady ??= col.createIndex({ codeLower: 1 }, { unique: true }).catch((err) => {
    indexesReady = undefined;
    throw err;
  });
  await indexesReady;
  return col;
}

async function files() {
  return new GridFSBucket(await getDb(), { bucketName: "assessmentFiles" });
}

const isDuplicate = (err: unknown) => err instanceof MongoServerError && err.code === 11000;

function toInfo(doc: StoredCourse): CourseInfo {
  return {
    id: doc.id,
    code: doc.code,
    name: doc.name,
    createdAt: doc.createdAt,
    units: (doc.units ?? []).map((u) => ({
      id: u.id,
      code: u.code,
      title: u.title,
      answers: u.answers ?? {},
      answersSavedAt: u.answersSavedAt,
      guides: u.guides,
      assessment: u.assessment ? stripAssessment(u.assessment) : null,
    })),
  };
}

function stripAssessment(a: Partial<StoredAssessment> & AssessmentInfo): AssessmentInfo {
  const { documentText: _text, storedFile: _file, ...info } = a;
  void _text;
  void _file;
  return info;
}

export async function listCourses(): Promise<CourseInfo[]> {
  const docs = await (await courses())
    .find({}, { projection: { "units.assessment.documentText": 0 } })
    .sort({ codeLower: 1 })
    .toArray();
  return docs.map(toInfo);
}

/** Full assessment (with document text) for one unit, for the AI routes. */
export async function getAssessment(courseId: string, unitId: string): Promise<StoredAssessment> {
  const doc = await (await courses()).findOne({ _id: courseId });
  if (!doc) throw new StoreError("Course not found.", 404);
  const unit = findUnit(doc, unitId);
  if (!unit.assessment) throw new StoreError(`Unit ${unit.code} has no assessment uploaded.`, 404);
  return unit.assessment;
}

export async function createCourse(code: string, name: string): Promise<string> {
  const id = randomUUID();
  try {
    await (await courses()).insertOne({
      _id: id,
      id,
      code,
      codeLower: code.toLowerCase(),
      name,
      createdAt: new Date().toISOString(),
      units: [],
      version: 0,
    });
  } catch (err) {
    if (isDuplicate(err)) throw new StoreError(`A course with code ${code} already exists.`, 409);
    throw err;
  }
  return id;
}

/**
 * Loads one course, applies `change` to it, and saves it. If someone else saved the same course
 * in between, it reloads and tries again, so no change is lost.
 */
export async function updateCourse<T>(courseId: string, change: (course: StoredCourse) => T): Promise<T> {
  const col = await courses();
  for (let attempt = 0; attempt < 5; attempt++) {
    const doc = await col.findOne({ _id: courseId });
    if (!doc) throw new StoreError("Course not found.", 404);
    const { _id, version, codeLower: _lower, ...course } = doc;
    void _lower;
    const result = change(course);
    try {
      const saved = await col.replaceOne(
        { _id, version },
        { ...course, codeLower: course.code.toLowerCase(), version: version + 1 },
      );
      if (saved.matchedCount === 1) return result;
    } catch (err) {
      if (isDuplicate(err)) throw new StoreError(`A course with code ${course.code} already exists.`, 409);
      throw err;
    }
  }
  throw new StoreError("The course is being changed by someone else. Try again.", 409);
}

/** Deletes a course and returns it, so its uploaded files can be removed. */
export async function deleteCourse(courseId: string): Promise<StoredCourse> {
  const doc = await (await courses()).findOneAndDelete({ _id: courseId });
  if (!doc) throw new StoreError("Course not found.", 404);
  return doc;
}

/** Throws a 404 StoreError unless the course and unit exist. */
export async function assertUnitExists(courseId: string, unitId: string) {
  const doc = await (await courses()).findOne({ _id: courseId }, { projection: { "units.id": 1 } });
  if (!doc) throw new StoreError("Course not found.", 404);
  if (!doc.units.some((u) => u.id === unitId)) throw new StoreError("Unit not found.", 404);
}

export function findUnit(course: StoredCourse, unitId: string): StoredUnit {
  const unit = course.units.find((u) => u.id === unitId);
  if (!unit) throw new StoreError("Unit not found.", 404);
  return unit;
}

export function newId() {
  return randomUUID();
}

/** Saves an uploaded file in GridFS and returns its id. */
export async function saveFile(fileName: string, bytes: Buffer, contentType: string): Promise<string> {
  const bucket = await files();
  const upload = bucket.openUploadStream(fileName, { metadata: { contentType } });
  await new Promise<void>((resolve, reject) => {
    upload.once("finish", () => resolve());
    upload.once("error", reject);
    upload.end(bytes);
  });
  return upload.id.toString();
}

/** Bytes [start, start + length) of a file saved by `saveFile`, and the file's whole size. */
export async function readFilePart(id: string, start: number, length: number): Promise<{ bytes: Buffer; size: number }> {
  if (!ObjectId.isValid(id)) throw new StoreError("The assessment file is missing. Upload it again.", 404);
  const bucket = await files();
  const _id = new ObjectId(id);
  const info = await bucket.find({ _id }).next();
  if (!info) throw new StoreError("The assessment file is missing. Upload it again.", 404);
  const size = info.length;
  if (start >= size) return { bytes: Buffer.alloc(0), size };
  const chunks: Buffer[] = [];
  for await (const chunk of bucket.openDownloadStream(_id, { start, end: Math.min(size, start + length) })) chunks.push(chunk as Buffer);
  return { bytes: Buffer.concat(chunks), size };
}

/** Removes files saved by `saveFile`. Missing files are ignored. */
export async function deleteFiles(ids: (string | undefined)[]) {
  const bucket = await files();
  await Promise.all(
    ids
      .filter((id): id is string => Boolean(id) && ObjectId.isValid(id!))
      .map((id) => bucket.delete(new ObjectId(id)).catch(() => undefined)),
  );
}
