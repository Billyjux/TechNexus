import { NextResponse } from "next/server";

import { getServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Clears the Supabase session cookie and returns to the login screen. */
export async function POST(request: Request) {
  const supabase = await getServerSupabase();
  if (supabase) await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 });
}
