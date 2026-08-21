"use client";

import { EyeOff, Loader2, Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type CSSProperties } from "react";

import type { TopicKind, TopicStance } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * FOLLOW / NOT INTERESTED for a category or a technology tag.
 *
 * Optimistic like the save toggle: the state flips immediately and reverts on
 * failure. Both controls are toggles — pressing the active one clears the
 * declaration rather than requiring a separate "unfollow" affordance, so the
 * two buttons cover all three states.
 *
 * These are declarations, not interactions. Nothing here records reading
 * history, so using the control never quietly teaches the affinity model
 * something the user did not do.
 */
export function StanceControl({
  kind,
  topic,
  initialStance,
  compact = false,
  className,
}: {
  kind: TopicKind;
  topic: string;
  initialStance: TopicStance | null;
  compact?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [stance, setStance] = useState<TopicStance | null>(initialStance);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  async function apply(next: TopicStance | null) {
    if (busy) return;
    const previous = stance;
    setStance(next);
    setBusy(true);
    try {
      const res = await fetch("/api/stance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, topic, stance: next }),
      });
      if (!res.ok) throw new Error(String(res.status));
      startTransition(() => router.refresh());
    } catch {
      setStance(previous);
    } finally {
      setBusy(false);
    }
  }

  const followed = stance === "followed";
  const muted = stance === "muted";
  const FollowIcon = busy ? Loader2 : followed ? Minus : Plus;

  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <button
        type="button"
        onClick={() => apply(followed ? null : "followed")}
        disabled={busy}
        data-active={followed}
        aria-pressed={followed}
        title={followed ? `Stop following ${topic}` : `Follow ${topic}`}
        className="tn-btn"
        style={{ "--accent": "var(--color-neon)" } as CSSProperties}
      >
        <FollowIcon size={10} className={busy ? "animate-spin" : undefined} />
        {followed ? "FOLLOWING" : "FOLLOW"}
      </button>

      <button
        type="button"
        onClick={() => apply(muted ? null : "muted")}
        disabled={busy}
        data-active={muted}
        aria-pressed={muted}
        title={muted ? `Stop muting ${topic}` : `Show less of ${topic}`}
        className="tn-btn"
        style={{ "--accent": "var(--color-danger)" } as CSSProperties}
      >
        <EyeOff size={10} />
        {compact ? "MUTE" : "NOT INTERESTED"}
      </button>
    </div>
  );
}
