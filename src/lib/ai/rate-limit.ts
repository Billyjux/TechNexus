import { AI_RATE_LIMIT_PER_HOUR } from "@/lib/env";

/**
 * Fixed-window rate limiter for AI endpoints.
 *
 * Deliberately in-process: it protects the API budget of a single-operator
 * deployment without adding a Redis dependency. On multi-instance hosting each
 * instance keeps its own window, so treat the effective limit as
 * (limit × instances) — noted in the README's known limitations.
 */
interface Window {
  count: number;
  resetAt: number;
}

const globalRef = globalThis as unknown as { __technexus_limits?: Map<string, Window> };
const windows = (globalRef.__technexus_limits ??= new Map<string, Window>());

const WINDOW_MS = 3600_000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  limit: number;
}

export function checkRateLimit(key: string, limit = AI_RATE_LIMIT_PER_HOUR): RateLimitResult {
  const now = Date.now();
  const existing = windows.get(key);

  if (!existing || existing.resetAt <= now) {
    const fresh = { count: 1, resetAt: now + WINDOW_MS };
    windows.set(key, fresh);
    // Opportunistic cleanup so the map cannot grow unbounded.
    if (windows.size > 5000) {
      for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
    }
    return { allowed: true, remaining: limit - 1, resetAt: fresh.resetAt, limit };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: existing.resetAt, limit };
  }

  existing.count++;
  return { allowed: true, remaining: limit - existing.count, resetAt: existing.resetAt, limit };
}

export class RateLimitError extends Error {
  readonly status = 429;
  constructor(readonly result: RateLimitResult) {
    super(
      `AI rate limit reached (${result.limit}/hour). Resets at ${new Date(result.resetAt).toISOString()}.`,
    );
    this.name = "RateLimitError";
  }
}
