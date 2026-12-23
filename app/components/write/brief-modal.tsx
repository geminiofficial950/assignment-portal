"use client";

import { useState } from "react";
import { ENGLISH_LEVELS, type EnglishLevel } from "@/lib/writing-style";
import { AREA_NAMES, isStateCode, STATE_CODES, type StateCode } from "@/lib/state-laws";
import { Modal } from "../unit-modal";
import { btnGhost, btnPrimarySmall, SelectBox } from "../ui";

/** "" means "same as all students" (only offered in a student's own brief). */
export type BriefStyle = { level: EnglishLevel | null; state: StateCode | "" | null };
export type BriefValue = { text: string } & BriefStyle;

const INHERIT = "inherit";

/**
 * Popup for a brief the AI follows, with its English level and state.
 * For one student, "Same as all students" keeps the level and state from the brief for all students.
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
  inherit?: { level: EnglishLevel; state: StateCode | "" };
  onSave: (value: BriefValue) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initial.text);
  const [level, setLevel] = useState<string>(initial.level ? String(initial.level) : inherit ? INHERIT : "3");
  const [state, setState] = useState<string>(initial.state || (inherit ? INHERIT : ""));
  const hadAnything = Boolean(initial.text || initial.level || initial.state);

  const levels = [1, 2, 3, 4, 5] as const;
  const shownState = state === INHERIT ? inherit?.state : state;
  const shownLevel = (level === INHERIT ? inherit?.level : Number(level)) as EnglishLevel | undefined;

  return (
    <Modal size="sm" eyebrow="Brief" title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({
            text: text.trim(),
            level: level === INHERIT ? null : (Number(level) as EnglishLevel),
            state: isStateCode(state) ? state : null,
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
          {shownLevel && (
            <span className="mt-2 block text-[14px] text-ink-3">
              {ENGLISH_LEVELS[shownLevel].summary}.{inherit && " Default uses the brief for all students."}
            </span>
          )}
        </label>

        <label className="block">
          <span className="mb-2 block text-[14px] font-semibold">Australian state or territory</span>
          <SelectBox ariaLabel="Australian state or territory" value={state} onChange={setState}>
            {inherit ? (
              <option value={INHERIT}>Default ({inherit.state ? AREA_NAMES[inherit.state] : "no state chosen"})</option>
            ) : (
              <option value="">No state chosen</option>
            )}
            {STATE_CODES.map((c) => (
              <option key={c} value={c}>
                {AREA_NAMES[c]} ({c})
              </option>
            ))}
          </SelectBox>
          <span className="mt-2 block text-[14px] text-ink-3">
            {isStateCode(shownState)
              ? `Questions about laws and regulations are answered with ${AREA_NAMES[shownState]} laws and regulators, from Rules and regulations. Answers already written don’t change: rewrite them after changing the state.`
              : "Choose the state so questions about laws and regulations use that state’s rules."}
          </span>
        </label>

        <div className="flex items-center gap-2 border-t border-line pt-5">
          {hadAnything && inherit && (
            <button
              type="button"
              className={btnGhost}
              onClick={() => {
                onSave({ text: "", level: null, state: null });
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
