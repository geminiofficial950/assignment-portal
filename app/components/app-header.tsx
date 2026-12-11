"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Write" },
  { href: "/courses", label: "Courses" },
] as const;

export function AppHeader() {
  const pathname = usePathname();
  return (
    <header className="flex h-14 shrink-0 items-center gap-8 border-b border-line bg-card px-5">
      <Link href="/" className="flex items-center gap-2 text-[15px] font-medium">
        <span aria-hidden="true" className="relative h-5 w-4 rounded-[2px] border border-ink/70">
          <span className="absolute inset-y-0 left-[4px] w-px bg-margin" />
        </span>
        Assessment writer
      </Link>
      <nav aria-label="Main" className="flex h-full items-stretch gap-1">
        {LINKS.map((l) => {
          const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex items-center px-3 text-[14px] transition-colors duration-150 ${
                active ? "font-medium text-ink" : "text-ink-2 hover:text-ink"
              }`}
            >
              {l.label}
              {active && <span aria-hidden="true" className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-accent" />}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
