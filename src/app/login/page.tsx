import { redirect } from "next/navigation";

import { LoginForm } from "@/components/auth/login-form";
import { getSessionUser } from "@/lib/auth";
import { hasSupabase } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "Access" };

/**
 * Auth gate. Only reachable when Supabase auth is configured — in local mode
 * getSessionUser always resolves, so this immediately redirects home.
 */
export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) redirect("/");

  return (
    <main className="relative z-10 flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 text-center">
          <h1 className="tn-wordmark text-[24px] text-[var(--color-text)]">
            TECH<span className="sep">{"//"}</span>NEXUS
          </h1>
          <p className="tn-label mt-1.5 !tracking-[0.24em]">
            PERSONAL TECHNOLOGY INTELLIGENCE SYSTEM
          </p>
        </div>

        <LoginForm enabled={hasSupabase} />

        <p className="tn-label mt-4 text-center !normal-case !tracking-normal">
          Reading history, saved articles and AI conversations are private to your account and
          enforced by row-level security.
        </p>
      </div>
    </main>
  );
}
