import { Activity, Building2, GitMerge, Network, Sparkles } from "lucide-react";
import Link from "next/link";

import { FeedItem } from "@/components/article/feed-item";
import { Sparkline } from "@/components/dashboard/sparkline";
import { PageHeader } from "@/components/layout/page-header";
import { CategoryTag, Chip, DataRow, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { VerificationBadge, verificationAccent } from "@/components/ui/source-badge";
import { EmptyState } from "@/components/ui/states";
import { tagKind } from "@/lib/ingest/classify";
import { formatShare } from "@/lib/intelligence/signals";
import { entityHref } from "@/lib/search";
import type {
  Article,
  EntityProfile,
  TechnologySignal,
  TopicVelocityPoint,
} from "@/lib/types";
import { relativeAge } from "@/lib/utils";

/**
 * Shared rendering for a technology or organisation entity.
 *
 * One component for both kinds because the panels are the same question asked
 * of the same data — what is this, how active is it, what does it appear
 * alongside, and which articles say so. The kind only changes the accent, the
 * labelling and which related tags lead. A second layout would be a second
 * design system for no gain.
 *
 * Every figure comes from `entityProfile` (article counts, first/last seen,
 * co-occurrence, events), the materialized signal snapshot (share of voice) or
 * the velocity series. Nothing is computed for display.
 */
export function EntityView({
  profile,
  articles,
  velocity,
  signal,
  windowDays,
}: {
  profile: EntityProfile;
  articles: Article[];
  velocity: TopicVelocityPoint[];
  signal: TechnologySignal | null;
  windowDays: number;
}) {
  const kind = tagKind(profile.tag);
  const isOrg = kind === "organization";
  const accent = isOrg ? "var(--color-violet)" : "var(--color-magenta)";
  const share = signal ? formatShare(signal) : null;

  // Related tags split by the single registry — never re-listed here.
  const relatedOrgs = profile.related.filter((r) => tagKind(r.tag) === "organization");
  const relatedTech = profile.related.filter((r) => tagKind(r.tag) !== "organization");

  const series = velocity
    .filter((point) => point.tag === profile.tag)
    .map((point) => ({ bucket_start: point.bucket_start, mentions: point.mentions }));

  const trend =
    profile.articles_prior_7d > 0
      ? Math.round(
          ((profile.articles_7d - profile.articles_prior_7d) / profile.articles_prior_7d) * 100,
        )
      : null;

  return (
    <>
      <PageHeader
        title={profile.tag}
        subtitle={isOrg ? "ORGANIZATION" : "TECHNOLOGY"}
        meta={
          <>
            <Chip accent={accent}>{profile.article_count} ARTICLES</Chip>
            {profile.events.length ? (
              <Chip accent="var(--color-neon)">{profile.events.length} EVENTS</Chip>
            ) : null}
            {share ? (
              <Chip accent={share.rising ? "var(--color-neon)" : "var(--color-danger)"}>
                {share.label} SHARE
              </Chip>
            ) : null}
          </>
        }
        actions={
          <Link href={`/feed?tag=${encodeURIComponent(profile.tag)}`} className="tn-btn">
            OPEN IN FEED
          </Link>
        }
      />

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-3">
          {/* ---------- activity ---------- */}
          <Panel accent={accent}>
            <PanelHead
              title="ACTIVITY"
              icon={<Activity size={12} />}
              meta={`${windowDays}D SERIES`}
            />
            <div className="p-3">
              {series.length ? (
                <Sparkline
                  points={series}
                  className="h-10 w-full"
                  title={`${series.length} daily buckets`}
                />
              ) : (
                <p className="tn-meta py-3 text-center">
                  No mentions inside the {windowDays}-day velocity window.
                </p>
              )}
            </div>
            <DataRow label="ARTICLES, LAST 7D">{profile.articles_7d}</DataRow>
            <DataRow label="PREVIOUS 7D">
              {profile.articles_prior_7d}
              {trend !== null ? (
                <span
                  className="tn-num ml-2 !text-[10px]"
                  style={{ color: trend >= 0 ? "var(--color-neon)" : "var(--color-danger)" }}
                >
                  {trend >= 0 ? "↑" : "↓"}
                  {Math.abs(trend)}%
                </span>
              ) : null}
            </DataRow>
            {share ? (
              <DataRow label="SHARE OF VOICE">
                {share.label} <span className="!text-[10px]">({share.detail})</span>
              </DataRow>
            ) : null}
            <DataRow label="FIRST SEEN">
              {profile.first_seen_at ? `${relativeAge(profile.first_seen_at)} ago` : "—"}
            </DataRow>
            <DataRow label="LAST SEEN">
              {profile.last_seen_at ? `${relativeAge(profile.last_seen_at)} ago` : "—"}
            </DataRow>
            <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
              Counts are articles in this corpus carrying the {profile.tag} tag. &quot;First
              seen&quot; means first seen here, not first in the world.
            </p>
          </Panel>

          {/* ---------- articles ---------- */}
          <Panel accent="var(--color-cyan)">
            <PanelHead
              title="IMPORTANT ARTICLES"
              icon={<Sparkles size={12} />}
              meta="TOP SIGNAL"
              actions={
                <Link
                  href={`/feed?tag=${encodeURIComponent(profile.tag)}`}
                  className="tn-btn !border-transparent !py-0.5"
                >
                  ALL
                </Link>
              }
            />
            {articles.length === 0 ? (
              <EmptyState
                title="NO ARTICLES"
                message="Nothing in the corpus carries this tag yet."
                action={{ label: "OPEN FEED", href: "/feed" }}
              />
            ) : (
              articles.map((article, index) => (
                <FeedItem key={article.id} article={article} rank={index + 1} />
              ))
            )}
          </Panel>
        </div>

        {/* ---------- rail ---------- */}
        <div className="flex min-w-0 flex-col gap-3">
          {profile.categories.length ? (
            <Panel accent="var(--color-teal)">
              <PanelHead title="CATEGORIES" meta={String(profile.categories.length)} />
              <div className="flex flex-wrap gap-1.5 p-3">
                {profile.categories.map((category) => (
                  <Link key={category} href={`/feed?category=${category.toLowerCase().replace(/_/g, "-")}`}>
                    <CategoryTag category={category} short />
                  </Link>
                ))}
              </div>
            </Panel>
          ) : null}

          <Panel accent="var(--color-magenta)">
            <PanelHead
              title={isOrg ? "TECHNOLOGIES" : "RELATED TECHNOLOGIES"}
              icon={<Network size={12} />}
              meta={String(relatedTech.length)}
            />
            {relatedTech.length === 0 ? (
              <p className="tn-meta px-3 py-4 text-center">Nothing co-occurs often enough.</p>
            ) : (
              <ul>
                {relatedTech.map((entry) => (
                  <li key={entry.tag}>
                    <Link
                      href={entityHref(entry.tag, tagKind(entry.tag))}
                      className="tn-row flex items-center justify-between gap-2 border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                      style={accentStyle(null, "var(--color-magenta)")}
                    >
                      <span className="truncate text-[12px] text-[var(--color-text)]">
                        {entry.tag}
                      </span>
                      <span
                        className="tn-num shrink-0 text-[10px] text-[var(--color-magenta)]"
                        title={`${entry.count} shared articles`}
                      >
                        {entry.count}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel accent="var(--color-violet)">
            <PanelHead
              title={isOrg ? "RELATED ORGANIZATIONS" : "ORGANIZATIONS"}
              icon={<Building2 size={12} />}
              meta={String(relatedOrgs.length)}
            />
            {relatedOrgs.length === 0 ? (
              <p className="tn-meta px-3 py-4 text-center">
                No tracked organisation appears alongside this.
              </p>
            ) : (
              <ul>
                {relatedOrgs.map((entry) => (
                  <li key={entry.tag}>
                    <Link
                      href={entityHref(entry.tag, "organization")}
                      className="tn-row flex items-center justify-between gap-2 border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                      style={accentStyle(null, "var(--color-violet)")}
                    >
                      <span className="truncate text-[12px] text-[var(--color-text)]">
                        {entry.tag}
                      </span>
                      <span className="tn-num shrink-0 text-[10px] text-[var(--color-violet)]">
                        {entry.count}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel accent="var(--color-neon)">
            <PanelHead
              title="RELATED EVENTS"
              icon={<GitMerge size={12} />}
              meta={String(profile.events.length)}
            />
            {profile.events.length === 0 ? (
              <p className="tn-meta px-3 py-4 text-center">
                No cross-source event carries this tag.
              </p>
            ) : (
              <ul>
                {profile.events.map((event) => (
                  <li key={event.id} style={accentStyle(null, verificationAccent(event.verification))}>
                    <Link
                      href={`/events/${event.id}`}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                    >
                      <span className="mb-1 flex flex-wrap items-center gap-1.5">
                        <VerificationBadge state={event.verification} />
                        <span className="tn-meta !text-[10px]">
                          {event.member_count} REPORTS · {relativeAge(event.last_update_at)} AGO
                        </span>
                      </span>
                      <span className="line-clamp-2 text-[12px] leading-snug text-[var(--color-text-dim)]">
                        {event.title}
                      </span>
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
