"use client";

import { useEffect, useRef, useState } from "react";
import { useTasks, type Task } from "@/lib/progress";

const STEP_MS = 12;

/** Floating panel listing every running save or processing step. */
export function ProgressPanel() {
  const tasks = useTasks();
  const ref = useRef<HTMLDivElement>(null);

  // Popups use <dialog>.showModal(), which draws them in the browser's top layer, above any z-index.
  // The panel is a popover so it joins that layer too; re-showing it moves it above whatever popup
  // opened since, so progress started from inside a popup stays visible.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.showPopover !== "function") return;
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
  }, [tasks]);

  if (!tasks.length) return null;
  return (
    <div
      ref={ref}
      popover="manual"
      className="pointer-events-none fixed inset-auto bottom-5 left-1/2 m-0 flex w-[min(440px,calc(100%-2rem))] -translate-x-1/2 flex-col gap-2 overflow-visible border-0 bg-transparent p-0"
    >
      {tasks.map((t) => (
        <ProgressRow key={t.id} task={t} />
      ))}
    </div>
  );
}

function ProgressRow({ task }: { task: Task }) {
  // The shown number climbs one step at a time towards the target, so every value 1..100 appears.
  const [shown, setShown] = useState(1);
  const goal = Math.floor(task.target);
  useEffect(() => {
    if (task.state === "failed" || shown >= goal) return;
    const t = setTimeout(() => setShown((v) => Math.min(goal, v + 1)), STEP_MS);
    return () => clearTimeout(t);
  }, [shown, goal, task.state]);

  const failed = task.state === "failed";
  const status = failed ? "Failed" : shown >= 100 ? "Done" : task.stage;
  return (
    <div
      role="progressbar"
      aria-label={task.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={shown}
      aria-valuetext={`${shown}% ${status}`}
      className="glass frost fade-in pointer-events-auto rounded-[22px] bg-popover px-4 py-3"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="truncate text-[14px] font-medium text-ink">{task.label}</p>
        <span className={`tnum text-[14px] font-semibold ${failed ? "text-negative" : "text-ink"}`}>{shown}%</span>
      </div>
      <p className={`text-[12px] ${failed ? "text-negative" : "text-ink-3"}`}>{status}</p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-raised">
        <div
          className={`h-full origin-left rounded-full ${failed ? "bg-negative" : "bg-accent"}`}
          style={{ transform: `scaleX(${shown / 100})` }}
        />
      </div>
    </div>
  );
}
