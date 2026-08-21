"use client";

import { ExternalLink, Loader2, Power, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Chip, StatusDot, accentStyle } from "@/components/ui/primitives";
import type { Source } from "@/lib/types";
import { cn, formatClock, relativeAge } from "@/lib/utils";

const TONE: Record<Source["status"], "online" | "degraded" | "offline" | "idle"> = {
  ONLINE: "online",
  DEGRADED: "degraded",
  OFFLINE: "offline",
  IDLE: "idle",
  RATE_LIMITED: "degraded",
  NOT_CONFIGURED: "idle",
};

/**
 * One row of SOURCE STATUS. Each source can be re-synced or disabled
 * individually — when a feed starts failing you want to isolate it, not run the
 * whole pipeline again.
 */
export function SourceRow({ source }: { source: Source }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"sync" | "toggle" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function resync() {
    setBusy("sync");
    setError(null);
    try {
      const res = await fetch(`/api/ingest?source=${encodeURIComponent(source.id)}`, {
        method: "POST",
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        throw new Error(json.error ?? `Sync failed (${res.status})`);
      }
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function toggle() {
    setBusy("toggle");
    setError(null);
    try {
      const res = await fetch("/api/sources", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source_id: source.id, enabled: !source.enabled }),
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        throw new Error(json.error ?? `Update failed (${res.status})`);
      }
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const tone = source.enabled ? TONE[source.status] : "idle";

  return (
    <div
      className={cn(
        "border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0",
        !source.enabled && "opacity-55",
      )}
      style={accentStyle(source.category)}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="tn-num flex h-6 w-11 shrink-0 items-center justify-center border border-[var(--color-line-hi)] text-[9px] font-bold text-[var(--accent)]">
          {source.logo}
        </span>

        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2">
            <StatusDot tone={tone} live={tone === "online"} />
            <span className="truncate text-[13px] font-medium text-[var(--color-text)]">
              {source.name}
            </span>
            <span
              className={cn(
                "tn-label",
                tone === "online" && "!text-[var(--color-neon)]",
                tone === "degraded" && "!text-[var(--color-amber)]",
                tone === "offline" && "!text-[var(--color-danger)]",
              )}
            >
              {source.enabled ? source.status : "DISABLED"}
            </span>
          </span>
          <span
            className="tn-meta mt-0.5 truncate !text-[10px]"
            title={source.rss_url ?? source.url}
          >
            {source.rss_url ?? source.url}
          </span>
        </span>

        <span className="flex shrink-0 flex-col items-end">
          <span className="tn-num text-[13px] font-semibold text-[var(--color-text-dim)]">
            {source.article_count}
          </span>
          <span className="tn-label !text-[9px]">ARTICLES</span>
        </span>

        <span className="flex shrink-0 flex-col items-end">
          <span className="tn-meta !text-[11px]">
            {source.last_synced ? formatClock(source.last_synced) : "--:--"}
          </span>
          <span className="tn-label !text-[9px]">
            {source.last_synced ? `${relativeAge(source.last_synced)} AGO` : "NEVER"}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          <Chip category={source.category}>{source.category.replace(/_/g, " ")}</Chip>
          <button
            type="button"
            onClick={resync}
            disabled={busy !== null || !source.enabled}
            className="tn-btn !px-1.5"
            title="Re-sync this feed now"
          >
            {busy === "sync" ? (
              <Loader2 size={11} className="animate-spin" />
            ) : (
              <RefreshCw size={11} />
            )}
          </button>
          <button
            type="button"
            onClick={toggle}
            disabled={busy !== null}
            data-active={source.enabled}
            className="tn-btn !px-1.5"
            title={source.enabled ? "Disable this source" : "Enable this source"}
          >
            {busy === "toggle" ? <Loader2 size={11} className="animate-spin" /> : <Power size={11} />}
          </button>
          <Link href={source.url} target="_blank" rel="noopener noreferrer" className="tn-btn !px-1.5">
            <ExternalLink size={11} />
          </Link>
        </span>
      </div>

      {source.last_error && source.enabled ? (
        <p className="tn-meta mt-1.5 border-l-2 border-[var(--color-danger)] pl-2 !text-[var(--color-danger)]">
          {source.last_error}
        </p>
      ) : null}

      {error ? (
        <p className="tn-meta mt-1.5 !text-[var(--color-danger)]">REQUEST FAILED: {error}</p>
      ) : null}
    </div>
  );
}
