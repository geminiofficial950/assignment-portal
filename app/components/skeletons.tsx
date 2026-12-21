import type { ReactNode } from "react";

// Loading placeholders shaped like the real pages, shown while courses load.

function Bone({ className, width }: { className: string; width?: number }) {
  return (
    <div
      aria-hidden="true"
      style={width ? { width } : undefined}
      className={`rounded-full bg-black/[0.06] motion-safe:animate-pulse ${className}`}
    />
  );
}

function Shell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <main className="flex-1" aria-busy="true">
      <span className="sr-only" role="status">
        {label}
      </span>
      <div className="mx-auto max-w-[1440px] px-6 lg:px-8 pb-24 pt-12">{children}</div>
    </main>
  );
}

export function WriteSkeleton() {
  return (
    <Shell label="Loading courses">
      <Bone className="h-11 w-[340px] rounded-[12px]" />
      <Bone className="mt-4 h-5 w-[240px]" />
      <div className="mt-8 flex gap-2">
        {[104, 120, 116, 96].map((w) => (
          <Bone key={w} className="h-9" width={w} />
        ))}
      </div>
      <div className="mt-6 rounded-[18px] border border-black/[0.06] bg-white/70 backdrop-blur-2xl p-6 sm:p-8">
        <Bone className="h-8 w-[260px] rounded-[10px]" />
        <Bone className="mt-3 h-5 w-[320px]" />
        <Bone className="mt-8 h-11 w-full rounded-[11px]" />
        <div className="mt-6 flex gap-3">
          <Bone className="h-[60px] w-[128px]" />
          <Bone className="h-[60px] w-[140px]" />
        </div>
        <div className="mt-6 space-y-px overflow-hidden rounded-[18px] border border-hairline">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-4 px-5 py-4">
              <div className="flex-1 space-y-2">
                <Bone className="h-3 w-16" />
                <Bone className="h-4 w-48" />
              </div>
              <Bone className="h-4 w-20" />
            </div>
          ))}
        </div>
        <div className="mt-10 flex justify-end border-t border-line pt-6">
          <Bone className="h-11 w-[120px]" />
        </div>
      </div>
    </Shell>
  );
}

export function CoursesSkeleton({ label = "Loading courses" }: { label?: string }) {
  return (
    <Shell label={label}>
      <div className="flex items-center">
        <Bone className="h-11 w-[200px] rounded-[12px]" />
        <Bone className="ml-auto h-11 w-[150px]" />
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-[18px] border border-black/[0.06] bg-white/70 backdrop-blur-2xl p-5">
            <Bone className="h-3 w-20" />
            <Bone className="mt-3 h-5 w-44" />
            <Bone className="mt-3 h-3 w-36" />
            <Bone className="mt-6 h-9 w-full" />
          </div>
        ))}
      </div>
    </Shell>
  );
}
