import { Suspense } from "react";
import { CoursesSkeleton } from "../components/skeletons";
import { connection } from "next/server";
import { listCourses } from "@/lib/store";
import { CoursesManager } from "../components/courses-manager";

export default function CoursesPage() {
  return (
    <Suspense fallback={<CoursesSkeleton />}>
      <CoursesLoader />
    </Suspense>
  );
}

async function CoursesLoader() {
  await connection(); // read the saved courses on every request
  return <CoursesManager initialCourses={await listCourses()} />;
}
