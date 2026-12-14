import { Suspense } from "react";
import { WriteSkeleton } from "./components/skeletons";
import { connection } from "next/server";
import { listCourses } from "@/lib/store";
import { WriteWorkspace } from "./components/write/workspace";

export default function Home() {
  return (
    <Suspense fallback={<WriteSkeleton />}>
      <WriteLoader />
    </Suspense>
  );
}

async function WriteLoader() {
  await connection(); // read the saved courses on every request
  return <WriteWorkspace initialCourses={await listCourses()} />;
}
