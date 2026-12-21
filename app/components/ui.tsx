"use client";

// Shared controls, following the Apple design analysis: pill actions in one blue,
// 44px touch targets, 18px cards with a hairline border, press state scale(0.95).
import type { CSSProperties, ReactNode } from "react";
import { CheckIcon, ChevronIcon } from "./icons";
import { friendlyStatus, OFFLINE_MESSAGE } from "./errors";
import { startTask } from "@/lib/progress";

const press = "transition-[background-color,color,border-color,transform] duration-150 active:scale-95";

/** Primary action: blue pill. */
export const btnPrimary = `inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-[22px] text-[17px] text-white hover:bg-accent-hover disabled:pointer-events-none disabled:opacity-40 ${press}`;
/** Small primary pill, for bars and toolbars. */
export const btnPrimarySmall = `inline-flex h-8 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-[14px] text-white hover:bg-accent-hover disabled:pointer-events-none disabled:opacity-40 ${press}`;
/** Secondary action: blue outline pill. */
export const btnSecondary = `inline-flex h-9 items-center justify-center gap-2 rounded-full border border-accent bg-card px-4 text-[14px] text-accent hover:bg-accent-soft disabled:pointer-events-none disabled:opacity-40 ${press}`;
/** Quiet action: blue text link. */
export const btnGhost = `inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] text-accent hover:bg-accent-soft disabled:pointer-events-none disabled:opacity-40 ${press}`;
/** Circular icon button. */
export const btnIcon = `inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-40 ${press}`;
export const inputBase =
  "h-11 w-full rounded-[11px] border border-line-strong bg-card px-4 text-[17px] text-ink placeholder:text-ink-3 transition-colors duration-150 focus:border-accent-hover focus:outline-none disabled:opacity-40";
const selectBase =
  "h-11 w-full appearance-none rounded-[11px] border border-line-strong bg-card pl-4 pr-10 text-[17px] text-ink transition-colors duration-150 focus:border-accent-hover focus:outline-none disabled:opacity-40";
/** Glass card: translucent white with a strong blur, hairline border, 18px radius, no shadow. */
export const card =
  "rounded-[18px] border border-black/[0.06] bg-white/70 backdrop-blur-2xl backdrop-saturate-[1.8]";
/** Frosted bar (Apple sub-nav): parchment at 80% with blur; content scrolls underneath. */
export const glassBar = "border-b border-black/[0.06] bg-[rgba(245,245,247,0.8)] backdrop-blur-xl backdrop-saturate-[1.8]";

export function SelectBox({
  id,
  value,
  onChange,
  disabled,
  className = "",
  ariaLabel,
  children,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  return (
    <div className={`relative ${className}`}>
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
        className={selectBase}
      >
        {children}
      </select>
      <ChevronIcon className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-3" />
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="rounded-[18px] bg-pearl px-5 py-4 text-[14px] leading-5 text-ink-3">{children}</p>;
}

export function TabButton({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-[14px] ${press} ${
        selected ? "bg-ink text-white" : "text-ink-2 hover:bg-raised"
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Option tiles, like Apple's configurator: equal rounded tiles with a title and a detail line.
 * Hover darkens the border; the chosen tile gets a 2px blue border and a check that fades in.
 * Borders are drawn with inset box-shadows so nothing shifts when the selection changes.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; detail?: string }[];
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid grid-cols-2 gap-3 sm:[grid-template-columns:repeat(var(--tiles),minmax(0,1fr))]"
      style={{ "--tiles": options.length } as CSSProperties}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={`relative flex min-h-[96px] flex-col justify-end rounded-[18px] bg-card px-5 pb-4 pt-5 text-left transition-[box-shadow,transform] duration-200 ease-out active:scale-[0.98] ${
              active
                ? "shadow-[inset_0_0_0_2px_#0071e3]"
                : "shadow-[inset_0_0_0_1px_#d2d2d7] hover:shadow-[inset_0_0_0_1px_#86868b]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute right-4 top-4 flex size-5 items-center justify-center rounded-full bg-accent-hover text-white transition-[opacity,transform] duration-200 ease-out ${
                active ? "scale-100 opacity-100" : "scale-75 opacity-0"
              }`}
            >
              <CheckIcon width={12} height={12} strokeWidth={2.5} />
            </span>
            <span className="block text-[17px] font-semibold leading-[1.24] text-ink">{o.label}</span>
            {o.detail && <span className="mt-1 block text-[14px] leading-[1.29] text-ink-3">{o.detail}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Calls an API route and returns its JSON, throwing the route's error message on failure.
 * With `progress`, the call is shown in the floating progress panel under that label.
 */
export async function api<T>(url: string, init?: RequestInit, progress?: string): Promise<T> {
  const task = progress ? startTask(progress, "Working") : null;
  task?.wait();
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    task?.fail();
    throw new Error(OFFLINE_MESSAGE);
  }
  const data = await res.json().catch(() => null);
  // The server's own message is already short and plain; otherwise explain the status.
  if (!res.ok) {
    task?.fail();
    throw new Error(data?.error ?? friendlyStatus(res.status));
  }
  task?.done();
  return data as T;
}
