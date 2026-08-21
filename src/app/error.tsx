"use client";

import { useEffect } from "react";

/**
 * Root error boundary. Shows the technical failure state the spec calls for —
 * what broke, a digest to correlate with server logs, and the action that
 * retries.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[technexus] render error", error);
  }, [error]);

  return (
    <main className="relative z-10 flex min-h-dvh items-center justify-center p-4">
      <div
        className="tn-panel w-full max-w-[500px] p-6"
        style={{ ["--accent" as string]: "var(--color-danger)" }}
      >
        <p className="tn-label !text-[var(--color-danger)]">⚠ SUBSYSTEM FAULT</p>
        <h1 className="tn-wordmark mt-2 text-[18px] text-[var(--color-text)]">
          RENDER FAILED
        </h1>
        <p className="tn-meta mt-3 break-words">{error.message || "Unknown error"}</p>
        {error.digest ? (
          <p className="tn-meta mt-2">
            <span className="tn-label">DIGEST</span>{" "}
            <span className="text-[var(--color-text)]">{error.digest}</span>
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={reset}
            className="tn-btn tn-btn-primary"
            style={{ ["--accent" as string]: "var(--color-cyan)" }}
          >
            RETRY
          </button>
          {/* A plain anchor on purpose: this boundary catches render failures,
              and a full document load is more likely to recover than a client
              transition through the router that just threw.
              eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className="tn-btn">
            RETURN TO DASHBOARD
          </a>
        </div>
      </div>
    </main>
  );
}
