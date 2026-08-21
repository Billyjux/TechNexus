import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AppShell } from "@/components/layout/app-shell";
import { getSessionUser } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { getSystemStatus } from "@/lib/system-status";

/**
 * Authenticated shell. When Supabase auth is configured and no session exists,
 * this redirects to /login; in local mode getSessionUser always resolves, so
 * the app is immediately usable on a clean checkout.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const store = await getStore();
  const status = await getSystemStatus(store);

  return <AppShell status={status}>{children}</AppShell>;
}
