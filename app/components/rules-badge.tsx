"use client";

import { useEffect, useState } from "react";
import type { RulesArea } from "@/lib/state-laws";

/** Sent by the Rules page after a change, so the menu counts again. */
export const RULES_CHANGED = "rules-changed";
/** Sent after a background check, so an open Rules page shows what it found. */
export const RULES_CHECKED = "rules-checked";

type Status = { updates: number; due: RulesArea[] };

async function ask(url: string, method: "GET" | "POST" = "GET"): Promise<Status | null> {
  try {
    const res = await fetch(url, { method });
    return res.ok ? ((await res.json()) as Status) : null;
  } catch {
    return null; // the badge is only a hint: no error is shown for it
  }
}

/**
 * How many laws have an update waiting. When the weekly check of the official websites is due it is
 * run in the background, one state after another. No AI is used.
 */
export function useRulesUpdates(): number {
  const [updates, setUpdates] = useState(0);
  useEffect(() => {
    let live = true;
    const show = (s: Status | null) => {
      if (live && s) setUpdates(s.updates);
    };
    const recount = () => void ask("/api/rules/status").then(show);
    window.addEventListener(RULES_CHANGED, recount);
    void (async () => {
      const status = await ask("/api/rules/status");
      show(status);
      for (const area of status?.due ?? []) {
        if (!live) return;
        show(await ask(`/api/rules/${area}/check`, "POST"));
        window.dispatchEvent(new Event(RULES_CHECKED));
      }
    })();
    return () => {
      live = false;
      window.removeEventListener(RULES_CHANGED, recount);
    };
  }, []);
  return updates;
}
