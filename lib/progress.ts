"use client";

// Progress for saving and server processing, shown in the floating panel (see progress-panel.tsx).
// While the server works, the bar eases towards 95% and completes when the server answers.
// The panel shows each integer from 1 to 100 in turn.
import { useSyncExternalStore } from "react";

export type Task = { id: number; label: string; stage: string; target: number; state: "running" | "done" | "failed" };

let tasks: Task[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const NONE: Task[] = [];

/** How long a finished or failed task stays on screen, long enough for the count to reach 100. */
export const LINGER_MS = 1600;
/** While waiting on the server, the bar eases towards this value and never reaches 100 by itself. */
export const WAIT_CAP = 95;

function patch(id: number, p: Partial<Task>) {
  tasks = tasks.map((t) => (t.id === id ? { ...t, ...p } : t));
  emit();
}

export function startTask(label: string, stage: string) {
  const id = ++nextId;
  tasks = [...tasks, { id, label, stage, target: 1, state: "running" }];
  emit();
  let easing: ReturnType<typeof setInterval> | undefined;
  const get = () => tasks.find((t) => t.id === id);
  const stopEasing = () => { if (easing) clearInterval(easing); easing = undefined; };
  const close = (state: "done" | "failed") => {
    stopEasing();
    patch(id, state === "done" ? { state, target: 100 } : { state });
    setTimeout(() => { tasks = tasks.filter((t) => t.id !== id); emit(); }, LINGER_MS);
  };
  return {
    id,
    /** Raise the target (it never goes backwards) and optionally rename the stage. */
    set(target: number, stage?: string) {
      const t = get();
      if (!t || t.state !== "running") return;
      patch(id, { target: Math.min(WAIT_CAP, Math.max(t.target, Math.round(target))), ...(stage ? { stage } : {}) });
    },
    /** Ease from the current value towards WAIT_CAP while the server is working. */
    wait(stage?: string) {
      if (stage) this.set(get()?.target ?? 1, stage);
      if (easing) return;
      easing = setInterval(() => {
        const t = get();
        if (!t || t.state !== "running" || t.target >= WAIT_CAP) return stopEasing();
        const next = t.target + Math.max(0.3, (WAIT_CAP - t.target) * 0.05);
        patch(id, { target: Math.min(WAIT_CAP, next) });
      }, 150);
    },
    done: () => close("done"),
    fail: () => close("failed"),
  };
}

export const getTasks = () => tasks;

export function useTasks() {
  return useSyncExternalStore(subscribe, () => tasks, () => NONE);
}
