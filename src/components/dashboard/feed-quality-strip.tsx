import type { FeedQuality } from "@/lib/intelligence/ranking";
import { cn } from "@/lib/utils";

/**
 * Feed quality, as five plain proportions of what is actually on screen.
 *
 * Deliberately not a single "quality score": each bar answers a question the
 * reader can check against the items in front of them, and a low bar points at
 * something visible rather than at a hidden model. The sample size is stated so
 * nobody reads a percentage over eight items as a measurement of the corpus.
 */
const METRICS: Array<{
  key: keyof Omit<FeedQuality, "sampleSize">;
  label: string;
  accent: string;
  title: string;
}> = [
  {
    key: "relevance",
    label: "RELEVANCE",
    accent: "var(--color-violet)",
    title: "Share driven by a personal factor: learned affinity, a stance, or an organisation you engage with",
  },
  {
    key: "freshness",
    label: "FRESHNESS",
    accent: "var(--color-cyan)",
    title: "Share published in the last 24 hours",
  },
  {
    key: "diversity",
    label: "DIVERSITY",
    accent: "var(--color-neon)",
    title: "Distinct categories shown, against the most possible for this many slots",
  },
  {
    key: "importance",
    label: "IMPORTANCE",
    accent: "var(--color-amber)",
    title: "Mean editorial signal score of the items shown",
  },
  {
    key: "novelty",
    label: "NOVELTY",
    accent: "var(--color-magenta)",
    title: "Share carrying a newly-seen technology or belonging to a cross-source event",
  },
];

export function FeedQualityStrip({
  quality,
  className,
}: {
  quality: FeedQuality;
  className?: string;
}) {
  if (quality.sampleSize === 0) return null;

  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-px border-b border-[var(--color-line)] bg-[var(--color-line)] sm:grid-cols-5",
        className,
      )}
    >
      {METRICS.map((metric) => {
        const value = quality[metric.key];
        return (
          <div
            key={metric.key}
            className="bg-[var(--color-abyss)] px-3 py-2"
            style={{ ["--accent" as string]: metric.accent }}
            title={metric.title}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="tn-label !text-[9px]">{metric.label}</span>
              <span className="tn-num text-[12px] font-semibold text-[var(--accent)]">
                {value}
                <span className="text-[9px] text-[var(--color-text-mute)]">%</span>
              </span>
            </div>
            <div className="tn-bar mt-1.5">
              <div className="tn-bar-fill" style={{ width: `${Math.min(100, value)}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
