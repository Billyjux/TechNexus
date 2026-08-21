"use client";

import { Bookmark, BookmarkCheck, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { cn } from "@/lib/utils";

/**
 * Optimistic save toggle. Flips immediately, reverts on failure — a save must
 * never feel like it is waiting on the network.
 */
export function SaveButton({
  articleId,
  initialSaved,
  folder = "UNSORTED",
  compact = false,
  className,
}: {
  articleId: string;
  initialSaved: boolean;
  folder?: string;
  compact?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initialSaved);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  async function toggle() {
    if (busy) return;
    const next = !saved;
    setSaved(next);
    setBusy(true);
    try {
      const res = await fetch("/api/saved", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ article_id: articleId, saved: next, folder }),
      });
      if (!res.ok) throw new Error(String(res.status));
      startTransition(() => router.refresh());
    } catch {
      setSaved(!next);
    } finally {
      setBusy(false);
    }
  }

  const Icon = busy ? Loader2 : saved ? BookmarkCheck : Bookmark;

  return (
    <button
      type="button"
      onClick={toggle}
      data-active={saved}
      aria-pressed={saved}
      title={saved ? "Remove from archive" : "Save to archive"}
      className={cn("tn-btn", className)}
      style={{ ["--accent" as string]: "var(--color-amber)" }}
    >
      <Icon size={11} className={cn(busy && "animate-spin")} />
      {compact ? null : saved ? "SAVED" : "SAVE"}
    </button>
  );
}
