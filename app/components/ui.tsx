"use client";

// Shared controls. Graphite chrome, one ink-blue accent, sizes on a 4px grid.
import { useRef, useState, type ReactNode } from "react";
import { ChevronIcon } from "./icons";

export const btnPrimary =
  "inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-accent px-4 text-[14px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45";
export const btnSecondary =
  "inline-flex h-9 items-center justify-center gap-2 rounded-[8px] border border-line-strong bg-card px-3 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-raised disabled:pointer-events-none disabled:opacity-45";
export const btnGhost =
  "inline-flex h-8 items-center gap-2 rounded-[6px] px-2 text-[13px] text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-45";
export const btnIcon =
  "inline-flex size-7 shrink-0 items-center justify-center rounded-[6px] text-ink-3 transition-colors duration-150 hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-40";
export const inputBase =
  "h-9 w-full rounded-[8px] border border-line-strong bg-card px-3 text-[14px] text-ink placeholder:text-ink-3/70 transition-colors duration-150 hover:border-ink-3/40 focus:border-accent focus:outline-none disabled:opacity-45";
const selectBase =
  "h-9 w-full appearance-none rounded-[8px] border border-line-strong bg-card pl-3 pr-8 text-[14px] text-ink transition-colors duration-150 hover:border-ink-3/40 focus:border-accent focus:outline-none disabled:opacity-45";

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
      <ChevronIcon className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
    </div>
  );
}

export function Section({
  index,
  title,
  meta,
  children,
}: {
  index: number;
  title: string;
  meta?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`section-${index}`}>
      <div className="mb-3 flex items-baseline gap-2">
        <span className="font-mono text-[12px] tabular-nums text-ink-3">{index}</span>
        <h2 id={`section-${index}`} className="text-[14px] font-medium">
          {title}
        </h2>
        {meta && <span className="ml-auto font-mono text-[12px] tabular-nums text-ink-3">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-[10px] border border-dashed border-line-strong px-4 py-3 text-[13px] leading-5 text-ink-3">
      {children}
    </p>
  );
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
      className={`inline-flex h-8 items-center gap-2 rounded-[6px] px-3 text-[13px] transition-colors duration-150 ${
        selected
          ? "bg-card font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
          : "text-ink-2 hover:bg-raised hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-1 rounded-[8px] bg-raised p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={`h-7 rounded-[6px] px-3 text-[13px] transition-colors duration-150 ${
              active ? "bg-card font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-ink-2 hover:text-ink"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const PANEL_DEFAULT = 460;
const PANEL_MIN = 360;
/** The right side keeps at least this much room. */
const PREVIEW_MIN = 420;

/** Drag the border between the panels to resize. Arrow keys work too; double-click resets. */
export function ResizeHandle({ width, onChange }: { width: number; onChange: (w: number) => void }) {
  const drag = useRef<{ startX: number; startW: number } | null>(null);
  const [active, setActive] = useState(false);

  const clamp = (w: number) =>
    Math.round(Math.min(Math.max(w, PANEL_MIN), Math.max(PANEL_MIN, window.innerWidth - PREVIEW_MIN)));
  const stop = () => {
    drag.current = null;
    setActive(false);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      className="group absolute inset-y-0 -right-1.5 z-10 hidden w-3 cursor-col-resize touch-none select-none lg:block"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { startX: e.clientX, startW: width };
        setActive(true);
      }}
      onPointerMove={(e) => {
        if (drag.current) onChange(clamp(drag.current.startW + e.clientX - drag.current.startX));
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onDoubleClick={() => onChange(PANEL_DEFAULT)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 80 : 20;
        if (e.key === "ArrowLeft") onChange(clamp(width - step));
        else if (e.key === "ArrowRight") onChange(clamp(width + step));
        else return;
        e.preventDefault();
      }}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors duration-150 group-hover:bg-accent/60 group-focus-visible:bg-accent ${
          active ? "bg-accent" : "bg-transparent"
        }`}
      />
    </div>
  );
}

/** Calls an API route and returns its JSON, throwing the route's error message on failure. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}
