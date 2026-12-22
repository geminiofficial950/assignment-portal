import { handleError, readJson, requiredText, sameCode } from "@/lib/api";
import { COURSE_LIMITS } from "@/lib/course-types";
import { deleteGuides } from "@/lib/guides";
import { deleteFiles, findUnit, listCourses, StoreError, updateCourse } from "@/lib/store";

type Ctx = { params: Promise<{ courseId: string; unitId: string }> };

/** Rename a unit: { code?, title? } */
export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { courseId, unitId } = await ctx.params;
    const body = await readJson(request);
    const code = body.code !== undefined ? requiredText(body.code, "Unit code", COURSE_LIMITS.code) : undefined;
    const title =
      body.title !== undefined ? requiredText(body.title, "Unit title", COURSE_LIMITS.unitTitle) : undefined;
    await updateCourse(courseId, (course) => {
      const unit = findUnit(course, unitId);
      if (code) {
        if (course.units.some((u) => u.id !== unitId && sameCode(u.code, code))) {
          throw new StoreError(`Unit ${code} is already in this course.`, 409);
        }
        unit.code = code;
      }
      if (title) unit.title = title;
    });
    return Response.json({ courses: await listCourses() });
  } catch (err) {
    return handleError(err, "Could not update the unit.");
  }
}

/** Delete a unit and its uploaded assessment. */
export async function DELETE(_request: Request, ctx: Ctx) {
  try {
    const { courseId, unitId } = await ctx.params;
    const file = await updateCourse(courseId, (course) => {
      const unit = findUnit(course, unitId);
      course.units = course.units.filter((u) => u.id !== unitId);
      return unit.assessment?.storedFile;
    });
    await Promise.all([deleteFiles([file]), deleteGuides(courseId, unitId)]);
    return Response.json({ courses: await listCourses() });
  } catch (err) {
    return handleError(err, "Could not delete the unit.");
  }
}
