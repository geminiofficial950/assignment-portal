import { handleError, readJson, requiredText } from "@/lib/api";
import { COURSE_LIMITS } from "@/lib/course-types";
import { createCourse, listCourses } from "@/lib/store";

export async function GET() {
  try {
    return Response.json({ courses: await listCourses() });
  } catch (err) {
    return handleError(err, "Could not load courses.");
  }
}

/** Create a course: { code, name } */
export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const code = requiredText(body.code, "Course code", COURSE_LIMITS.code);
    const name = requiredText(body.name, "Course name", COURSE_LIMITS.name);
    const id = await createCourse(code, name);
    return Response.json({ id, courses: await listCourses() }, { status: 201 });
  } catch (err) {
    return handleError(err, "Could not create the course.");
  }
}
