import { Activity } from "lucide-react";
import Link from "next/link";

import { Chip, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { getCategory, isCategoryId } from "@/lib/categories";
import type { CategoryId, TopicAffinity } from "@/lib/types";
import { cn, relativeAge } from "@/lib/utils";
import { tagHref } from "@/lib/search";

/**
 * TECHNOLOGY AFFINITY — what you demonstrably engage with.
 *
 * Distinct from the interest profile in Settings, which is what you *declared*.
 * Both are shown because they answer different questions, and where they
 * disagree that is worth seeing rather than hiding behind one blended number.
 *
 * Bars are relative to your strongest interest, so the top row is always 100.
 * The interaction count sits alongside, because a 92 built from three clicks
 * means something very different from a 92 built from sixty.
 */
export function AffinityPanel({
  affinity,
  limit = 8,
  className,
}: {
  affinity: TopicAffinity[];
  limit?: number;
  className?: string;
}) {
  const categories = affinity.filter((entry) => entry.kind === "category").slice(0, limit);
  const tags = affinity.filter((entry) => entry.kind === "tag").slice(0, 10);
  const totalInteractions = affinity
    .filter((entry) => entry.kind === "category")
    .reduce((sum, entry) => sum + entry.interactions, 0);

  return (
    <Panel className={className} accent="var(--color-neon)">
      <PanelHead
        title="TECHNOLOGY AFFINITY"
        icon={<Activity size={12} />}
        meta={totalInteractions ? `${totalInteractions} INTERACTIONS` : "LEARNING"}
      />

      {categories.length === 0 ? (
        <div className="px-3 py-5">
          <p className="tn-meta">
            Nothing learned yet. Reading, saving, asking the AI and building projects all teach
            this — the profile appears after a few interactions.
          </p>
          <p className="tn-label mt-2 !normal-case !tracking-normal">
            Until then, ranking uses the interest profile you set in Settings.
          </p>
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-2 p-3">
            {categories.map((entry) => {
              const category = isCategoryId(entry.topic) ? (entry.topic as CategoryId) : null;
              const meta = category ? getCategory(category) : null;
              return (
                <li key={entry.topic} style={accentStyle(category)}>
                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    {category ? (
                      <Link
                        href={`/feed?category=${entry.topic.toLowerCase().replace(/_/g, "-")}`}
                        className="tn-label truncate !text-[var(--accent)] transition-opacity hover:opacity-80"
                      >
                        {meta?.label ?? entry.topic}
                      </Link>
                    ) : (
                      <span className="tn-label truncate !text-[var(--accent)]">{entry.topic}</span>
                    )}
                    <span className="flex shrink-0 items-baseline gap-2">
                      <span className="tn-label !text-[9px]">{entry.interactions}×</span>
                      <span className="tn-num text-[12px] font-semibold text-[var(--accent)]">
                        {entry.score}
                      </span>
                    </span>
                  </div>
                  {/* A continuous bar rather than the settings meter: this is a
                      measurement, not a control the user sets. */}
                  <div className="tn-bar">
                    <div className="tn-bar-fill" style={{ width: `${entry.score}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>

          {tags.length ? (
            <div className="border-t border-[var(--color-line)] p-3">
              <p className="tn-label mb-1.5">TECHNOLOGIES YOU ENGAGE WITH</p>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((entry) => (
                  <Link key={entry.topic} href={tagHref(entry.topic)}>
                    <Chip
                      accent="var(--color-neon)"
                      title={`${entry.interactions} interaction(s) · last ${relativeAge(entry.last_interaction_at)} ago`}
                    >
                      {entry.topic}
                      <span className="tn-num ml-1 !text-[9px] opacity-70">{entry.score}</span>
                    </Chip>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          <p
            className={cn(
              "tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal",
            )}
          >
            Scored relative to your strongest interest, with older activity decaying by half every
            three weeks. Technology interest only — nothing else is modelled.
          </p>
        </>
      )}
    </Panel>
  );
}
