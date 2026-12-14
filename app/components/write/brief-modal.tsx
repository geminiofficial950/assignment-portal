"use client";

import { useState } from "react";
import { COUNTRIES, ENGLISH_LEVELS, type EnglishLevel } from "@/lib/writing-style";
import { Modal } from "../unit-modal";
import { btnGhost, btnPrimarySmall, SelectBox } from "../ui";

/** "" means "same as all students" (only offered in a student's own brief). */
export type BriefStyle = { level: EnglishLevel | null; country: string | null };
export type BriefValue = { text: string } & BriefStyle;

const INHERIT = "inherit";

/**
 * Popup for a brief the AI follows, with its English level and country.
 * For one student, "Same as all students" keeps the level and country from the brief for all students.
 */
export function BriefModal({
  title,
  lead,
  initial,
  maxLength,
  inherit,
  onSave,
  onClose,
}: {
  title: string;
  lead: string;
  initial: BriefValue;
  maxLength: number;
  /** Shown for a student's brief: what "Same as all students" currently means. */
  inherit?: { level: EnglishLevel; country: string };
  onSave: (value: BriefValue) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initial.text);
  const [level, setLevel] = useState<string>(initial.level ? String(initial.level) : inherit ? INHERIT : "3");
  const [country, setCountry] = useState<string>(initial.country ?? (inherit ? INHERIT : "Australia"));
  const hadAnything = Boolean(initial.text || initial.level || initial.country);

  const levels = [1, 2, 3, 4, 5] as const;
  const shownLevel = (level === INHERIT ? inherit?.level : Number(level)) as EnglishLevel | undefined;

  return (
    <Modal size="sm" eyebrow="Brief" title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({
            text: text.trim(),
            level: level === INHERIT ? null : (Number(level) as EnglishLevel),
            country: country === INHERIT ? null : country,
          });
          onClose();
        }}
        className="space-y-6"
      >
        <label className="block">
          <span className="block text-[14px] font-semibold">Brief</span>
          <span className="mt-0.5 block text-[14px] text-ink-3">{lead}</span>
          <textarea
            rows={4}
            value={text}
            maxLength={maxLength}
            data-autofocus
            onChange={(e) => setText(e.target.value)}
            placeholder="For example: works night shifts in an aged care home in Perth. Use examples with residents."
            className="mt-3 w-full resize-y rounded-[11px] border border-line-strong bg-card px-4 py-3 text-[17px] leading-[1.47] placeholder:text-ink-3 focus:border-accent-hover focus:outline-none"
          />
          <span className="mt-1 block text-right text-[12px] tabular-nums text-ink-3">
            {text.length} / {maxLength}
          </span>
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-2 block text-[14px] font-semibold">English level</span>
            <SelectBox ariaLabel="English level" value={level} onChange={setLevel}>
              {inherit && (
                <option value={INHERIT}>
                  Default ({ENGLISH_LEVELS[inherit.level].label})
                </option>
              )}
              {levels.map((v) => (
                <option key={v} value={String(v)}>
                  {v} · {ENGLISH_LEVELS[v].label}
                </option>
              ))}
            </SelectBox>
          </label>
          <label className="block">
            <span className="mb-2 block text-[14px] font-semibold">
              Country <span className="font-normal text-ink-3">(optional)</span>
            </span>
            <SelectBox ariaLabel="Country" value={country} onChange={setCountry}>
              {inherit && <option value={INHERIT}>Default ({inherit.country})</option>}
              {COUNTRIES.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </SelectBox>
          </label>
        </div>
        {shownLevel && (
          <p className="-mt-3 text-[14px] text-ink-3">
            {ENGLISH_LEVELS[shownLevel].summary}. Spelling and examples follow the country.
            {inherit && " Default uses the brief for all students."}
          </p>
        )}

        <div className="flex items-center gap-2 border-t border-line pt-5">
          {hadAnything && inherit && (
            <button
              type="button"
              className={btnGhost}
              onClick={() => {
                onSave({ text: "", level: null, country: null });
                onClose();
              }}
            >
              Remove brief
            </button>
          )}
          <button type="submit" className={`${btnPrimarySmall} ml-auto`}>
            Save brief
          </button>
        </div>
      </form>
    </Modal>
  );
}
