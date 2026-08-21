import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

import {
  SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_URL,
  hasSupabase,
  hasSupabaseAdmin,
} from "@/lib/env";

/**
 * Request-scoped client that carries the caller's session cookie, so every
 * query runs under that user's RLS policies.
 */
export async function getServerSupabase(): Promise<SupabaseClient | null> {
  if (!hasSupabase) return null;
  const cookieStore = await cookies();

  return createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // Session refresh is handled by middleware instead.
        }
      },
    },
  });
}

/**
 * Service-role client for the ingestion engine and AI cache writes. Bypasses
 * RLS, so it must never be constructed in response to unvalidated user input.
 */
let adminClient: SupabaseClient | null = null;

export function getAdminSupabase(): SupabaseClient | null {
  if (!hasSupabaseAdmin) return null;
  adminClient ??= createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return adminClient;
}
