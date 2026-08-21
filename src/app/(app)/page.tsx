import { FlaskConical, GitMerge, Layers, Radio, Sparkles, Sunrise } from "lucide-react";
import Link from "next/link";

import { ArticleRow } from "@/components/article/article-card";
import { FeedItem } from "@/components/article/feed-item";
import { RankingReasons } from "@/components/article/ranking-reasons";
import { AffinityPanel } from "@/components/dashboard/affinity-panel";
import { FeedQualityStrip } from "@/components/dashboard/feed-quality-strip";
import { SignalsPanel } from "@/components/dashboard/signals-panel";
import { VerificationBadge, verificationAccent } from "@/components/ui/source-badge";
import { XSignalsPanel } from "@/components/x/x-signals-panel";
import { StatusTiles } from "@/components/dashboard/status-tiles";
import { PageHeader } from "@/components/layout/page-header";
import { SyncBoot } from "@/components/sync-boot";
import {
  Chip,
  Panel,
  PanelHead,
  SegmentMeter,
  accentStyle,
} from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/states";
import { getSessionUser } from "@/lib/auth";
import { CATEGORIES, categorySlug, getCategory } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { categoryVolume, computeSignals } from "@/lib/intelligence/signals";
import { buildForYouContext } from "@/lib/intelligence/for-you";
import {
  diversify,
  feedQuality,
  interestProfile,
  rankArticles,
} from "@/lib/intelligence/ranking";
import { getSystemStatus } from "@/lib/system-status";
import { isoDaysAgo, relativeAge } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata = { title: "Dashboard" };

/**
 * The command centre.
 *
 * Left column carries the news the user came for (TOP HEADLINES → FOR YOU);
 * the right rail carries the derived intelligence (signals, category volume,
 * research, interest profile). Everything is computed from one corpus read.
 */
export default async function DashboardPage() {
  const user = await getSessionUser();
  const store = await getStore();

  const [
    status,
    headlines,
    recent,
    preferences,
    savedIds,
    readIds,
    papers,
    techEvents,
    storedSignals,
    forYouInputs,
  ] = await Promise.all([
    getSystemStatus(store),
    // No source_type filter: TOP HEADLINES is the unified feed, X included.
    store.listArticles({ limit: 8, rank: "signal", since: isoDaysAgo(4) }),
    // This read serves category volume and the FOR YOU ranker. It stays at 21
    // days because the affinity model decays over 30 — a shorter window would
    // quietly drop the reading history that personalization is built on.
    store.recentArticles(isoDaysAgo(21), 400),
    store.getPreferences(user!.id),
    store.savedIds(user!.id),
    store.readIds(user!.id),
    store.listPapers({ limit: 5 }),
    store.listTechEvents({ limit: 5 }),
    store.listSignals(8),
    // FOR YOU reads its own window rather than reusing the 21-day slice above.
    // That slice is capped, and filtering a capped read down to five days
    // silently dropped the oldest articles in the very window being ranked.
    buildForYouContext(store, user!.id),
  ]);

  // X posts for the LIVE SIGNALS rail, ranked by signal within the last 3 days.
  const xSignals = recent
    .filter((a) => a.source_type === "X" && a.published_at >= isoDaysAgo(3))
    .sort((a, b) => b.importance_score - a.importance_score)
    .slice(0, 5);

  // Signals are materialized by the ingestion run. Falling back to an on-the-fly
  // computation covers the window between a clean checkout and the first sync,
  // so the panel is never empty just because the snapshot has not been written.
  const signals = storedSignals.length
    ? storedSignals
    : computeSignals(recent, { windowDays: 7, limit: 8 });

  const volume = categoryVolume(recent.filter((a) => a.published_at >= isoDaysAgo(7)));

  // Ranked, then diversified as a separate pass, then trimmed to the rail.
  const forYouRanked = rankArticles(forYouInputs.articles, forYouInputs.context);
  const forYou = diversify(forYouRanked).slice(0, 8);
  const quality = feedQuality(forYou, 8);

  const interests = interestProfile(preferences).slice(0, 6);

  // Reading the clock is exactly right here: this is a per-request server render
  // deciding whether the corpus is stale, not a client render that must stay pure.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const lastSyncAt = status.sync.last_sync ? new Date(status.sync.last_sync).getTime() : 0;
  const stale = !status.sync.last_sync || now - lastSyncAt > 6 * 3600_000;

  return (
    <>
      <PageHeader
        title={
          <>
            TECH<span className="text-[var(--color-cyan)]">{"//"}</span>NEXUS
          </>
        }
        subtitle="PERSONAL TECHNOLOGY INTELLIGENCE SYSTEM"
        meta={
          <>
            <Chip accent="var(--color-cyan)">OPERATOR: {preferences.display_name ?? user!.display_name}</Chip>
            <Chip accent="var(--color-neon)">{recent.length} ARTICLES / 21D</Chip>
            <Chip accent="var(--color-violet)">
              {status.ai_engine.online ? "AI LIVE" : "AI HEURISTIC"}
            </Chip>
          </>
        }
        actions={
          <>
            <Link href="/briefing" className="tn-btn">
              <Sunrise size={11} />
              DAILY BRIEF
            </Link>
            <Link href="/ai" className="tn-btn tn-btn-primary" style={accentStyle(null, "var(--color-cyan)")}>
              <Sparkles size={11} />
              ASK TECH//AI
            </Link>
          </>
        }
      />

      <SyncBoot stale={stale} />
      <StatusTiles status={status} />

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* ---------------- primary column ---------------- */}
        <div className="flex min-w-0 flex-col gap-3">
          <Panel accent="var(--color-cyan)">
            <PanelHead
              title="TOP HEADLINES"
              icon={<Radio size={12} />}
              meta={`${headlines.total} IN WINDOW`}
              actions={
                <Link href="/feed" className="tn-btn !py-0.5">
                  ALL
                </Link>
              }
            />
            {headlines.items.length === 0 ? (
              <EmptyState
                title="NO ARTICLES YET"
                message="The corpus is empty. Run a feed sync to pull from 35 live engineering sources."
                action={{ label: "OPEN SOURCES", href: "/sources" }}
              />
            ) : (
              headlines.items.map((article, index) => (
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

          <Panel accent="var(--color-violet)">
            <PanelHead
              title="FOR YOU // INTELLIGENCE FEED"
              icon={<Sparkles size={12} />}
              meta={`${forYouInputs.considered} CONSIDERED`}
              actions={
                <>
                  <Link href="/feed?rank=for-you" className="tn-btn !py-0.5">
                    FULL FEED
                  </Link>
                  <Link href="/settings" className="tn-btn !py-0.5">
                    TUNE
                  </Link>
                </>
              }
            />
            <FeedQualityStrip quality={quality} />
            {forYou.length === 0 ? (
              <EmptyState
                title="NOTHING RANKED YET"
                message="Once the feed has recent articles, this panel ranks them against your interest profile and reading history."
                action={{ label: "SET INTERESTS", href: "/settings" }}
              />
            ) : (
              forYou.map((ranked, index) => (
                <div key={ranked.article.id}>
                  <FeedItem
                    article={ranked.article}
                    rank={index + 1}
                    saved={savedIds.has(ranked.article.id)}
                    read={readIds.has(ranked.article.id)}
                  />
                  <div className="border-b border-[var(--color-line)] px-3 pb-2 sm:px-4">
                    <span className="tn-label !text-[9px]">WHY AM I SEEING THIS?</span>
                    <RankingReasons reasons={ranked.reasons} />
                  </div>
                </div>
              ))
            )}
          </Panel>
        </div>

        {/* ---------------- intelligence rail ---------------- */}
        <div className="flex min-w-0 flex-col gap-3">
          <XSignalsPanel
            posts={xSignals}
            status={status.x_engine}
            savedIds={savedIds}
            readIds={readIds}
          />

          <Panel accent="var(--color-violet)">
            <PanelHead
              title="TECH//EVENTS"
              icon={<GitMerge size={12} />}
              meta={`${techEvents.total} CLUSTERED`}
              actions={
                <Link href="/events" className="tn-btn !py-0.5">
                  ALL
                </Link>
              }
            />
            {techEvents.items.length === 0 ? (
              <p className="tn-meta px-3 py-5 text-center">
                No cross-source events yet. One forms when two different sources report the same
                development.
              </p>
            ) : (
              <ul>
                {techEvents.items.map((event) => (
                  <li key={event.id}>
                    <Link
                      href={`/events/${event.id}`}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
                      style={accentStyle(null, verificationAccent(event.verification))}
                    >
                      <span className="mb-1 flex flex-wrap items-center gap-1.5">
                        <VerificationBadge state={event.verification} />
                        <span className="tn-meta !text-[10px]">
                          {event.member_count} SOURCES · {relativeAge(event.last_update_at)} AGO
                        </span>
                      </span>
                      <span className="line-clamp-2 text-[12.5px] leading-snug text-[var(--color-text-dim)]">
                        {event.title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <SignalsPanel signals={signals} windowDays={7} />

          <Panel accent="var(--color-teal)">
            <PanelHead title="CATEGORY VOLUME" icon={<Layers size={12} />} meta="7D" />
            {volume.length === 0 ? (
              <p className="tn-meta px-3 py-5 text-center">No articles in the last 7 days.</p>
            ) : (
              <ul className="p-2">
                {volume.slice(0, 10).map(({ category, count }) => {
                  const meta = getCategory(category);
                  const max = volume[0].count || 1;
                  return (
                    <li key={category} style={accentStyle(category)}>
                      <Link
                        href={`/topics/${categorySlug(category)}`}
                        className="flex items-center gap-2 px-1 py-1 transition-opacity hover:opacity-80"
                      >
                        <span className="tn-label w-[104px] shrink-0 truncate !text-[var(--accent)]">
                          {meta.label}
                        </span>
                        <span className="tn-bar flex-1">
                          <span
                            className="tn-bar-fill"
                            style={{ width: `${Math.round((count / max) * 100)}%` }}
                          />
                        </span>
                        <span className="tn-num w-6 shrink-0 text-right text-[10px] text-[var(--color-text-dim)]">
                          {count}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          {/* The same learned profile the ranker used, so the panel and the
              feed can never describe different states. */}
          <AffinityPanel affinity={forYouInputs.context.affinity} />

          <Panel accent="var(--color-magenta)">
            <PanelHead
              title="INTEREST PROFILE"
              meta="0—10"
              actions={
                <Link href="/settings" className="tn-btn !py-0.5">
                  EDIT
                </Link>
              }
            />
            <ul className="flex flex-col gap-2 p-3">
              {interests.map(({ category, weight }) => (
                <li key={category} style={accentStyle(category)}>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="tn-label !text-[var(--accent)]">
                      {getCategory(category).label}
                    </span>
                    <span className="tn-num text-[10px] text-[var(--color-text-dim)]">{weight}</span>
                  </div>
                  <SegmentMeter value={weight} />
                </li>
              ))}
            </ul>
          </Panel>

          <Panel accent="var(--color-electric)">
            <PanelHead
              title="LATEST RESEARCH"
              icon={<FlaskConical size={12} />}
              meta={`${papers.total} PAPERS`}
              actions={
                <Link href="/research" className="tn-btn !py-0.5">
                  ALL
                </Link>
              }
            />
            {papers.items.length === 0 ? (
              <p className="tn-meta px-3 py-5 text-center">No papers ingested yet.</p>
            ) : (
              <ul>
                {papers.items.map((paper) => (
                  <li key={paper.id}>
                    <Link
                      href={`/research/${paper.id}`}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                      style={accentStyle(null, "var(--color-electric)")}
                    >
                      <span className="mb-0.5 flex items-center gap-2">
                        <span className="tn-label !text-[var(--color-electric)]">
                          {paper.primary_category}
                        </span>
                        <span className="tn-meta !text-[10px]">
                          {relativeAge(paper.published_at)} AGO
                        </span>
                      </span>
                      <span className="line-clamp-2 text-[12px] leading-snug text-[var(--color-text-dim)]">
                        {paper.title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel accent="var(--color-amber)">
            <PanelHead title="RECENTLY INGESTED" meta="NEWEST FIRST" />
            {recent.slice(0, 8).map((article, index) => (
              <ArticleRow key={article.id} article={article} index={index + 1} />
            ))}
          </Panel>
        </div>
      </div>

      <CategoryStrip />
    </>
  );
}

/** Footer strip giving one-click access to all 17 categories. */
function CategoryStrip() {
  return (
    <div className="border-t border-[var(--color-line)] px-3 py-4 sm:px-5">
      <p className="tn-label mb-2">ALL CATEGORIES</p>
      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map((category) => (
          <Link key={category.id} href={`/topics/${categorySlug(category.id)}`}>
            <Chip category={category.id} title={category.description}>
              {category.label}
            </Chip>
          </Link>
        ))}
      </div>
    </div>
  );
}
