import { ArrowLeft, Building2, Clock, GitMerge, Link2, Network, Scale, Sparkles } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { FeedItem } from "@/components/article/feed-item";
import { InteractionTracker } from "@/components/interaction-tracker";
import { PageHeader } from "@/components/layout/page-header";
import { CategoryTag, Chip, DataRow, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import {
  SourceBadge,
  VerificationBadge,
  sourceTypeLabel,
  verificationAccent,
  verificationNote,
} from "@/components/ui/source-badge";
import { getSessionUser } from "@/lib/auth";
import { getStore } from "@/lib/db";
import {
  clusterEvidence,
  eventChange,
  eventParticipants,
  eventTimeline,
  importanceBreakdown,
} from "@/lib/intelligence/event-intelligence";
import { formatClock, formatDateStamp, isoDaysAgo, relativeAge, truncate } from "@/lib/utils";
import { tagHref } from "@/lib/search";

export const dynamic = "force-dynamic";

/** Window "WHAT'S NEW" judges against. */
const CHANGE_WINDOW_DAYS = 2;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = await getStore();
  const event = await store.getTechEvent(id);
  return { title: event ? truncate(event.title, 60) : "Event" };
}

/**
 * TECH//EVENT detail — one development, every source that reported it.
 *
 * Everything below the record is derived from the member articles at request
 * time: participants, timeline, change, the importance breakdown and the
 * clustering evidence. Nothing new is stored.
 */
export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  const store = await getStore();

  const event = await store.getTechEvent(id);
  if (!event) notFound();

  const [members, savedIds, readIds] = await Promise.all([
    store.listArticles({ event_id: event.id, limit: 40, rank: "recent" }),
    store.savedIds(user!.id),
    store.readIds(user!.id),
  ]);

  const articles = members.items;
  const timeline = eventTimeline(articles);
  const participants = eventParticipants(articles);
  const change = eventChange(articles, isoDaysAgo(CHANGE_WINDOW_DAYS));
  const importance = importanceBreakdown(event, articles);
  const evidence = clusterEvidence(articles);
  const accent = verificationAccent(event.verification);

  return (
    <>
      {/*
        Opening an event is a deliberate navigation to a subject, which is what
        `topic` has always meant. The server reads the event's own category, so
        this records a real interest signal without a new interaction kind and
        without a migration.
      */}
      <InteractionTracker payload={{ event: "topic", topic: event.id }} />
      <div className="flex items-center gap-3 border-b border-[var(--color-line)] px-3 py-2 sm:px-5">
        <Link href="/events" className="tn-btn !border-transparent">
          <ArrowLeft size={12} />
          EVENTS
        </Link>
        <span className="tn-label truncate">{event.category.replace(/_/g, " ")}</span>
      </div>

      <PageHeader
        title={
          <>
            TECH<span className="text-[var(--color-violet)]">{"//"}</span>EVENT
          </>
        }
        subtitle={event.title.toUpperCase()}
        meta={
          <>
            <VerificationBadge state={event.verification} />
            <CategoryTag category={event.category} />
            <Chip accent={accent}>{evidence.member_count} REPORTS</Chip>
            <Chip accent="var(--color-text-dim)">
              {evidence.distinct_sources.length} SOURCES
            </Chip>
            <Chip accent="var(--color-text-dim)">SIGNAL {event.importance_score}</Chip>
          </>
        }
      />

      {/* ---------- WHAT'S NEW ---------- */}
      <div
        className="border-b border-[var(--color-line)] bg-[var(--color-abyss)] px-3 py-2.5 sm:px-5"
        style={accentStyle(null, change.confidence === "OBSERVED" ? "var(--color-neon)" : "var(--color-text-mute)")}
      >
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="tn-label !text-[var(--accent)]">WHAT&apos;S NEW</span>
          <span className="tn-meta !text-[11px] !text-[var(--color-text)]">{change.summary}</span>
        </div>
        {change.confidence === "SINGLE_GENERATION" ? (
          <p className="tn-label mt-1 !normal-case !tracking-normal !text-[10px]">
            Every report for this event entered the corpus in a single ingestion run, so the data
            cannot distinguish a new development from the initial backfill. This becomes
            measurable once a second sync has run.
          </p>
        ) : (
          <p className="tn-label mt-1 !normal-case !tracking-normal !text-[10px]">
            Measured over {change.ingestion_generations} ingestion runs, against reports that
            entered the corpus in the last {CHANGE_WINDOW_DAYS} days.
          </p>
        )}
      </div>

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="flex min-w-0 flex-col gap-3">
          {/* ---------- timeline ---------- */}
          <Panel accent={accent}>
            <PanelHead
              title="TIMELINE"
              icon={<Clock size={12} />}
              meta={`${timeline.length} REPORTS · ${evidence.span_hours}H SPAN`}
            />
            <p
              className="tn-label border-b border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal"
              style={{ ["--accent" as string]: accent }}
            >
              <span className="text-[var(--accent)]">▸ </span>
              {verificationNote(event.verification)}
            </p>

            <ol>
              {timeline.map((entry, index) => (
                <li
                  key={entry.article.id}
                  className="flex gap-3 border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
                  style={accentStyle(null, accent)}
                >
                  <span className="flex shrink-0 flex-col items-center pt-0.5">
                    <span className="tn-num text-[10px] text-[var(--accent)]">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {index < timeline.length - 1 ? (
                      <span className="mt-1 w-px flex-1 bg-[var(--color-line-hi)]" />
                    ) : null}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="mb-1 flex flex-wrap items-center gap-2">
                      <SourceBadge type={entry.article.source_type} />
                      <span className="tn-meta">{entry.article.source_name}</span>
                      <span className="tn-meta !text-[10px]">
                        {formatClock(entry.article.published_at)} ·{" "}
                        {relativeAge(entry.article.published_at)} AGO
                      </span>
                      {entry.first ? (
                        <span className="tn-label !text-[9px] !text-[var(--accent)]">
                          FIRST REPORT
                        </span>
                      ) : (
                        <span className="tn-label !text-[9px]">
                          +{entry.hours_after_first}H
                        </span>
                      )}
                      {!entry.first && entry.brings_new_source_type ? (
                        <span className="tn-label !text-[9px] !text-[var(--color-neon)]">
                          FIRST {sourceTypeLabel(entry.article.source_type)} COVERAGE
                        </span>
                      ) : null}
                    </span>
                    <Link
                      href={`/article/${entry.article.id}`}
                      className="block text-[13px] leading-snug text-[var(--color-text-dim)] transition-colors hover:text-[var(--color-text)]"
                    >
                      {entry.article.title}
                    </Link>
                  </span>
                </li>
              ))}
            </ol>
          </Panel>

          {/* ---------- why this matters ---------- */}
          <Panel accent="var(--color-amber)">
            <PanelHead
              title="WHY THIS MATTERS"
              icon={<Scale size={12} />}
              meta={`SIGNAL ${event.importance_score}/100`}
            />
            <ul className="p-3 pb-1">
              {importance.components.map((component) => (
                <li
                  key={component.label}
                  className="mb-2 flex items-baseline justify-between gap-3 border-b border-[var(--color-line)] pb-2 last:border-b-0"
                >
                  <span className="min-w-0">
                    <span className="block text-[12px] text-[var(--color-text)]">
                      {component.label}
                    </span>
                    <span className="tn-label !text-[9px]">{component.detail}</span>
                  </span>
                  <span className="tn-num shrink-0 text-[13px] font-semibold text-[var(--color-amber)]">
                    {component.value > 0 ? "+" : ""}
                    {component.value}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex items-baseline justify-between gap-3 border-t border-[var(--color-line)] px-3 py-2">
              <span className="tn-label">
                {importance.capped ? "SUM, BEFORE THE 100 CAP" : "FINAL SCORE"}
              </span>
              <span className="tn-num text-[13px] font-semibold text-[var(--color-text)]">
                {importance.capped ? `${importance.raw} → ${importance.final}` : importance.final}
              </span>
            </div>
            <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
              An event inherits the score of its strongest member and gains a small bounded bonus
              for each additional report, because independent corroboration is itself evidence of
              significance. The article score is computed at ingest from source authority,
              technical substance, category priority and recency.
              {importance.strongest ? (
                <>
                  {" "}
                  The strongest member here is{" "}
                  <Link
                    href={`/article/${importance.strongest.id}`}
                    className="text-[var(--color-amber)] hover:underline"
                  >
                    {truncate(importance.strongest.title, 70)}
                  </Link>
                  .
                </>
              ) : null}
            </p>
          </Panel>

          {/* ---------- evidence ---------- */}
          <Panel accent="var(--color-cyan)">
            <PanelHead
              title="EVIDENCE"
              icon={<Link2 size={12} />}
              meta={`${articles.length} ARTICLES`}
            />
            {articles.map((member) => (
              <FeedItem
                key={member.id}
                article={member}
                saved={savedIds.has(member.id)}
                read={readIds.has(member.id)}
              />
            ))}
          </Panel>
        </div>

        {/* ---------- rail ---------- */}
        <div className="flex flex-col gap-3">
          <Panel accent={accent}>
            <PanelHead title="EVENT RECORD" icon={<GitMerge size={12} />} />
            <DataRow label="VERIFICATION">{event.verification.replace(/_/g, " ")}</DataRow>
            <DataRow label="SOURCE TYPES">
              {evidence.source_types.map(sourceTypeLabel).join(" · ")}
            </DataRow>
            <DataRow label="REPORTS">{evidence.member_count}</DataRow>
            <DataRow label="DISTINCT SOURCES">{evidence.distinct_sources.length}</DataRow>
            <DataRow label="SPAN">{evidence.span_hours}h</DataRow>
            <DataRow label="FIRST DETECTED">
              {formatDateStamp(event.first_seen_at)} {formatClock(event.first_seen_at)}
            </DataRow>
            <DataRow label="LATEST UPDATE">
              {formatDateStamp(event.last_update_at)} {formatClock(event.last_update_at)}
            </DataRow>
            <DataRow label="SIGNAL">{event.importance_score}/100</DataRow>
            <DataRow label="EVENT ID">{event.id}</DataRow>
          </Panel>

          {/* ---------- organizations ---------- */}
          <Panel accent="var(--color-violet)">
            <PanelHead
              title="ORGANIZATIONS"
              icon={<Building2 size={12} />}
              meta={String(participants.organizations.length)}
            />
            {participants.organizations.length === 0 ? (
              <p className="tn-meta px-3 py-4 text-center">
                No tracked organisation was named in these reports.
              </p>
            ) : (
              <ul>
                {participants.organizations.map((org) => (
                  <li key={org.tag}>
                    <Link
                      href={tagHref(org.tag)}
                      className="tn-row flex items-center justify-between gap-2 border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                      style={accentStyle(null, "var(--color-violet)")}
                    >
                      <span className="truncate text-[12px] text-[var(--color-text)]">
                        {org.tag}
                      </span>
                      <span
                        className="tn-num shrink-0 text-[10px] text-[var(--color-violet)]"
                        title={`Named in ${org.mentions} of ${articles.length} reports`}
                      >
                        {org.mentions}/{articles.length}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* ---------- technologies ---------- */}
          <Panel accent="var(--color-magenta)">
            <PanelHead
              title="TECHNOLOGIES"
              icon={<Sparkles size={12} />}
              meta={String(participants.technologies.length)}
            />
            {participants.technologies.length === 0 ? (
              <p className="tn-meta px-3 py-4 text-center">No technology tags on these reports.</p>
            ) : (
              <ul>
                {participants.technologies.map((tech) => (
                  <li key={tech.tag}>
                    <Link
                      href={tagHref(tech.tag)}
                      className="tn-row flex items-center justify-between gap-2 border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                      style={accentStyle(null, "var(--color-magenta)")}
                    >
                      <span className="truncate text-[12px] text-[var(--color-text)]">
                        {tech.tag}
                      </span>
                      <span
                        className="tn-num shrink-0 text-[10px] text-[var(--color-magenta)]"
                        title={`Tagged on ${tech.mentions} of ${articles.length} reports`}
                      >
                        {tech.mentions}/{articles.length}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* ---------- clustering explanation ---------- */}
          <Panel accent="var(--color-teal)">
            <PanelHead title="WHY THESE WERE GROUPED" icon={<Network size={12} />} />
            <div className="p-3">
              <p className="tn-label mb-2 !normal-case !tracking-normal">
                These {evidence.member_count} reports came from{" "}
                {evidence.distinct_sources.length} distinct sources (
                {evidence.distinct_sources.join(", ")}) within {evidence.span_hours} hours of each
                other. An event requires at least two sources inside a four-day window.
              </p>

              {evidence.shared_title_tokens.length ? (
                <>
                  <span className="tn-label !text-[9px]">HEADLINE WORDS IN COMMON</span>
                  <div className="mb-2 mt-1 flex flex-wrap gap-1">
                    {evidence.shared_title_tokens.map((token) => (
                      <Chip key={token} accent="var(--color-teal)">
                        {token}
                      </Chip>
                    ))}
                  </div>
                </>
              ) : null}

              {evidence.shared_organizations.length ? (
                <>
                  <span className="tn-label !text-[9px]">ORGANISATIONS IN COMMON</span>
                  <div className="mb-2 mt-1 flex flex-wrap gap-1">
                    {evidence.shared_organizations.map((org) => (
                      <Chip key={org} accent="var(--color-violet)">
                        {org}
                      </Chip>
                    ))}
                  </div>
                </>
              ) : null}

              {evidence.shared_technologies.length ? (
                <>
                  <span className="tn-label !text-[9px]">TECHNOLOGY TAGS IN COMMON</span>
                  <div className="mb-2 mt-1 flex flex-wrap gap-1">
                    {evidence.shared_technologies.map((tech) => (
                      <Chip key={tech} accent="var(--color-magenta)">
                        {tech}
                      </Chip>
                    ))}
                  </div>
                </>
              ) : null}
            </div>

            <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
              Grouping is lexical, not semantic: the clusterer scores a weighted blend of headline
              overlap, tag overlap and organisation overlap against a threshold, and matches
              outright when one item links directly to another. The items above are what these
              reports have in common — no single one of them decided the grouping on its own.
            </p>
          </Panel>
        </div>
      </div>
    </>
  );
}
