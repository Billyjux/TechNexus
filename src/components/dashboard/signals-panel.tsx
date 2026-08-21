import { TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";

import { Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { getCategory } from "@/lib/categories";
import { formatMomentum } from "@/lib/intelligence/signals";
import type { TechnologySignal } from "@/lib/types";
import { cn, relativeAge } from "@/lib/utils";
import { tagHref } from "@/lib/search";

/**
 * TECHNOLOGY SIGNALS.
 *
 * The percentage is real: mentions this window versus the previous window of
 * equal length. The raw count sits next to it so a big percentage off a tiny
 * base is obvious rather than misleading.
 */
export function SignalsPanel({
  signals,
  windowDays,
  className,
}: {
  signals: TechnologySignal[];
  windowDays: number;
  className?: string;
}) {
  const max = Math.max(1, ...signals.map((s) => s.count));

  // Snapshots are written by the ingestion run, so the panel states when it was
  // measured rather than implying it is live to the second.
  const computedAt = signals.find((s) => s.computed_at)?.computed_at;

  return (
    <Panel className={className} accent="var(--color-magenta)">
      <PanelHead
        title="TECHNOLOGY SIGNALS"
        meta={computedAt ? `${windowDays}D · ${relativeAge(computedAt)} AGO` : `${windowDays}D WINDOW`}
        icon={<TrendingUp size={12} />}
      />

      {signals.length === 0 ? (
        <p className="tn-meta px-3 py-6 text-center">
          Not enough articles yet to measure momentum. Run a sync.
        </p>
      ) : (
        <ul>
          {signals.map((signal) => {
            const meta = getCategory(signal.category);
            // null = no prior window, so there is no ratio to state. Saying NEW
            // is the honest reading; a percentage there would be fabricated.
            const trend = formatMomentum(signal);
            const isNew = trend === null;
            const rising = trend?.rising ?? true;
            return (
              <li key={signal.topic} style={accentStyle(signal.category)}>
                <Link
                  href={tagHref(signal.topic)}
                  className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-[12.5px] font-medium text-[var(--color-text)]">
                      {signal.topic}
                    </span>
                    {isNew ? (
                      <span
                        className="tn-num shrink-0 text-[10px] font-semibold text-[var(--color-cyan)]"
                        title="No mentions in the previous window — momentum cannot be measured yet"
                      >
                        NEW
                      </span>
                    ) : (
                      <span
                        className={cn(
                          "tn-num flex shrink-0 items-center gap-1 text-[11px] font-semibold",
                          rising ? "text-[var(--color-neon)]" : "text-[var(--color-danger)]",
                        )}
                        title={`${signal.count} mentions this window vs ${signal.prior_count} in the previous one`}
                      >
                        {rising ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
                        {trend.label}
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="tn-bar flex-1">
                      <div
                        className="tn-bar-fill"
                        style={{ width: `${Math.round((signal.count / max) * 100)}%` }}
                      />
                    </div>
                    <span className="tn-meta shrink-0 !text-[10px]">
                      {signal.count} MENTIONS · {meta.short}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
