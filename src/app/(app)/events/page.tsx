import { GitMerge } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/layout/page-header";
import { CategoryTag, Chip, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { SourceBadge, VerificationBadge, verificationAccent } from "@/components/ui/source-badge";
import { EmptyState } from "@/components/ui/states";
import { getStore } from "@/lib/db";
import type { EventVerification } from "@/lib/types";
import { cn, isoDaysAgo, relativeAge } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Events" };

const VERIFICATIONS: EventVerification[] = ["CONFIRMED", "CORROBORATED", "EARLY_SIGNAL"];

/** Importance bands, matching the SIGNAL legend used across the app. */
const BANDS = [
  { key: "critical", label: "85+", min: 85 },
  { key: "high", label: "70+", min: 70 },
  { key: "medium", label: "50+", min: 50 },
] as const;

const CHANGE_WINDOW_DAYS = 2;

/**
 * TECH//EVENT index — developments seen from more than one source.
 *
 * Facets filter in the query string so a filtered view is linkable. Counts on
 * the facet buttons come from the whole set, not the filtered one, so the
 * numbers do not shift as you narrow.
 *
 * Per-event figures (distinct feeds, new arrivals) come from one
 * `eventIntelligence` call rather than a query per row.
 */
export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; verification?: string; min?: string }>;
}) {
  const { page: pageParam, verification: verificationParam, min: minParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);

  const verification = VERIFICATIONS.includes(verificationParam as EventVerification)
    ? (verificationParam as EventVerification)
    : null;
  const minScore = BANDS.some((b) => String(b.min) === minParam) ? Number(minParam) : null;

  const store = await getStore();

  // The full set: facet counts must describe everything, and the filters are
  // applied in memory because the event table is small by construction.
  const [all, intelligence] = await Promise.all([
    store.listTechEvents({ limit: 500 }),
    store.eventIntelligence(isoDaysAgo(CHANGE_WINDOW_DAYS)),
  ]);
  const byId = new Map(intelligence.map((row) => [row.event_id, row]));

  const counts = {
    CONFIRMED: all.items.filter((e) => e.verification === "CONFIRMED").length,
    CORROBORATED: all.items.filter((e) => e.verification === "CORROBORATED").length,
    EARLY_SIGNAL: all.items.filter((e) => e.verification === "EARLY_SIGNAL").length,
  };

  const filtered = all.items.filter(
    (e) =>
      (!verification || e.verification === verification) &&
      (minScore === null || e.importance_score >= minScore),
  );

  const pageSize = 20;
  const items = filtered.slice((page - 1) * pageSize, page * pageSize);
  const hasMore = filtered.length > page * pageSize;

  const facetHref = (patch: { verification?: string | null; min?: string | null }) => {
    const params = new URLSearchParams();
    const nextVerification =
      patch.verification === undefined ? verification : patch.verification;
    const nextMin = patch.min === undefined ? (minScore ? String(minScore) : null) : patch.min;
    if (nextVerification) params.set("verification", nextVerification);
    if (nextMin) params.set("min", nextMin);
    const query = params.toString();
    return query ? `/events?${query}` : "/events";
  };

  return (
    <>
      <PageHeader
        title={
          <>
            TECH<span className="text-[var(--color-violet)]">{"//"}</span>EVENTS
          </>
        }
        subtitle="CROSS-SOURCE STORY CLUSTERS // COMPANY + NEWS + RESEARCH"
        meta={
          <>
            <Chip accent="var(--color-violet)">{all.total} EVENTS</Chip>
            {filtered.length !== all.items.length ? (
              <Chip accent="var(--color-cyan)">{filtered.length} MATCHING</Chip>
            ) : null}
          </>
        }
      />

      {/* ---------- facets ---------- */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--color-line)] px-3 py-2.5 sm:px-5">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="tn-label mr-1">VERIFICATION</span>
          <Link
            href={facetHref({ verification: null })}
            className={cn("tn-btn")}
            data-active={verification === null}
          >
            ALL
          </Link>
          {VERIFICATIONS.map((state) => (
            <Link
              key={state}
              href={facetHref({ verification: verification === state ? null : state })}
              className="tn-btn"
              data-active={verification === state}
              style={accentStyle(null, verificationAccent(state))}
            >
              {state.replace(/_/g, " ")} {counts[state]}
            </Link>
          ))}
        </span>

        <span className="flex flex-wrap items-center gap-1.5">
          <span className="tn-label mr-1">SIGNAL</span>
          <Link
            href={facetHref({ min: null })}
            className="tn-btn"
            data-active={minScore === null}
          >
            ANY
          </Link>
          {BANDS.map((band) => (
            <Link
              key={band.key}
              href={facetHref({ min: minScore === band.min ? null : String(band.min) })}
              className="tn-btn"
              data-active={minScore === band.min}
              style={accentStyle(null, "var(--color-amber)")}
            >
              {band.label}
            </Link>
          ))}
        </span>
      </div>

      <div className="p-3 sm:p-4">
        <Panel accent="var(--color-violet)">
          <PanelHead
            title="DETECTED EVENTS"
            icon={<GitMerge size={12} />}
            meta="MOST RECENTLY UPDATED FIRST"
          />

          {items.length === 0 ? (
            <EmptyState
              title={all.items.length === 0 ? "NO EVENTS DETECTED" : "NOTHING MATCHES THIS FILTER"}
              message={
                all.items.length === 0
                  ? "An event forms when the same development is reported by at least two different sources within four days. Run a sync to build history."
                  : "No event meets both filters. Widen the verification or signal threshold."
              }
              action={
                all.items.length === 0
                  ? { label: "OPEN SOURCES", href: "/sources" }
                  : { label: "CLEAR FILTERS", href: "/events" }
              }
              icon={<GitMerge size={26} strokeWidth={1.2} />}
            />
          ) : (
            items.map((event, index) => {
              const stats = byId.get(event.id);
              // Only claim new reports when more than one ingestion run is
              // represented; otherwise the count is an artefact of backfill.
              const showNew =
                stats !== undefined &&
                stats.ingestion_generations > 1 &&
                stats.new_members_since > 0;

              return (
                <Link
                  key={event.id}
                  href={`/events/${event.id}`}
                  className="tn-row block border-b border-[var(--color-line)] px-3 py-3 last:border-b-0 sm:px-4"
                  style={accentStyle(null, verificationAccent(event.verification))}
                >
                  <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                    <span className="tn-num w-6 shrink-0 text-[11px] text-[var(--color-text-mute)]">
                      {String((page - 1) * pageSize + index + 1).padStart(2, "0")}
                    </span>
                    <VerificationBadge state={event.verification} />
                    <CategoryTag category={event.category} short />
                    <span className="tn-meta">
                      FIRST {relativeAge(event.first_seen_at)} AGO
                      <span className="mx-1.5 text-[var(--color-text-mute)]">{"//"}</span>
                      UPDATED {relativeAge(event.last_update_at)} AGO
                    </span>
                    {showNew ? (
                      <span className="tn-label !text-[9px] !text-[var(--color-neon)]">
                        {stats.new_members_since} NEW
                      </span>
                    ) : null}
                    <span className="tn-num ml-auto text-[11px] font-semibold text-[var(--accent)]">
                      {event.importance_score}
                    </span>
                  </div>

                  <h3 className="tn-title mb-2 text-[15px]">{event.title}</h3>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="tn-label mr-1">
                      {stats ? `${stats.member_count} REPORTS · ${stats.distinct_sources} SOURCES` : `${event.member_count} REPORTS`}
                    </span>
                    {event.source_types.map((type) => (
                      <SourceBadge key={type} type={type} />
                    ))}
                    {event.tags.slice(0, 4).map((tag) => (
                      <Chip key={tag} category={event.category}>
                        {tag}
                      </Chip>
                    ))}
                  </div>
                </Link>
              );
            })
          )}
        </Panel>

        {hasMore ? (
          <div className="mt-3 text-center">
            <Link
              href={`${facetHref({})}${facetHref({}).includes("?") ? "&" : "?"}page=${page + 1}`}
              className="tn-btn"
            >
              LOAD PAGE {page + 1}
            </Link>
          </div>
        ) : null}
      </div>
    </>
  );
}
