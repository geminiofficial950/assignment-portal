import { handleError, jsonError } from "@/lib/api";
import { scanAssessment } from "@/lib/scan";
import { assertUnitExists, deleteFiles, findUnit, listCourses, saveFile, updateCourse } from "@/lib/store";

// Scanning calls the AI, which can be slow on free models.
export const maxDuration = 300;

type Ctx = { params: Promise<{ courseId: string; unitId: string }> };

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
};

/** Upload (or replace) a unit's assessment. It is scanned once here and the result is saved. */
export async function POST(request: Request, ctx: Ctx) {
  try {
    const { courseId, unitId } = await ctx.params;
    // Fail fast if the unit does not exist, before spending an AI call.
    await assertUnitExists(courseId, unitId);

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return jsonError("No file was uploaded.", 400);

    const scan = await scanAssessment(file);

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

    return Response.json({ courses: await listCourses() });
  } catch (err) {
    return handleError(err, "Could not upload the assessment.");
  }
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
