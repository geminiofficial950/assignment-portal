"use client";

import { useState } from "react";
import type { Signatures } from "@/lib/markdown";
import { Paper } from "../paper";
import { DownloadIcon } from "../icons";
import { btnPrimarySmall, btnSecondary } from "../ui";

type Section = { heading: string; body: string };

/** Splits a copy into its fixed top (title, student details, signature) and its question sections. */
function splitCopy(markdown: string): { head: string; sections: Section[] } {
  const lines = markdown.split("\n");
  const first = lines.findIndex((l) => l.startsWith("## "));
  if (first === -1) return { head: markdown, sections: [] };
  const head = lines.slice(0, first).join("\n").trim();
  const sections: Section[] = [];
  for (const line of lines.slice(first)) {
    if (line.startsWith("## ")) sections.push({ heading: line.slice(3).trim(), body: "" });
    else sections[sections.length - 1].body += `${line}\n`;
  }
  return { head, sections: sections.map((s) => ({ ...s, body: s.body.trim() })) };
}

function joinCopy(head: string, sections: Section[]): string {
  return [head, ...sections.map((s) => `## ${s.heading}\n\n${s.body.trim()}`)].join("\n\n").trim();
}

/**
 * A copy you can edit before downloading: the answers are editable, the title, details and signature stay fixed.
 * "Save" keeps the edits for every later download; "Save and download" also downloads this copy.
 */
export function CopyEditor({
  content,
  signatures,
  footer,
  onSave,
  onDownload,
  onDirtyChange,
}: {
  content: string;
  signatures?: Signatures;
  /** Fixed closing section (the trainer's details), shown after the answers and not editable. */
  footer?: string;
  onSave: (content: string) => void;
  onDownload: (content: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [{ head, sections: original }] = useState(() => splitCopy(content));
  const [sections, setSections] = useState(original);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const current = joinCopy(head, sections);
  // Compared with the last saved text, or the copy as it was written.
  const dirty = current !== (savedAt ?? joinCopy(head, original));

  function update(i: number, body: string) {
    setSections((prev) => prev.map((s, j) => (j === i ? { ...s, body } : s)));
    onDirtyChange(true);
  }

  function save() {
    onSave(current);
    setSavedAt(current);
    onDirtyChange(false);
  }

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-6 -mt-6 mb-6 flex flex-wrap items-center gap-2 border-b border-line bg-white/80 px-6 py-3 backdrop-blur-xl">
        <span className="min-w-0 flex-1 text-[14px] text-ink-3">
          {dirty ? "Unsaved changes" : savedAt ? "Saved. Downloads use this version." : "Click any answer to edit it."}
        </span>
        <button type="button" className={btnSecondary} disabled={!dirty} onClick={save}>
          Save
        </button>
        <button
          type="button"
          className={btnPrimarySmall}
          onClick={() => {
            save();
            onDownload(current);
          }}
        >
          <DownloadIcon />
          Save and download
        </button>
      </div>

      {/* Title, student details and signature: shown as they are, not editable. */}
      <Paper markdown={head} signatures={signatures} />

      <div className="mx-auto mt-4 w-full max-w-[720px] space-y-6 rounded-[18px] border border-hairline bg-sheet px-8 py-8 sm:px-12">
        {sections.length === 0 && <p className="text-[14px] text-ink-3">This copy has no separate answers to edit.</p>}
        {sections.map((s, i) => (
          <section key={i}>
            <h3 className="mb-2 text-[21px] font-semibold leading-[1.19]">{s.heading}</h3>
            <textarea
              aria-label={`Answer: ${s.heading}`}
              value={s.body}
              onChange={(e) => update(i, e.target.value)}
              placeholder="No answer"
              className="block min-h-[3lh] w-full resize-none rounded-[11px] border border-transparent bg-transparent px-3 py-2 text-[17px] leading-[1.47] text-ink [field-sizing:content] placeholder:text-ink-3 transition-colors hover:bg-black/[0.03] focus:border-accent-hover focus:bg-white focus:outline-none"
            />
          </section>
        ))}
      </div>
      {footer && (
        <div className="mt-4">
          <Paper markdown={footer} signatures={signatures} />
        </div>
      )}
      <p className="mx-auto mt-3 max-w-[720px] text-[12px] text-ink-3">
        Lists: start a line with “- ”. Bold: wrap words in **double stars**.
      </p>
    </div>
  );
}
