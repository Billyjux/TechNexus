"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Working } from "@/components/ui/states";

/**
 * First-run auto-sync.
 *
 * On a clean checkout the corpus holds only the demo seed. Rather than showing
 * placeholder data and waiting for the user to discover the SYNC button, this
 * fires one ingestion pass in the background and refreshes when it lands.
 *
 * It runs at most once per browser session (sessionStorage guard) and only when
 * the server says the corpus is stale, so normal navigation never triggers it.
 */
export function SyncBoot({ stale }: { stale: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "running" | "done" | "error">("idle");
  const started = useRef(false);

  useEffect(() => {
    if (!stale || started.current) return;
    if (sessionStorage.getItem("technexus:autosync") === "1") return;

    started.current = true;
    sessionStorage.setItem("technexus:autosync", "1");

    // Flip to "running" on the next frame rather than synchronously in the
    // effect body, so the first paint is not blocked by a cascading render.
    const frame = requestAnimationFrame(() => setState("running"));

    fetch("/api/ingest", { method: "POST" })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        setState("done");
        router.refresh();
      })
      .catch(() => setState("error"));

    return () => cancelAnimationFrame(frame);
  }, [stale, router]);

  if (state === "idle" || state === "done") return null;

  return (
    <div className="border-b border-[var(--color-line)] bg-[var(--color-panel)] px-3 py-2 sm:px-5">
      {state === "running" ? (
        <Working label="FETCHING LIVE FEEDS — FIRST SYNC IN PROGRESS" />
      ) : (
        <span className="tn-label !text-[var(--color-amber)]">
          AUTO-SYNC FAILED — USE THE SYNC BUTTON IN THE TOP BAR TO RETRY
        </span>
      )}
    </div>
  );
}
