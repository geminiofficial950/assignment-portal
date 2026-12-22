import { handleError, readJson, requiredText } from "@/lib/api";
import { COURSE_LIMITS } from "@/lib/course-types";
import { deleteGuides } from "@/lib/guides";
import { deleteCourse, deleteFiles, listCourses, updateCourse } from "@/lib/store";

type Ctx = { params: Promise<{ courseId: string }> };

/** Rename a course: { code?, name? } */
export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { courseId } = await ctx.params;
    const body = await readJson(request);
    const code = body.code !== undefined ? requiredText(body.code, "Course code", COURSE_LIMITS.code) : undefined;
    const name = body.name !== undefined ? requiredText(body.name, "Course name", COURSE_LIMITS.name) : undefined;
    // A duplicate code is refused by the database's unique index.
    await updateCourse(courseId, (course) => {
      if (code) course.code = code;
      if (name) course.name = name;
    });
    return Response.json({ courses: await listCourses() });
  } catch (err) {
    return handleError(err, "Could not update the course.");
  }
}

/** Delete a course, its units and their uploaded files. */
export async function DELETE(_request: Request, ctx: Ctx) {
  try {
    const { courseId } = await ctx.params;
    const course = await deleteCourse(courseId);
    await Promise.all([deleteFiles(course.units.map((u) => u.assessment?.storedFile)), deleteGuides(courseId)]);
    return Response.json({ courses: await listCourses() });
  } catch (err) {
    return handleError(err, "Could not delete the course.");
  }
}
