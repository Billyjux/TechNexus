"use client";

import { KeyRound, Loader2, Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Panel, PanelHead } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { getBrowserSupabase } from "@/lib/supabase/client";

type Mode = "signin" | "signup";

/** Supabase's wire messages are terse; these are the ones users actually hit. */
function friendlyAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) {
    return "Email or password is incorrect.";
  }
  if (/email not confirmed/i.test(message)) {
    return "This address has not been confirmed yet. Check your email for the confirmation link.";
  }
  if (/user already registered/i.test(message)) {
    return "That address is already registered. Sign in instead.";
  }
  if (/password should be at least/i.test(message)) {
    return message;
  }
  if (/rate limit|too many requests/i.test(message)) {
    return "Too many attempts. Wait a minute and try again.";
  }
  return message;
}

/**
 * Email + password auth against Supabase.
 *
 * Credentials go straight to Supabase from the browser using the anon key —
 * they never pass through this app's own API routes, so there is no server-side
 * code holding a password even transiently.
 */
export function LoginForm({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!enabled) {
    return (
      <Panel accent="var(--color-amber)">
        <PanelHead title="AUTH NOT CONFIGURED" />
        <div className="tn-prose p-4">
          <p>
            Supabase is not configured, so there is nothing to sign in to — the app runs in LOCAL
            OPERATOR mode against an in-process store.
          </p>
          <p>
            Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to enable accounts.
          </p>
        </div>
      </Panel>
    );
  }

  /**
   * Lands the freshly authenticated user in the app.
   *
   * refresh() before push(): the session cookie was just written by the browser
   * client, and without invalidating the router cache first, the push can be
   * served from a cache entry rendered while signed out — which bounces
   * straight back to /login.
   */
  function enter() {
    router.refresh();
    router.push("/");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    const supabase = getBrowserSupabase();
    if (!supabase) {
      setError("Supabase client unavailable");
      setBusy(false);
      return;
    }

    try {
      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({ email, password });
        if (signUpError) throw signUpError;

        // signUp has three distinct successful outcomes and they need different
        // handling. Treating them all as "account created, now sign in" told a
        // user who was already signed in to sign in again, and told someone
        // re-registering an existing address that they had a new account.
        if (data.session) {
          // Email confirmation is off: the user is already signed in.
          enter();
          return;
        }
        if (data.user && (data.user.identities?.length ?? 0) === 0) {
          // Supabase obfuscates "already registered" to prevent address
          // enumeration: a user object with no identities means the address
          // exists. Do not claim a new account was created.
          setNotice("That address is already registered. Sign in instead.");
          setMode("signin");
          return;
        }
        setNotice(
          "Account created. Check your email for the confirmation link, then sign in.",
        );
        setMode("signin");
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        enter();
      }
    } catch (err) {
      setError(friendlyAuthError((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel accent="var(--color-cyan)">
      <PanelHead title={mode === "signin" ? "OPERATOR ACCESS" : "REGISTER OPERATOR"} meta="SUPABASE AUTH" />

      <form onSubmit={submit} className="flex flex-col gap-3 p-4">
        <label className="flex flex-col gap-1.5">
          <span className="tn-label flex items-center gap-1.5">
            <Mail size={10} />
            EMAIL
          </span>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="tn-input"
            placeholder="operator@example.com"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="tn-label flex items-center gap-1.5">
            <KeyRound size={10} />
            PASSWORD
          </span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="tn-input"
            placeholder="min 8 characters"
          />
        </label>

        {notice ? <p className="tn-meta !text-[var(--color-neon)]">{notice}</p> : null}

        <button
          type="submit"
          disabled={busy}
          className="tn-btn tn-btn-primary !py-2"
          style={{ ["--accent" as string]: "var(--color-cyan)" }}
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : null}
          {mode === "signin" ? "AUTHENTICATE" : "CREATE ACCOUNT"}
        </button>

        <button
          type="button"
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setError(null);
            setNotice(null);
          }}
          className="tn-label transition-colors hover:!text-[var(--color-cyan)]"
        >
          {mode === "signin" ? "NO ACCOUNT? REGISTER" : "HAVE AN ACCOUNT? SIGN IN"}
        </button>
      </form>

      {error ? (
        <ErrorState
          title="AUTHENTICATION FAILED"
          detail={error}
          onRetry={() => setError(null)}
          retryLabel="DISMISS"
          className="m-2"
        />
      ) : null}
    </Panel>
  );
}
