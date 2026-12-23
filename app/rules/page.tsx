import { Suspense } from "react";
import { connection } from "next/server";
import { listRules } from "@/lib/rules";
import { RulesManager } from "../components/rules-manager";
import { CoursesSkeleton } from "../components/skeletons";

export default function RulesPage() {
  return (
    <Suspense fallback={<CoursesSkeleton label="Loading rules and regulations" />}>
      <RulesLoader />
    </Suspense>
  );
}

async function RulesLoader() {
  await connection(); // read the saved rules on every request
  return <RulesManager initialRules={await listRules()} />;
}
