import type { CSSProperties } from "react";

import type { EventVerification, SourceType } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Origin indicator carried by every feed item.
 *
 * The point is provenance at a glance: an X post and a vendor announcement look
 * different because they mean different things, without the feed turning into a
 * social timeline.
 */
const SOURCE_META: Record<SourceType, { label: string; accent: string; title: string }> = {
  X: {
    label: "X",
    accent: "var(--color-magenta)",
    title: "Post on X — an early signal, not a verified source",
  },
  RSS: {
    label: "RSS",
    accent: "var(--color-cyan)",
    title: "Third-party news feed",
  },
  WEBSITE: {
    label: "COMPANY",
    accent: "var(--color-neon)",
    title: "First-party publication from the company or lab itself",
  },
  ARXIV: {
    label: "ARXIV",
    accent: "var(--color-electric)",
    title: "arXiv preprint — not peer reviewed",
  },
  API: {
    label: "API",
    accent: "var(--color-teal)",
    title: "Structured API source",
  },
};

export function sourceTypeAccent(type: SourceType): string {
  return SOURCE_META[type]?.accent ?? "var(--color-text-dim)";
}

export function sourceTypeLabel(type: SourceType): string {
  return SOURCE_META[type]?.label ?? type;
}

export function SourceBadge({
  type,
  className,
  style,
}: {
  type: SourceType;
  className?: string;
  style?: CSSProperties;
}) {
  const meta = SOURCE_META[type] ?? SOURCE_META.RSS;
  return (
    <span
      className={cn(
        "tn-chip !border-l-2 !border-l-[var(--accent)] !px-1.5 font-bold tracking-[0.16em]",
        className,
      )}
      style={{ ["--accent" as string]: meta.accent, ...style }}
      title={meta.title}
    >
      {meta.label}
    </span>
  );
}

const VERIFICATION_META: Record<
  EventVerification,
  { label: string; accent: string; title: string }
> = {
  EARLY_SIGNAL: {
    label: "EARLY SIGNAL",
    accent: "var(--color-amber)",
    title: "Seen only on X so far. Treat as a lead, not as established fact.",
  },
  CORROBORATED: {
    label: "CORROBORATED",
    accent: "var(--color-cyan)",
    title: "Reported by at least one source outside X.",
  },
  CONFIRMED: {
    label: "CONFIRMED",
    accent: "var(--color-neon)",
    title: "Backed by a first-party publication or a preprint.",
  },
};

export function VerificationBadge({
  state,
  className,
}: {
  state: EventVerification;
  className?: string;
}) {
  const meta = VERIFICATION_META[state];
  return (
    <span
      className={cn("tn-chip !border-l-2 !border-l-[var(--accent)] font-semibold", className)}
      style={{ ["--accent" as string]: meta.accent }}
      title={meta.title}
    >
      {meta.label}
    </span>
  );
}

export function verificationAccent(state: EventVerification): string {
  return VERIFICATION_META[state].accent;
}

export function verificationNote(state: EventVerification): string {
  return VERIFICATION_META[state].title;
}
