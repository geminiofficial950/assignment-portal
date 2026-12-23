"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SVGProps } from "react";
import { useRulesUpdates } from "./rules-badge";

const PATHS = {
  mark: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4",
  write: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z",
  courses: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  trainers: "M12 14l9-5-9-5-9 5 9 5zM12 14v7M5 11.5V16c0 1.5 3 3 7 3s7-1.5 7-3v-4.5",
  rules: "M12 3v18M7 21h10M4 7h16M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0z",
  settings: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
};
type IconName = keyof typeof PATHS;

function Icon({ name, size = 18, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

const RULES_PATH = "/rules";

const NAV: { group: string; items: { href: string; label: string; short?: string; icon: IconName }[] }[] = [
  {
    group: "Workspace",
    items: [
      { href: "/", label: "Write", icon: "write" },
      { href: "/courses", label: "Courses", icon: "courses" },
      { href: "/trainers", label: "Trainers", icon: "trainers" },
      { href: RULES_PATH, label: "Rules and regulations", short: "Rules", icon: "rules" },
    ],
  },
  { group: "System", items: [{ href: "/settings", label: "Settings", icon: "settings" }] },
];

const isActive = (href: string, path: string) => (href === "/" ? path === "/" : path.startsWith(href));

/** Laws with an update waiting for Refresh. */
function UpdateCount({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span title="New updates: open and refresh" className="-mr-1.5 grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-accent px-1.5 text-[12px] font-semibold text-white">
      {count}
      <span className="sr-only"> new</span>
    </span>
  );
}

/**
 * Main navigation: a dark rail down the left, each page with its icon and name.
 * On small screens it becomes a bar across the top.
 */
export function Sidebar() {
  const path = usePathname();
  const updates = useRulesUpdates();
  return (
    <>
      <aside
        aria-label="Main"
        className="glass frost sticky top-3 z-40 m-3 mr-0 hidden h-[calc(100vh-24px)] w-[240px] shrink-0 flex-col rounded-[24px] bg-rail p-3 md:flex"
      >
        <Link href="/" className="flex h-12 items-center gap-3 rounded-[12px] px-2 text-ink">
          <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-ink text-white" aria-hidden="true">
            <Icon name="mark" size={16} />
          </span>
          <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">Assessment writer</span>
        </Link>
        <nav className="mt-4 flex flex-1 flex-col">
          {NAV.map((g, gi) => (
            <div key={g.group} className={gi > 0 ? "mt-6" : ""}>
              <p className="mb-2 px-3 text-[12px] font-medium text-ink-3">{g.group}</p>
              <ul className="flex flex-col gap-0.5">
                {g.items.map((it) => {
                  const active = isActive(it.href, path);
                  return (
                    <li key={it.href}>
                      <Link
                        href={it.href}
                        aria-current={active ? "page" : undefined}
                        className={`flex h-9 items-center gap-2.5 rounded-[10px] px-3 text-[14px] transition-colors ${
                          active
                            ? "bg-black/[0.06] font-medium text-ink"
                            : "text-ink-2 hover:bg-black/[0.04] hover:text-ink"
                        }`}
                      >
                        <Icon name={it.icon} className="shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{it.label}</span>
                        {it.href === RULES_PATH && <UpdateCount count={updates} />}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>

      {/* Small screens: the same links in a bar across the top. */}
      <nav aria-label="Main" className="frost sticky top-0 z-40 flex h-14 items-center gap-1 border-b border-line bg-rail px-3 md:hidden">
        <span className="mr-2 grid size-8 place-items-center rounded-[8px] bg-ink text-white" aria-hidden="true">
          <Icon name="mark" size={16} />
        </span>
        {NAV.flatMap((g) => g.items).map((it) => {
          const active = isActive(it.href, path);
          return (
            <Link
              key={it.href}
              href={it.href}
              aria-label={it.href === RULES_PATH && updates > 0 ? `${it.label}, ${updates} new` : it.label}
              aria-current={active ? "page" : undefined}
              className={`flex h-9 items-center gap-1.5 rounded-[10px] px-2.5 text-[13px] transition-colors ${
                active ? "bg-black/[0.06] text-ink" : "text-ink-2 hover:bg-black/[0.04] hover:text-ink"
              }`}
            >
              <Icon name={it.icon} size={16} />
              <span className="hidden min-[420px]:inline">{it.short ?? it.label}</span>
              {it.href === RULES_PATH && <UpdateCount count={updates} />}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
