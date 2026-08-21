import "server-only";

import { hasSupabase } from "@/lib/env";
import { getServerSupabase } from "@/lib/supabase/server";
import { DEMO_USER_ID } from "@/lib/db/store";

export interface SessionUser {
  id: string;
  email: string | null;
  display_name: string;
  /** True when running without Supabase, i.e. the single-operator local mode. */
  is_local: boolean;
}

const LOCAL_USER: SessionUser = {
  id: DEMO_USER_ID,
  email: null,
  display_name: "OPERATOR",
  is_local: true,
};

/**
 * Current user, or null when Supabase auth is configured and nobody is signed in.
 *
 * Without Supabase the app runs in LOCAL OPERATOR mode against the in-process
 * store — there is no shared data to protect, so there is nothing to sign in to.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  if (!hasSupabase) return LOCAL_USER;

  const supabase = await getServerSupabase();
  if (!supabase) return LOCAL_USER;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const name =
    (user.user_metadata?.display_name as string | undefined) ||
    user.email?.split("@")[0] ||
    "OPERATOR";

  return {
    id: user.id,
    email: user.email ?? null,
    display_name: name.toUpperCase(),
    is_local: false,
  };
}

/** Throws for API routes that must not run anonymously. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor() {
    super("Authentication required");
    this.name = "UnauthorizedError";
  }
}
