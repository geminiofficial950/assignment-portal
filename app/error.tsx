"use client";

// Shown when a page can't load (for example the database can't be reached), instead of a technical error.
export default function PageError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex-1">
      <div className="mx-auto max-w-[560px] px-6 py-20 text-center">
        <h1 className="font-display text-[32px] font-semibold leading-[1.15]">This page could not load</h1>
        <p className="mt-3 text-[17px] text-ink-2">
          The server or the database could not be reached. Please try again in a moment.
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-8 inline-flex h-11 items-center justify-center rounded-full bg-accent px-[22px] text-[17px] text-white transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-95"
        >
          Try again
        </button>
      </div>
    </main>
  );
}
