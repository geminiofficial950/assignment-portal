import { Suspense } from "react";
import { connection } from "next/server";
import { listCourses } from "@/lib/store";
import { WriteWorkspace } from "./components/write/workspace";

export default function Home() {
  return (
    <Suspense fallback={<p className="p-8 text-[14px] text-ink-3">Loading courses</p>}>
      <WriteLoader />
    </Suspense>
  );
}

async function WriteLoader() {
  await connection(); // read the saved courses on every request
  return <WriteWorkspace initialCourses={await listCourses()} />;
}
