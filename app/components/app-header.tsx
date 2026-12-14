"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Write" },
  { href: "/courses", label: "Courses" },
] as const;

/** Global navigation: a 44px black bar with small white links. */
export function AppHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 shrink-0 bg-[rgba(22,22,23,0.8)] text-white backdrop-blur-xl backdrop-saturate-[1.8]">
      <div className="mx-auto flex h-11 max-w-[980px] items-center gap-8 px-6">
        <Link href="/" className="text-[14px] font-semibold tracking-[-0.01em]">
          Assessment writer
        </Link>
        <nav aria-label="Main" className="flex h-full items-center gap-6">
          {LINKS.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`text-[12px] transition-colors duration-150 ${active ? "text-white" : "text-white/70 hover:text-white"}`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
