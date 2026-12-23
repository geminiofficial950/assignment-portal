// Server-only helpers shared by route handlers.
import { OpenRouterError } from "./openrouter";
import { StoreError } from "./store";

export function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

/** Turns known errors into their message; anything else becomes a generic 500. */
export function handleError(err: unknown, fallback = "Something went wrong.") {
  if (err instanceof StoreError || err instanceof OpenRouterError) return jsonError(err.message, err.status);
  // Database problems get a short message the user can act on, not a stack trace.
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : "";
  if (/MONGODB_URI is not set/.test(message)) {
    console.error(fallback, err);
    return jsonError("The database is not set up. Add MONGODB_URI in the server settings.", 500);
  }
  if (/^Mongo/.test(name)) {
    console.error(fallback, err);
    return jsonError("Could not connect to the database. Please try again in a moment.", 503);
  }
  console.error(fallback, err);
  return jsonError(fallback, 500);
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new StoreError("Send a JSON body.", 400);
  return body as Record<string, unknown>;
}

/** A required, trimmed, single-line string with a length limit. */
export function requiredText(value: unknown, label: string, max: number): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text) throw new StoreError(`${label} is required.`, 400);
  if (text.length > max) throw new StoreError(`${label} is longer than ${max} characters.`, 400);
  return text;
}

export const sameCode = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Refuses requests sent from other websites (a browser always sends Origin on cross-site POSTs). */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

/**
 * Answers with a stream of JSON lines, so the page can show progress while `work` runs. Errors become {"error":"…"}.
 * When the page cancels (closes the request), `signal` is aborted: `work` passes it to slow or paid calls,
 * and calls signal.throwIfAborted() before it saves anything.
 */
export function eventStream(
  request: Request,
  fallback: string,
  work: (send: (event: object) => void, signal: AbortSignal) => Promise<void>,
): Response {
  const left = new AbortController();
  const signal = AbortSignal.any([request.signal, left.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: object) => {
        if (!signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        signal.throwIfAborted();
        await work(send, signal);
      } catch (err) {
        if (signal.aborted && err === signal.reason) return; // cancelled, not a failure
        const known = err instanceof StoreError || err instanceof OpenRouterError;
        if (!known) console.error(fallback, err);
        send({ error: known ? err.message : fallback });
      } finally {
        try {
          controller.close();
        } catch {
          // the page already closed the stream
        }
      }
    },
    cancel() {
      left.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no", // don't let proxies hold the lines back
    },
  });
}
