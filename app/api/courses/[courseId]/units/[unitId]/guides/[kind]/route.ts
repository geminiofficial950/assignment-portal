import { handleError, jsonError, readJson } from "@/lib/api";
import { GUIDE_KINDS, GUIDE_LABELS, MAX_UPLOAD_MB, type GuideKind } from "@/lib/course-types";
import { detectKind, extractDocumentText, MAX_UPLOAD_BYTES } from "@/lib/extract";
import { deleteGuides, MAX_GUIDE_CHARS, saveGuide } from "@/lib/guides";
import { assertUnitExists, findUnit, listCourses, StoreError, updateCourse } from "@/lib/store";
import { checkUploadId, takeUpload } from "@/lib/uploads";

// Reading a large Word or PDF file can take a while.
export const maxDuration = 300;

type Ctx = { params: Promise<{ courseId: string; unitId: string; kind: string }> };

function guideKind(value: string): GuideKind {
  if (!(GUIDE_KINDS as readonly string[]).includes(value)) throw new StoreError("Unknown guide.", 404);
  return value as GuideKind;
}

/**
 * Upload (or replace) a unit's Trainer or Assessment guide. Only its text is kept.
 * Same request forms as the assessment upload: a form with the file, or { uploadId, parts, fileName }
 * for a file sent in parts to /api/uploads (Vercel refuses bodies over 4.5 MB).
 * The response is JSON lines: {"stage":"reading"} {"stage":"saving"} then {"done":true,"courses":[…]} or {"error":"…"}.
 */
export async function POST(request: Request, ctx: Ctx) {
  let courseId: string, unitId: string, kind: GuideKind, file: File;
  try {
    const params = await ctx.params;
    ({ courseId, unitId } = params);
    kind = guideKind(params.kind);
    await assertUnitExists(courseId, unitId);
    if (request.headers.get("content-type")?.includes("application/json")) {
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
    if (file.size === 0) return jsonError("The file is empty.", 400);
    if (file.size > MAX_UPLOAD_BYTES) return jsonError(`The file is larger than ${MAX_UPLOAD_MB} MB.`, 413);
    if (!detectKind(file.name)) return jsonError("Upload a DOCX, PDF or TXT file.", 415);
  } catch (err) {
    return handleError(err, "Could not upload the guide.");
  }

  const label = GUIDE_LABELS[kind];
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: object) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      try {
        send({ stage: "reading" });
        let text: string;
        try {
          text = await extractDocumentText(file, detectKind(file.name)!);
        } catch {
          throw new StoreError(`Could not read this ${label.toLowerCase()}. Save it again as DOCX or PDF and upload it.`, 400);
        }
        if (text.length < 20) {
          throw new StoreError(`No text could be read from this ${label.toLowerCase()}. If it is scanned pages, save it with text (not images).`, 400);
        }
        send({ stage: "saving" });
        await saveGuide(courseId, unitId, kind, text);
        await updateCourse(courseId, (course) => {
          const unit = findUnit(course, unitId);
          unit.guides = {
            ...unit.guides,
            [kind]: { fileName: file.name.slice(0, 200), uploadedAt: new Date().toISOString(), chars: Math.min(text.length, MAX_GUIDE_CHARS) },
          };
        });
        send({ done: true, courses: await listCourses() });
      } catch (err) {
        if (!(err instanceof StoreError)) console.error("Could not upload the guide.", err);
        send({ error: err instanceof StoreError ? err.message : "Could not upload the guide." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}

/** Remove a unit's Trainer or Assessment guide. */
export async function DELETE(_request: Request, ctx: Ctx) {
  try {
    const params = await ctx.params;
    const kind = guideKind(params.kind);
    await updateCourse(params.courseId, (course) => {
      const unit = findUnit(course, params.unitId);
      if (unit.guides) delete unit.guides[kind];
    });
    await deleteGuides(params.courseId, params.unitId, kind);
    return Response.json({ courses: await listCourses() });
  } catch (err) {
    return handleError(err, "Could not remove the guide.");
  }
}
