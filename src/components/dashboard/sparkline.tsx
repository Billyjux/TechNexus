import { cn } from "@/lib/utils";

/**
 * Bare column sparkline for a topic's mention history.
 *
 * Server-rendered divs rather than a chart library: the project ships no
 * charting dependency, the shape is a dozen bars, and the terminal aesthetic
 * wants hard edges anyway.
 *
 * Bars are scaled against the largest value in the series, so the shape shows
 * the topic's own trajectory. An empty bucket renders as a hairline rather than
 * as nothing, so a gap in coverage stays visible instead of closing up.
 */
export function Sparkline({
  points,
  className,
  title,
}: {
  points: Array<{ bucket_start: string; mentions: number }>;
  className?: string;
  title?: string;
}) {
  const max = Math.max(1, ...points.map((p) => p.mentions));

  return (
    <div
      className={cn("flex h-6 items-end gap-px", className)}
      title={title}
      aria-hidden="true"
    >
      {points.map((point) => (
        <span
          key={point.bucket_start}
          className="min-w-[2px] flex-1 bg-[var(--accent)]"
          style={{
            height: `${Math.max(6, Math.round((point.mentions / max) * 100))}%`,
            opacity: point.mentions === 0 ? 0.18 : 0.45 + (point.mentions / max) * 0.55,
          }}
        />
      ))}
    </div>
  );
}
