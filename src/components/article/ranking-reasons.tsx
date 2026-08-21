import type { RankingReason } from "@/lib/intelligence/ranking";
import { cn } from "@/lib/utils";

/**
 * "Why am I seeing this?" — the ranking factors that actually fired, as a tree.
 *
 * Rendered from `RankedArticle.reasons`, which the ranker builds one entry per
 * contributing term. Nothing here is written for display: if a line appears,
 * a bounded arithmetic factor produced it, and the number beside it is the
 * points that factor added.
 */
const KIND_ACCENT: Partial<Record<RankingReason["kind"], string>> = {
  stance: "var(--color-neon)",
  interest: "var(--color-magenta)",
  affinity: "var(--color-violet)",
  signal: "var(--color-cyan)",
  event: "var(--color-violet)",
  momentum: "var(--color-amber)",
  novelty: "var(--color-neon)",
  organization: "var(--color-electric)",
  recency: "var(--color-teal)",
  diversity: "var(--color-text-mute)",
};

export function RankingReasons({
  reasons,
  className,
  limit = 4,
}: {
  reasons: RankingReason[];
  className?: string;
  limit?: number;
}) {
  if (!reasons.length) return null;
  const shown = reasons.slice(0, limit);

  return (
    <ul className={cn("mt-1.5", className)}>
      {shown.map((reason, index) => {
        const last = index === shown.length - 1;
        const negative = reason.value < 0;
        return (
          <li
            key={`${reason.kind}-${reason.label}`}
            className="flex items-baseline gap-1.5 leading-snug"
          >
            <span className="tn-num shrink-0 text-[10px] text-[var(--color-text-mute)]">
              {last ? "└──" : "├──"}
            </span>
            <span
              className="tn-label !normal-case !tracking-normal !text-[10.5px]"
              style={{
                color: KIND_ACCENT[reason.kind] ?? "var(--color-text-dim)",
              }}
            >
              {reason.label}
            </span>
            {reason.value !== 0 ? (
              <span
                className={cn(
                  "tn-num ml-auto shrink-0 text-[9.5px]",
                  negative ? "text-[var(--color-danger)]" : "text-[var(--color-text-mute)]",
                )}
                title="Points this factor contributed"
              >
                {negative ? "" : "+"}
                {reason.value}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
