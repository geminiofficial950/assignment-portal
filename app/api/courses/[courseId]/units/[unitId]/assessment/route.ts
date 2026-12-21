import { handleError, jsonError, readJson } from "@/lib/api";
import { checkUploadId, takeUpload } from "@/lib/uploads";
import { LIMITS } from "@/lib/types";
import { OpenRouterError } from "@/lib/openrouter";
import { scanAssessment } from "@/lib/scan";
import {
  assertUnitExists,
  deleteFiles,
  findUnit,
  listCourses,
  saveFile,
  StoreError,
  updateCourse,
} from "@/lib/store";

// Scanning calls the AI, which can be slow on free models.
export const maxDuration = 300;

type Ctx = { params: Promise<{ courseId: string; unitId: string }> };

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
};

/**
 * Upload (or replace) a unit's assessment. It is scanned once here and the result is saved.
 *
 * The response is a stream of JSON lines, so the page can show progress while it works:
 *   {"stage":"reading"}  {"stage":"scanning","chars":…,"attempt":1}  {"stage":"saving"}
 * and finally {"done":true,"courses":[…]} or {"error":"…"}.
 * Problems found before the work starts (no file, unknown unit) come back as a normal JSON error.
 */
export async function POST(request: Request, ctx: Ctx) {
  let courseId: string, unitId: string, file: File;
  try {
    ({ courseId, unitId } = await ctx.params);
    // Fail fast if the unit does not exist, before spending an AI call.
    await assertUnitExists(courseId, unitId);
    if (request.headers.get("content-type")?.includes("application/json")) {
      // A file sent in parts to /api/uploads: { uploadId, parts, fileName }.
      const body = await readJson(request);
      const fileName = typeof body.fileName === "string" ? body.fileName.trim().slice(0, 200) : "";
      if (!fileName) return jsonError("The file name is missing.", 400);
      file = await takeUpload(checkUploadId(body.uploadId), Number(body.parts), fileName);
    } else {
      const form = await request.formData().catch(() => null);
      const value = form?.get("file");
      if (!(value instanceof File)) return jsonError("No file was uploaded.", 400);
      file = value;
    }
  } catch (err) {
    return handleError(err, "Could not upload the assessment.");
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: object) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      try {
        const scan = await scanAssessment(file, send);
        send({ stage: "saving" });

        const ext = file.name.toLowerCase().split(".").pop() ?? "";
        const storedFile = await saveFile(
          file.name.slice(0, 200),
          Buffer.from(await file.arrayBuffer()),
          CONTENT_TYPES[ext] ?? "application/octet-stream",
        );

        let oldFile: string | undefined;
        try {
          oldFile = await updateCourse(courseId, (course) => {
            const unit = findUnit(course, unitId);
            const previous = unit.assessment?.storedFile;
            unit.assessment = {
              fileName: file.name.slice(0, 200),
              uploadedAt: new Date().toISOString(),
              title: scan.title,
              summary: scan.summary,
              fields: scan.fields,
              questions: scan.questions,
              chars: scan.documentText.length,
              truncated: scan.truncated,
              documentText: scan.documentText,
              storedFile,
            };
            unit.answers = {}; // question ids belong to the old scan
            return previous;
          });
        } catch (err) {
          await deleteFiles([storedFile]); // don't leave an orphaned file behind
          throw err;
        }
        await deleteFiles([oldFile]);

        send({ done: true, courses: await listCourses() });
      } catch (err) {
        const known = err instanceof StoreError || err instanceof OpenRouterError;
        if (!known) console.error("Could not upload the assessment.", err);
        send({ error: known ? err.message : "Could not upload the assessment." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no", // don't let proxies hold the lines back
    },
  });
}

/** Remove a unit's assessment. */
export async function DELETE(_request: Request, ctx: Ctx) {
  try {
    const { courseId, unitId } = await ctx.params;
    const file = await updateCourse(courseId, (course) => {
      const unit = findUnit(course, unitId);
      const stored = unit.assessment?.storedFile;
      unit.assessment = null;
      unit.answers = {};
      return stored;
    });
    await deleteFiles([file]);
    return Response.json({ courses: await listCourses() });
  } catch (err) {
    return handleError(err, "Could not remove the assessment.");
  }
}

/**
 * Change the student details a unit asks for: { fields: ["Student Name", "Student ID", …] }.
 * Fields the scan found keep their ids; new ones get one made from their name.
 */
export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { courseId, unitId } = await ctx.params;
    const body = (await request.json().catch(() => null)) as { fields?: unknown } | null;
    const raw = Array.isArray(body?.fields) ? body.fields : null;
    if (!raw) return jsonError("Send the list of fields.", 400);

    const labels: string[] = [];
    for (const item of raw) {
      const label = typeof item === "string" ? item.replace(/\s+/g, " ").trim().slice(0, 60) : "";
      if (label && !labels.some((l) => l.toLowerCase() === label.toLowerCase())) labels.push(label);
    }
    if (labels.length === 0) return jsonError("Keep at least one field.", 400);
    if (labels.length > LIMITS.fields) return jsonError(`A unit can have at most ${LIMITS.fields} fields.`, 400);

    await updateCourse(courseId, (course) => {
      const unit = findUnit(course, unitId);
      if (!unit.assessment) throw new StoreError("Upload an assessment for this unit first.", 400);
      const existing = unit.assessment.fields;
      const used = new Set<string>();
      unit.assessment.fields = labels.map((label) => {
        const same = existing.find((f) => f.label.toLowerCase() === label.toLowerCase());
        let id = same?.id ?? (label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "field");
        while (used.has(id)) id = `${id}_2`;
        used.add(id);
        // A kept field keeps where it was found; one added by hand has no source.
        return { id, label, hint: same?.hint, owner: same?.owner, section: same?.section, source: same?.source, kind: same?.kind, options: same?.options };
      });
    });
    return Response.json({ courses: await listCourses() });
  } catch (err) {
    return handleError(err, "Could not save the fields.");
  }
}
