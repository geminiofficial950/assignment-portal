// One-time import: copies courses from data/courses.json (the old local storage) into MongoDB,
// and the uploaded files from data/uploads into GridFS. Courses already in MongoDB (same id or
// same code) are skipped, so running it twice is safe.
//
// Run: node --env-file=.env scripts/import-json-to-mongo.mjs
import { readFile } from "node:fs/promises";
import path from "node:path";
import { GridFSBucket, MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set. Run with: node --env-file=.env scripts/import-json-to-mongo.mjs");
  process.exit(1);
}

const dataDir = path.join(process.cwd(), "data");
const store = JSON.parse(await readFile(path.join(dataDir, "courses.json"), "utf8"));
// Same rule as lib/db.ts: this app's own database, not the one named in the URI.
const dbName = process.env.MONGODB_DB || "assessment_writer";

const client = await new MongoClient(uri).connect();
try {
  const db = client.db(dbName);
  const courses = db.collection("courses");
  await courses.createIndex({ codeLower: 1 }, { unique: true });
  const bucket = new GridFSBucket(db, { bucketName: "assessmentFiles" });

  for (const course of store.courses ?? []) {
    const exists = await courses.findOne({ $or: [{ _id: course.id }, { codeLower: course.code.toLowerCase() }] });
    if (exists) {
      console.log(`skip ${course.code}: already in MongoDB`);
      continue;
    }
    for (const unit of course.units) {
      const a = unit.assessment;
      if (!a?.storedFile) continue;
      try {
        const bytes = await readFile(path.join(dataDir, "uploads", path.basename(a.storedFile)));
        const upload = bucket.openUploadStream(a.fileName, { metadata: { contentType: "application/octet-stream" } });
        await new Promise((resolve, reject) => {
          upload.once("finish", resolve);
          upload.once("error", reject);
          upload.end(bytes);
        });
        a.storedFile = upload.id.toString();
      } catch {
        console.log(`  ${unit.code}: original file not found, keeping the scanned text only`);
        a.storedFile = "";
      }
    }
    await courses.insertOne({ ...course, _id: course.id, codeLower: course.code.toLowerCase(), version: 0 });
    console.log(`imported ${course.code} (${course.units.length} units)`);
  }
  console.log(`done, database "${dbName}"`);
} finally {
  await client.close();
}
