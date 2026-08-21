import "server-only";

import { NextResponse } from "next/server";
import { z } from "zod";

import { AIRequestError, RateLimitError, checkRateLimit } from "@/lib/ai";
import { UnauthorizedError, requireUser, type SessionUser } from "@/lib/auth";

/**
 * Route-handler plumbing: consistent JSON envelopes, one place where errors are
 * translated to status codes, and validation that never trusts request bodies.
 */

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/**
 * Maps a thrown error to a response. Internal details are logged, never
 * returned — the client gets a short, safe message.
 */
export function handleError(err: unknown, context: string) {
  if (err instanceof UnauthorizedError) return fail("Authentication required", 401);
  if (err instanceof RateLimitError) {
    return NextResponse.json(
      { error: err.message, reset_at: new Date(err.result.resetAt).toISOString() },
      { status: 429, headers: { "retry-after": String(Math.ceil((err.result.resetAt - Date.now()) / 1000)) } },
    );
  }
  if (err instanceof AIRequestError) return fail(err.message, err.status);
  if (err instanceof z.ZodError) {
    return fail(`Invalid request: ${err.issues.map((i) => i.path.join(".") || "body").join(", ")}`, 422);
  }

  console.error(`[api:${context}]`, err);
  return fail("Internal error", 500);
}

/** Parses and validates a JSON body, rejecting anything oversized. */
export async function parseBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.infer<S>> {
  const raw = await request.text();
  if (raw.length > 64_000) throw new z.ZodError([]);
  let json: unknown;
  try {
    json = raw ? JSON.parse(raw) : {};
  } catch {
    throw new z.ZodError([]);
  }
  return schema.parse(json);
}

/** Applies the per-user AI rate limit; throws RateLimitError when exceeded. */
export function enforceAiLimit(user: SessionUser, bucket: string): void {
  const result = checkRateLimit(`${bucket}:${user.id}`);
  if (!result.allowed) throw new RateLimitError(result);
}

export { requireUser };

// ---------------------------------------------------------------------------
// Shared schemas
// ---------------------------------------------------------------------------

export const idSchema = z.string().min(1).max(128);

/** Free-text limited in length so a single request cannot blow the token budget. */
export const questionSchema = z.string().trim().min(2).max(1000);

export const historySchema = z
  .array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().max(8000),
    }),
  )
  .max(20)
  .default([]);
