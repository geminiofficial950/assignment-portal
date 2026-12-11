import { handleError, readJson } from "@/lib/api";
import { findUnit, StoreError, updateCourse } from "@/lib/store";
import { LIMITS } from "@/lib/types";

type Ctx = { params: Promise<{ courseId: string; unitId: string }> };

/** Save this unit's answers: { answers: { [questionId]: text } }. Replaces the saved set. */
export async function PUT(request: Request, ctx: Ctx) {
  try {
    const { courseId, unitId } = await ctx.params;
    const body = await readJson(request);
    const raw = body.answers && typeof body.answers === "object" ? (body.answers as Record<string, unknown>) : null;
    if (!raw) throw new StoreError("Send answers.", 400);

    await updateCourse(courseId, (course) => {
      const unit = findUnit(course, unitId);
      const ids = new Set((unit.assessment?.questions ?? []).map((q) => q.id));
      const answers: Record<string, string> = {};
      for (const [id, value] of Object.entries(raw)) {
        // Only keep answers for questions this unit actually has.
        if (!ids.has(id) || typeof value !== "string" || !value.trim()) continue;
        answers[id] = value.slice(0, LIMITS.answerChars);
      }
      unit.answers = answers;
    });
    return Response.json({ ok: true });
  } catch (err) {
    return handleError(err, "Could not save the answers.");
  }
}
