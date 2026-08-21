import { Activity, Building2, GitMerge, Network, Sparkles, TrendingUp } from "lucide-react";
import Link from "next/link";

import { FeedItem } from "@/components/article/feed-item";
import { Sparkline } from "@/components/dashboard/sparkline";
import { PageHeader } from "@/components/layout/page-header";
import { Chip, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { VerificationBadge, verificationAccent } from "@/components/ui/source-badge";
import { EmptyState } from "@/components/ui/states";
import { getSessionUser } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { emergingTopics, foldVelocity } from "@/lib/intelligence/technology";
import { formatMomentum } from "@/lib/intelligence/signals";
import { isoDaysAgo, relativeAge } from "@/lib/utils";
import { tagHref } from "@/lib/search";

export const dynamic = "force-dynamic";
export const metadata = { title: "Technology Intelligence" };

/** Two 7-day windows: the comparison share of voice is built on. */
const PERIOD_DAYS = 14;
const HALF = PERIOD_DAYS / 2;

/** How recently a tag must have first appeared to count as emerging. */
const EMERGING_WINDOW_DAYS = 10;

/**
 * TECHNOLOGY INTELLIGENCE.
 *
 * Everything here is derived from `articles` + `article_tags` at request time —
 * there is no intelligence table, because the corpus already carries its own
 * history and a second copy could only drift from it.
 *
 * Two rules the page holds to:
 *
 *  1. Every claim carries its evidence. Each topic, organisation and
 *     relationship shows the article count behind it, the window it was
 *     measured over, and a link to those articles. Nothing asserts a trend
 *     the reader cannot click into.
 *
 *  2. Share of voice leads, raw momentum follows. Raw counts cannot separate a
 *     topic growing from the corpus growing, and on a feed that is still
 *     backfilling they routinely disagree about direction. Both are shown, and
 *     where they conflict the page says so rather than picking silently.
 *
 * Event intelligence is Phase 6. This links to /events; it does not rebuild it.
 */
export default async function IntelligencePage() {
  const user = await getSessionUser();
  const store = await getStore();

  const splitAt = isoDaysAgo(HALF);

  const [
    velocity,
    firstSeen,
    cooccurrence,
    important,
    totalArticles,
    savedIds,
    readIds,
    techEvents,
  ] = await Promise.all([
      // limitTags is generous because the organisation panel filters this same
      // series — a vendor outside the top handful of technologies still needs
      // its own row, and one query is cheaper than two.
      store.topicVelocity({ days: PERIOD_DAYS, bucket: "day", limitTags: 60 }),
      store.tagFirstSeen(),
      store.tagCooccurrence({ since: isoDaysAgo(PERIOD_DAYS), minCount: 3, limit: 24 }),
      store.listArticles({ rank: "signal", since: isoDaysAgo(HALF), limit: 6 }),
      store.totalArticles(),
      store.savedIds(user!.id),
      store.readIds(user!.id),
      // Discrete developments, not technology trends. The boundary is
      // deliberate: this page answers which technologies are moving; the
      // events surface answers what specific things happened and how well
      // established they are. This panel is a doorway, not a second copy.
      store.listTechEvents({ limit: 40 }),
    ]);

  const stats = foldVelocity(velocity, { splitAt, minCount: 2 });

  const technologies = stats.filter((s) => s.kind !== "organization").slice(0, 10);
  const organizations = stats.filter((s) => s.kind === "organization").slice(0, 8);
  const emerging = emergingTopics(firstSeen, {
    since: isoDaysAgo(EMERGING_WINDOW_DAYS),
    minMentions: 2,
    limit: 8,
  });

  // Where the two metrics disagree, that disagreement is itself the finding.
  const conflicted = stats.filter(
    (s) => s.momentum !== null && s.momentum > 0 && s.share !== null && !s.share.rising,
  );

  // How many events each tag appears in — the join between the two surfaces.
  // Counted from `tech_events.tags`, so a number here always corresponds to
  // events the reader can open.
  const eventsByTag = new Map<string, number>();
  for (const techEvent of techEvents.items) {
    for (const tag of new Set(techEvent.tags)) {
      eventsByTag.set(tag, (eventsByTag.get(tag) ?? 0) + 1);
    }
  }

  // Most significant recent developments, newest-updated first within score.
  const activeDevelopments = [...techEvents.items]
    .sort(
      (a, b) =>
        b.importance_score - a.importance_score ||
        b.last_update_at.localeCompare(a.last_update_at),
    )
    .slice(0, 6);

  const windowTotal = stats[0]?.window_total ?? 0;
  const priorWindowTotal = stats[0]?.prior_window_total ?? 0;
  const measurable = windowTotal > 0 && priorWindowTotal > 0;

  return (
    <>
      <PageHeader
        title="TECHNOLOGY INTELLIGENCE"
        subtitle={`DERIVED FROM ${totalArticles} ARTICLES // ${PERIOD_DAYS} DAY PERIOD`}
        meta={
          <>
            <Chip accent="var(--color-cyan)">
              {windowTotal} ARTICLES · LAST {HALF}D
            </Chip>
            <Chip accent="var(--color-text-dim)">
              {priorWindowTotal} · PRIOR {HALF}D
            </Chip>
            {conflicted.length ? (
              <Chip accent="var(--color-amber)">{conflicted.length} METRIC CONFLICTS</Chip>
            ) : null}
          </>
        }
        actions={
          <Link href="/events" className="tn-btn">
            EVENTS
          </Link>
        }
      />

      {/* ---------- how much confidence this page supports ---------- */}
      <div className="border-b border-[var(--color-line)] bg-[var(--color-abyss)] px-3 py-2.5 sm:px-5">
        <p className="tn-label !normal-case !tracking-normal !text-[11px] leading-relaxed">
          {measurable ? (
            <>
              Measured over {windowTotal} articles in the last {HALF} days against{" "}
              {priorWindowTotal} in the {HALF} before. Share of voice is each topic&apos;s
              percentage of those totals — it is the metric to read when the two windows differ
              in size, which here they do. Raw momentum compares mention counts only and will
              overstate every topic while the corpus is still filling.
            </>
          ) : (
            <>
              Not enough history to compare two windows yet. Counts below are real; anything
              framed as a change is not measurable until the corpus spans {PERIOD_DAYS} days.
            </>
          )}{" "}
          &quot;First seen&quot; means first seen in this corpus, not first in the world.
        </p>
      </div>

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-3">
          {/* ---------------- trending technologies ---------------- */}
          <Panel accent="var(--color-magenta)">
            <PanelHead
              title="TRENDING TECHNOLOGIES"
              icon={<TrendingUp size={12} />}
              meta={`SHARE OF VOICE · ${HALF}D vs ${HALF}D`}
            />
            {technologies.length === 0 ? (
              <EmptyState
                title="NOT ENOUGH TAGGED ARTICLES"
                message="Technology trends need articles carrying technology tags. Run a sync to fill the window."
                action={{ label: "OPEN SOURCES", href: "/sources" }}
              />
            ) : (
              <ul>
                {technologies.map((topic) => {
                  const momentum =
                    topic.momentum === null
                      ? null
                      : formatMomentum({
                          momentum: topic.momentum,
                          prior_count: topic.prior_count,
                        });
                  const disagrees =
                    topic.momentum !== null && topic.momentum > 0 && topic.share !== null
                      ? !topic.share.rising
                      : false;

                  return (
                    <li key={topic.tag} style={accentStyle(null, "var(--color-magenta)")}>
                      <Link
                        href={tagHref(topic.tag)}
                        className="tn-row block border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="truncate text-[12.5px] font-medium text-[var(--color-text)]">
                            {topic.tag}
                          </span>
                          {topic.share ? (
                            <span
                              className="tn-num shrink-0 text-[11px] font-semibold"
                              style={{
                                color: topic.share.rising
                                  ? "var(--color-neon)"
                                  : "var(--color-danger)",
                              }}
                              title={`${topic.count} of ${topic.window_total} articles now vs ${topic.prior_count} of ${topic.prior_window_total} before`}
                            >
                              {topic.share.now}% {topic.share.rising ? "↑" : "↓"}
                              {Math.abs(topic.share.deltaPct)}%
                            </span>
                          ) : (
                            <span className="tn-num shrink-0 text-[10px] text-[var(--color-cyan)]">
                              NEW
                            </span>
                          )}
                        </div>

                        <div className="mt-1.5 flex items-center gap-2.5">
                          <Sparkline
                            points={topic.series}
                            className="w-24 shrink-0"
                            title={`${topic.series.length} daily buckets`}
                          />
                          <span className="tn-meta truncate !text-[10px]">
                            {topic.count} MENTIONS · WAS {topic.prior_count}
                            {momentum ? ` · RAW ${momentum.label}` : ""}
                            {eventsByTag.get(topic.tag)
                              ? ` · ${eventsByTag.get(topic.tag)} EVENT${
                                  eventsByTag.get(topic.tag) === 1 ? "" : "S"
                                }`
                              : ""}
                          </span>
                        </div>

                        {disagrees ? (
                          <p className="tn-label mt-1 !normal-case !tracking-normal !text-[10px] !text-[var(--color-amber)]">
                            Raw momentum reads as rising, but its share of coverage fell — the
                            corpus grew faster than this topic did.
                          </p>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          {/* ---------------- relationships ---------------- */}
          <Panel accent="var(--color-teal)">
            <PanelHead
              title="TECHNOLOGY RELATIONSHIPS"
              icon={<Network size={12} />}
              meta={`CO-OCCURRENCE · ${PERIOD_DAYS}D`}
            />
            {cooccurrence.length === 0 ? (
              <EmptyState
                title="NO RELATIONSHIPS ABOVE THRESHOLD"
                message="A pair needs at least 3 shared articles in the window before it is worth calling a relationship."
              />
            ) : (
              <>
                <div className="grid gap-px bg-[var(--color-line)] p-px sm:grid-cols-2">
                  {cooccurrence.map((edge) => (
                    <div
                      key={`${edge.tag_a}|${edge.tag_b}`}
                      className="flex items-center justify-between gap-2 bg-[var(--color-abyss)] px-3 py-2"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 text-[11.5px]">
                        <Link
                          href={tagHref(edge.tag_a)}
                          className="truncate text-[var(--color-text)] hover:text-[var(--color-teal)]"
                        >
                          {edge.tag_a}
                        </Link>
                        <GitMerge size={9} className="shrink-0 text-[var(--color-text-mute)]" />
                        <Link
                          href={tagHref(edge.tag_b)}
                          className="truncate text-[var(--color-text)] hover:text-[var(--color-teal)]"
                        >
                          {edge.tag_b}
                        </Link>
                      </span>
                      {/* Falls back to the tag's canonical page if an edge
                          somehow carries no sample, rather than linking to
                          /article/undefined. */}
                      <Link
                        href={
                          edge.sample_article_ids[0]
                            ? `/article/${edge.sample_article_ids[0]}`
                            : tagHref(edge.tag_a)
                        }
                        className="tn-num shrink-0 text-[11px] font-semibold text-[var(--color-teal)]"
                        title={`${edge.pair_count} shared articles — open the strongest`}
                      >
                        {edge.pair_count}
                      </Link>
                    </div>
                  ))}
                </div>
                <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
                  Each number is how many articles in the last {PERIOD_DAYS} days carried both
                  tags. Click it to open the highest-signal one.
                </p>
              </>
            )}
          </Panel>

          {/* ---------------- important supporting articles ---------------- */}
          <Panel accent="var(--color-cyan)">
            <PanelHead
              title="IMPORTANT ARTICLES"
              icon={<Activity size={12} />}
              meta={`TOP SIGNAL · ${HALF}D`}
              actions={
                <Link href="/feed" className="tn-btn !border-transparent">
                  FEED
                </Link>
              }
            />
            {important.items.length === 0 ? (
              <EmptyState
                title="NOTHING IN THE WINDOW"
                message="No articles published in the last week. Run a sync."
                action={{ label: "OPEN SOURCES", href: "/sources" }}
              />
            ) : (
              important.items.map((article, index) => (
                <FeedItem
                  key={article.id}
                  article={article}
                  rank={index + 1}
                  saved={savedIds.has(article.id)}
                  read={readIds.has(article.id)}
                />
              ))
            )}
          </Panel>
        </div>

        {/* ---------------- rail ---------------- */}
        <div className="flex min-w-0 flex-col gap-3">
          {/* ---------------- active developments ---------------- */}
          <Panel accent="var(--color-violet)">
            <PanelHead
              title="ACTIVE DEVELOPMENTS"
              icon={<GitMerge size={12} />}
              meta={`${techEvents.total} EVENTS`}
              actions={
                <Link href="/events" className="tn-btn !border-transparent !py-0.5">
                  ALL
                </Link>
              }
            />
            {activeDevelopments.length === 0 ? (
              <p className="tn-meta px-3 py-5 text-center">
                No cross-source events yet. One forms when two different sources report the same
                development.
              </p>
            ) : (
              <ul>
                {activeDevelopments.map((techEvent) => (
                  <li key={techEvent.id} style={accentStyle(null, verificationAccent(techEvent.verification))}>
                    <Link
                      href={`/events/${techEvent.id}`}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
                    >
                      <span className="mb-1 flex flex-wrap items-center gap-1.5">
                        <VerificationBadge state={techEvent.verification} />
                        <span className="tn-meta !text-[10px]">
                          {techEvent.member_count} REPORTS ·{" "}
                          {relativeAge(techEvent.last_update_at)} AGO
                        </span>
                        <span className="tn-num ml-auto text-[10px] font-semibold text-[var(--accent)]">
                          {techEvent.importance_score}
                        </span>
                      </span>
                      <span className="line-clamp-2 text-[12px] leading-snug text-[var(--color-text-dim)]">
                        {techEvent.title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
              Specific developments corroborated across sources — distinct from the trends above,
              which measure how much coverage a technology is getting overall.
            </p>
          </Panel>

          {/* ---------------- emerging ---------------- */}
          <Panel accent="var(--color-neon)">
            <PanelHead
              title="EMERGING"
              icon={<Sparkles size={12} />}
              meta={`FIRST SEEN < ${EMERGING_WINDOW_DAYS}D`}
            />
            {emerging.length === 0 ? (
              <p className="tn-meta px-3 py-6 text-center">
                No technology entered the corpus in the last {EMERGING_WINDOW_DAYS} days.
              </p>
            ) : (
              <ul>
                {emerging.map((row) => (
                  <li key={row.tag} style={accentStyle(null, "var(--color-neon)")}>
                    <Link
                      href={tagHref(row.tag)}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate text-[12px] text-[var(--color-text)]">
                          {row.tag}
                        </span>
                        <span className="tn-num shrink-0 text-[10px] text-[var(--color-neon)]">
                          {row.total_mentions}
                        </span>
                      </div>
                      <span className="tn-label !text-[9px]">
                        FIRST SEEN {relativeAge(row.first_seen_at)} AGO · LAST{" "}
                        {relativeAge(row.last_seen_at)} AGO
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
              New to this corpus, which is not the same as new to the world — a feed that only
              recently started covering something will surface it here.
            </p>
          </Panel>

          {/* ---------------- organizations ---------------- */}
          <Panel accent="var(--color-violet)">
            <PanelHead
              title="ORGANIZATION ACTIVITY"
              icon={<Building2 size={12} />}
              meta={`${HALF}D vs ${HALF}D`}
            />
            {organizations.length === 0 ? (
              <p className="tn-meta px-3 py-6 text-center">
                No tracked organisation was mentioned enough times in the window to measure.
              </p>
            ) : (
              <ul>
                {organizations.map((org) => (
                  <li key={org.tag} style={accentStyle(null, "var(--color-violet)")}>
                    <Link
                      href={tagHref(org.tag)}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate text-[12px] font-medium text-[var(--color-text)]">
                          {org.tag}
                        </span>
                        {org.share ? (
                          <span
                            className="tn-num shrink-0 text-[10.5px] font-semibold"
                            style={{
                              color: org.share.rising
                                ? "var(--color-neon)"
                                : "var(--color-danger)",
                            }}
                            title={`${org.count} of ${org.window_total} articles now vs ${org.prior_count} of ${org.prior_window_total} before`}
                          >
                            {org.share.now}%
                          </span>
                        ) : (
                          <span className="tn-num shrink-0 text-[10px] text-[var(--color-cyan)]">
                            NEW
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <Sparkline points={org.series} className="w-16 shrink-0" />
                        <span className="tn-meta truncate !text-[10px]">
                          {org.count} MENTIONS · WAS {org.prior_count}
                          {eventsByTag.get(org.tag)
                            ? ` · ${eventsByTag.get(org.tag)} EVENT${
                                eventsByTag.get(org.tag) === 1 ? "" : "S"
                              }`
                            : ""}
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
