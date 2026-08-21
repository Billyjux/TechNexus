import type { CSSProperties, ReactNode } from "react";

import { getCategory } from "@/lib/categories";
import type { CategoryId } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Design-system primitives.
 *
 * Every component here is a server component by default — none of them hold
 * state. Accent colour is passed down through the `--accent` custom property
 * rather than through Tailwind classes, so a category's identity propagates to
 * corner brackets, hover rails, chips and meters without prop drilling.
 */

/** Sets `--accent` for a subtree from a category id. */
export function accentStyle(category?: CategoryId | null, override?: string): CSSProperties {
  if (override) return { ["--accent" as string]: override };
  if (!category) return {};
  return { ["--accent" as string]: `var(${getCategory(category).accent})` };
}

interface PanelProps {
  children: ReactNode;
  className?: string;
  category?: CategoryId | null;
  accent?: string;
  /** Renders the animated scan line, for panels that are actively syncing. */
  scanning?: boolean;
  style?: CSSProperties;
  /** Anchor target, e.g. the #ask deep link into the article AI panel. */
  id?: string;
}

export function Panel({ children, className, category, accent, scanning, style, id }: PanelProps) {
  return (
    <section
      id={id}
      className={cn("tn-panel", scanning && "tn-scanning overflow-hidden", className)}
      style={{ ...accentStyle(category, accent), ...style }}
    >
      {children}
    </section>
  );
}

interface PanelHeadProps {
  title: string;
  /** Small monospace annotation on the right, e.g. a count or timestamp. */
  meta?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PanelHead({ title, meta, icon, actions, className }: PanelHeadProps) {
  return (
    <header className={cn("tn-panel-head", className)}>
      <div className="flex min-w-0 items-center gap-2">
        {icon ? <span className="text-[var(--accent)] shrink-0">{icon}</span> : null}
        <h2 className="tn-label truncate !text-[var(--color-text-dim)]">{title}</h2>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {meta ? <span className="tn-meta">{meta}</span> : null}
        {actions}
      </div>
    </header>
  );
}

export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("tn-label", className)}>{children}</span>;
}

interface ChipProps {
  children: ReactNode;
  category?: CategoryId | null;
  accent?: string;
  className?: string;
  title?: string;
}

export function Chip({ children, category, accent, className, title }: ChipProps) {
  return (
    <span className={cn("tn-chip", className)} style={accentStyle(category, accent)} title={title}>
      {children}
    </span>
  );
}

/** Category badge — the primary way a category asserts its identity. */
export function CategoryTag({
  category,
  short = false,
  className,
}: {
  category: CategoryId;
  short?: boolean;
  className?: string;
}) {
  const meta = getCategory(category);
  return (
    <span
      className={cn(
        "tn-chip !border-l-2 !border-l-[var(--accent)] font-semibold",
        className,
      )}
      style={accentStyle(category)}
      title={meta.description}
    >
      {short ? meta.short : meta.label}
    </span>
  );
}

type DotTone = "online" | "degraded" | "offline" | "idle";

const DOT_ACCENT: Record<DotTone, string> = {
  online: "var(--color-neon)",
  degraded: "var(--color-amber)",
  offline: "var(--color-danger)",
  idle: "var(--color-text-mute)",
};

export function StatusDot({ tone, live = false }: { tone: DotTone; live?: boolean }) {
  return (
    <span
      className="tn-dot"
      data-live={live && tone === "online"}
      style={{ ["--accent" as string]: DOT_ACCENT[tone] }}
    />
  );
}

export function StatusLine({
  label,
  value,
  tone,
  live,
}: {
  label: string;
  value: string;
  tone: DotTone;
  live?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-1.5">
      <span className="flex items-center gap-2">
        <StatusDot tone={tone} live={live} />
        <span className="tn-label !text-[var(--color-text-dim)]">{label}</span>
      </span>
      <span
        className="tn-meta truncate text-right"
        style={{ color: DOT_ACCENT[tone] }}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * SIGNAL readout. Score drives both the number and the bar, and the band label
 * gives it meaning without the reader having to learn the scale.
 */
export function SignalMeter({
  score,
  showLabel = true,
  className,
}: {
  score: number;
  showLabel?: boolean;
  className?: string;
}) {
  const accent =
    score >= 85
      ? "var(--color-magenta)"
      : score >= 70
        ? "var(--color-cyan)"
        : score >= 50
          ? "var(--color-teal)"
          : "var(--color-text-mute)";

  return (
    <div className={cn("flex items-center gap-2", className)} style={{ ["--accent" as string]: accent }}>
      {showLabel ? <span className="tn-label">SIGNAL</span> : null}
      <div className="tn-bar w-10">
        <div className="tn-bar-fill" style={{ width: `${score}%` }} />
      </div>
      <span className="tn-num text-[11px] font-semibold" style={{ color: accent }}>
        {score}
      </span>
    </div>
  );
}

/** Segmented 0–10 meter used by the interest profile. */
export function SegmentMeter({
  value,
  max = 10,
  accent,
  className,
}: {
  value: number;
  max?: number;
  accent?: string;
  className?: string;
}) {
  return (
    <div className={cn("tn-meter", className)} style={accent ? { ["--accent" as string]: accent } : undefined}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className="tn-meter-seg" data-on={i < value} />
      ))}
    </div>
  );
}

/** Ruled key/value row for dense technical detail tables. */
export function DataRow({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4 border-b border-[var(--color-line)] px-3 py-1.5 last:border-b-0",
        className,
      )}
    >
      <span className="tn-label shrink-0">{label}</span>
      <span className="tn-meta min-w-0 text-right !text-[var(--color-text)]">{children}</span>
    </div>
  );
}

/** Marks records that came from the demo seed rather than a live feed. */
export function DemoBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn("tn-chip tn-hatch !text-[9px] font-bold", className)}
      style={{ ["--accent" as string]: "var(--color-amber)" }}
      title="Sample record from the demo seed — not real news. Run a feed sync to replace it."
    >
      DEMO
    </span>
  );
}

/** Section heading used between panel groups on long pages. */
export function SectionTitle({
  title,
  meta,
  accent,
  actions,
}: {
  title: string;
  meta?: string;
  accent?: string;
  actions?: ReactNode;
}) {
  return (
    <div
      className="mb-2 flex items-end justify-between gap-4 border-b border-[var(--color-line)] pb-1.5"
      style={accent ? { ["--accent" as string]: accent } : undefined}
    >
      <div className="flex items-baseline gap-3">
        <h2 className="tn-wordmark text-[13px] text-[var(--color-text)]">{title}</h2>
        {meta ? <span className="tn-meta">{meta}</span> : null}
      </div>
      {actions}
    </div>
  );
}
