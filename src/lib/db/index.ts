import "server-only";

import { hasSupabase } from "@/lib/env";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";

import { MemoryStore } from "./memory-store";
import { SupabaseStore } from "./supabase-store";
import type { DataStore } from "./store";

export { DEMO_USER_ID } from "./store";
export type { DataStore, SavedEntry, SourceSyncResult } from "./store";

const memory = new MemoryStore();

/**
 * Resolves the active store for this request.
 *
 * Supabase when configured, otherwise the in-process store so the app still
 * runs end-to-end on a clean checkout. The choice is surfaced to the user in
 * SYSTEM STATUS rather than hidden.
 */
export async function getStore(): Promise<DataStore> {
  if (!hasSupabase) return memory;
  const rls = await getServerSupabase();
  if (!rls) return memory;
  return new SupabaseStore(rls, getAdminSupabase());
}

/**
 * Store for background jobs with no request context (cron ingestion). Uses the
 * service-role client directly since there is no user session to inherit.
 */
export function getBackgroundStore(): DataStore {
  const admin = getAdminSupabase();
  if (!admin) return memory;
  return new SupabaseStore(admin, admin);
}
