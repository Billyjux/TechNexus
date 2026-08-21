/**
 * Environment access.
 *
 * TECH//NEXUS degrades instead of crashing: with no Supabase and no AI key it
 * still runs against an in-process store and heuristic analysis, and the UI
 * reports exactly which subsystems are live. Nothing here reads a secret in a
 * way that could reach the client bundle — only the two NEXT_PUBLIC_* values
 * are inlined, and both are safe to expose by design.
 */

/** Public Supabase URL. Accepts the NEXT_PUBLIC_ form or the bare server form. */
export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";

/** Anon key — safe in the browser; row access is governed by RLS. */
export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

/** Service-role key. Server-only: never referenced from a client component. */
export const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

export const AI_API_KEY = process.env.AI_API_KEY || "";
export const AI_MODEL = process.env.AI_MODEL || "gpt-4o-mini";
/** Any OpenAI-compatible endpoint: OpenAI, Groq, Together, OpenRouter, Ollama… */
export const AI_BASE_URL = process.env.AI_BASE_URL || "https://api.openai.com/v1";
export const AI_PROVIDER = (process.env.AI_PROVIDER || "openai-compatible").toLowerCase();

/**
 * Shared secret required by the ingestion route when set (protects the cron).
 * CRON_SECRET is accepted too, since that is the variable Vercel Cron sends as
 * its bearer token — setting either one is enough.
 */
export const INGEST_SECRET = process.env.INGEST_SECRET || process.env.CRON_SECRET || "";

// ---------------------------------------------------------------------------
// X (formerly Twitter) API
//
// TECH//NEXUS only reads public posts from accounts the operator chose to
// monitor, which the official API serves under app-only OAuth 2.0. That needs
// exactly one credential — a bearer token — so the OAuth 1.0a consumer
// key/secret and the OAuth 2.0 client id/secret are deliberately NOT read here:
// asking for credentials a feature does not use is its own security problem.
// ---------------------------------------------------------------------------

/** App-only OAuth 2.0 bearer token. Server-side only. */
export const X_BEARER_TOKEN = process.env.X_BEARER_TOKEN || "";

/** Override for testing against a mock or a proxy. */
export const X_API_BASE_URL = process.env.X_API_BASE_URL || "https://api.x.com";

/** Minimum minutes between syncs of the same account. Protects the quota. */
export const X_SYNC_COOLDOWN_MINUTES = Number(process.env.X_SYNC_COOLDOWN_MINUTES || 15);

/** Posts requested per account per sync (API allows 5–100). */
export const X_MAX_POSTS_PER_ACCOUNT = Number(process.env.X_MAX_POSTS_PER_ACCOUNT || 20);

/** X accounts fetched per ingestion run, oldest-synced first. */
export const X_ACCOUNTS_PER_RUN = Number(process.env.X_ACCOUNTS_PER_RUN || 8);

export const hasX = Boolean(X_BEARER_TOKEN);

/** Hard ceiling on characters of article text sent to the model per request. */
export const AI_MAX_CONTEXT_CHARS = Number(process.env.AI_MAX_CONTEXT_CHARS || 6000);
export const AI_MAX_OUTPUT_TOKENS = Number(process.env.AI_MAX_OUTPUT_TOKENS || 900);
/** AI requests allowed per user per rolling hour. */
export const AI_RATE_LIMIT_PER_HOUR = Number(process.env.AI_RATE_LIMIT_PER_HOUR || 60);

export const hasSupabase = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
export const hasSupabaseAdmin = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
export const hasAI = Boolean(AI_API_KEY);

/** Client-visible capability flags — booleans only, never key material. */
export interface PublicConfig {
  supabase: boolean;
  ai: boolean;
  aiModel: string;
  x: boolean;
}

export function publicConfig(): PublicConfig {
  return {
    supabase: hasSupabase,
    ai: hasAI,
    // The model name is not a secret and is shown in the AI panel header.
    aiModel: hasAI ? AI_MODEL : "heuristic-local",
    x: hasX,
  };
}
