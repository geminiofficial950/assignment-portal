import { handleError, readJson, requiredText, sameCode } from "@/lib/api";
import { COURSE_LIMITS } from "@/lib/course-types";
import { listCourses, newId, StoreError, updateCourse } from "@/lib/store";

type Ctx = { params: Promise<{ courseId: string }> };

/** Add units: { units: [{ code, title }] } (one or many, e.g. from a pasted list). */
export async function POST(request: Request, ctx: Ctx) {
  try {
    const { courseId } = await ctx.params;
    const body = await readJson(request);
    const list = Array.isArray(body.units) ? body.units : [];
    if (list.length === 0) throw new StoreError("Add at least one unit.", 400);

    const units = list.map((u) => {
      const rec = (u && typeof u === "object" ? u : {}) as Record<string, unknown>;
      return {
        code: requiredText(rec.code, "Unit code", COURSE_LIMITS.code),
        title: requiredText(rec.title, "Unit title", COURSE_LIMITS.unitTitle),
      };
    });

    await updateCourse(courseId, (course) => {
      if (course.units.length + units.length > COURSE_LIMITS.unitsPerCourse) {
        throw new StoreError(`A course can have at most ${COURSE_LIMITS.unitsPerCourse} units.`, 400);
      }
      for (const unit of units) {
        if (course.units.some((u) => sameCode(u.code, unit.code))) {
          throw new StoreError(`Unit ${unit.code} is already in this course.`, 409);
        }
        course.units.push({ id: newId(), ...unit, assessment: null, answers: {} });
      }
    });
    return Response.json({ courses: await listCourses() }, { status: 201 });
  } catch (err) {
    return handleError(err, "Could not add the units.");
  }
}
