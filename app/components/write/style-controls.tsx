"use client";

import { COUNTRIES, ENGLISH_LEVELS, type EnglishLevel } from "@/lib/writing-style";
import { inputBase, SelectBox } from "../ui";

export const OTHER_COUNTRY = "__other";

export function StyleControls({
  level,
  setLevel,
  countryChoice,
  setCountryChoice,
  customCountry,
  setCustomCountry,
}: {
  level: EnglishLevel;
  setLevel: (l: EnglishLevel) => void;
  countryChoice: string;
  setCountryChoice: (c: string) => void;
  customCountry: string;
  setCustomCountry: (c: string) => void;
}) {
  const levels = [1, 2, 3, 4, 5] as const;

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="text-[13px] text-ink-2">English level</legend>
        <div className="mt-2 grid grid-cols-5 gap-1 rounded-[10px] bg-raised p-1">
          {levels.map((value) => {
            const active = value === level;
            return (
              <label
                key={value}
                className={`flex h-12 cursor-pointer flex-col items-center justify-center rounded-[6px] transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                  active ? "bg-card shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-ink-3 hover:bg-card/60 hover:text-ink"
                }`}
              >
                <input
                  type="radio"
                  name="level"
                  value={value}
                  checked={active}
                  onChange={() => setLevel(value)}
                  className="sr-only"
                />
                <span className={`font-mono text-[13px] tabular-nums ${active ? "text-accent" : ""}`}>{value}</span>
                <span className={`text-[11px] leading-4 ${active ? "text-ink" : ""}`}>{ENGLISH_LEVELS[value].label}</span>
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-[13px] text-ink-3" aria-live="polite">
          {ENGLISH_LEVELS[level].summary}
        </p>
      </fieldset>

      <div>
        <label htmlFor="country" className="text-[13px] text-ink-2">
          Regional voice
        </label>
        <p className="text-[12px] text-ink-3">Spelling and phrasing of this country</p>
        <SelectBox id="country" value={countryChoice} onChange={setCountryChoice} className="mt-2">
          {COUNTRIES.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name}
            </option>
          ))}
          <option value={OTHER_COUNTRY}>Another country</option>
        </SelectBox>
        {countryChoice === OTHER_COUNTRY && (
          <input
            aria-label="Country name"
            placeholder="Country name"
            value={customCountry}
            maxLength={60}
            onChange={(e) => setCustomCountry(e.target.value)}
            className={`${inputBase} mt-2`}
          />
        )}
      </div>
    </div>
  );
}
