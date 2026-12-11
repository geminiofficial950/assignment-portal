// Server-only helpers shared by route handlers.
import { OpenRouterError } from "./openrouter";
import { StoreError } from "./store";

export function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

/** Turns known errors into their message; anything else becomes a generic 500. */
export function handleError(err: unknown, fallback = "Something went wrong.") {
  if (err instanceof StoreError || err instanceof OpenRouterError) return jsonError(err.message, err.status);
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
