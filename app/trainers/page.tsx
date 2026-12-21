import { Suspense } from "react";
import { connection } from "next/server";
import { CoursesSkeleton } from "../components/skeletons";
import { listCourses } from "@/lib/store";
import { listTrainers } from "@/lib/trainers";
import { isTrainerField, type AskedTrainerField } from "@/lib/trainer-types";
import { TrainersManager } from "../components/trainers-manager";

export default function TrainersPage() {
  return (
    <Suspense fallback={<CoursesSkeleton label="Loading trainers" />}>
      <TrainersLoader />
    </Suspense>
  );
}

async function TrainersLoader() {
  await connection(); // read the saved trainers on every request
  const [trainers, courses] = await Promise.all([listTrainers(), listCourses()]);
  // Every trainer detail the uploaded assessments ask for, so missing ones can be shown on each trainer.
  const asked = new Map<string, AskedTrainerField>();
  for (const c of courses)
    for (const u of c.units)
      for (const f of u.assessment?.fields ?? []) {
        if (!isTrainerField(f)) continue;
        const key = f.label.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        const entry = asked.get(key) ?? { label: f.label, units: [] };
        if (!entry.units.includes(u.code)) entry.units.push(u.code);
        asked.set(key, entry);
      }
  return <TrainersManager initialTrainers={trainers} asked={[...asked.values()]} />;
}
