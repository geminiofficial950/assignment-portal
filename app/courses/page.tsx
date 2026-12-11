import { Suspense } from "react";
import { connection } from "next/server";
import { listCourses } from "@/lib/store";
import { CoursesManager } from "../components/courses-manager";

export default function CoursesPage() {
  return (
    <Suspense fallback={<p className="p-8 text-[14px] text-ink-3">Loading courses</p>}>
      <CoursesLoader />
    </Suspense>
  );
}

async function CoursesLoader() {
  await connection(); // read the saved courses on every request
  return <CoursesManager initialCourses={await listCourses()} />;
}
