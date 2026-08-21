import { tagKind } from "@/lib/ingest/classify";
import type { Article, SourceType, TechEvent } from "@/lib/types";

import { tokenize } from "@/lib/utils";

import { GENERIC_TOKENS } from "./events";

/**
 * EVENT INTELLIGENCE — everything derived, nothing stored.
 *
 * `tech_events` plus the articles pointing at it already contain the answers;
 * what was missing was the reading. No new table, and no second organisation
 * registry: organisations come from `tagKind()`, which Phase 5 established as
 * the single source of truth.
 *
 * The rule this module holds to is that a claim must be supported by the data
 * that produced it. Where the corpus cannot establish something — most sharply,
 * whether an event has changed when every article arrived in one ingestion run
 * — it says so instead of inventing a signal.
 */

// ---------------------------------------------------------------------------
// Participants
// ---------------------------------------------------------------------------

export interface EventParticipant {
  tag: string;
  /** Articles in this event carrying the tag — the evidence for its inclusion. */
  mentions: number;
  /** Those articles, strongest first. */
  article_ids: string[];
}

export interface EventParticipants {
  organizations: EventParticipant[];
  technologies: EventParticipant[];
}

/**
 * Splits the event's tags into organisations and technologies.
 *
 * Counted from the member articles rather than read off `tech_events.tags`,
 * because the stored list is a truncated top-8 with no counts behind it. Going
 * back to the members means every row can state how many articles support it.
 *
 * Category-kind tags (the classifier's fallback labels) are folded in with the
 * technologies: they describe subject matter, not a company.
 */
export function eventParticipants(members: Article[]): EventParticipants {
  const buckets = new Map<string, Article[]>();
  for (const article of members) {
    for (const tag of new Set(article.tags)) {
      const list = buckets.get(tag) ?? [];
      list.push(article);
      buckets.set(tag, list);
    }
  }

  const organizations: EventParticipant[] = [];
  const technologies: EventParticipant[] = [];

  for (const [tag, articles] of buckets) {
    const participant: EventParticipant = {
      tag,
      mentions: articles.length,
      article_ids: [...articles]
        .sort((a, b) => b.importance_score - a.importance_score)
        .map((a) => a.id),
    };
    (tagKind(tag) === "organization" ? organizations : technologies).push(participant);
  }

  const rank = (a: EventParticipant, b: EventParticipant) =>
    b.mentions - a.mentions || a.tag.localeCompare(b.tag);

  return { organizations: organizations.sort(rank), technologies: technologies.sort(rank) };
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export interface TimelineEntry {
  article: Article;
  /** True for the earliest published member — the first report of the story. */
  first: boolean;
  /**
   * Hours after the first report. 0 for the first entry. This is the number
   * the timeline exists to show: how long corroboration took.
   */
  hours_after_first: number;
  /** This member's source type was not present in any earlier member. */
  brings_new_source_type: boolean;
}

/** Orders members oldest-first and annotates how the story accumulated. */
export function eventTimeline(members: Article[]): TimelineEntry[] {
  const ordered = [...members].sort(
    (a, b) => a.published_at.localeCompare(b.published_at) || a.id.localeCompare(b.id),
  );
  if (!ordered.length) return [];

  const firstMs = new Date(ordered[0].published_at).getTime();
  const seenTypes = new Set<SourceType>();

  return ordered.map((article, index) => {
    const brings = !seenTypes.has(article.source_type);
    seenTypes.add(article.source_type);
    return {
      article,
      first: index === 0,
      hours_after_first: Math.max(
        0,
        Math.round(((new Date(article.published_at).getTime() - firstMs) / 3600_000) * 10) / 10,
      ),
      brings_new_source_type: brings,
    };
  });
}

// ---------------------------------------------------------------------------
// Change detection
// ---------------------------------------------------------------------------

export type ChangeConfidence = "OBSERVED" | "SINGLE_GENERATION";

export interface EventChange {
  confidence: ChangeConfidence;
  /** Members whose ingest timestamp is at or after `since`. */
  new_members: Article[];
  /** Source types those members brought that nothing earlier had. */
  new_source_types: SourceType[];
  /** Tags those members introduced. */
  new_tags: string[];
  /** How many distinct ingestion runs are represented, by rounded timestamp. */
  ingestion_generations: number;
  /** Ready-to-render sentence. Honest when nothing can be established. */
  summary: string;
}

/**
 * Distance in milliseconds within which two `created_at` values are treated as
 * the same ingestion run. A pass over 39 feeds takes seconds, not minutes.
 */
const GENERATION_BUCKET_MS = 5 * 60_000;

/**
 * What is genuinely new about this event since `since`.
 *
 * The distinction that matters is between a new development and the same story
 * being re-reported. `articles.created_at` records when an item entered the
 * corpus, which is the only "when did we learn this" the schema has.
 *
 * Its limitation is decisive and is reported rather than hidden: if every
 * member arrived in one ingestion run, the corpus has a single generation and
 * cannot establish that anything changed. Saying "2 new reports" because the
 * backfill happened to run after `since` would be manufacturing a signal, so
 * the result is marked SINGLE_GENERATION and the summary says so plainly.
 */
export function eventChange(members: Article[], since: string | null): EventChange {
  const generations = new Set(
    members.map((m) => Math.round(new Date(m.created_at).getTime() / GENERATION_BUCKET_MS)),
  );

  const newMembers = since
    ? members.filter((m) => m.created_at >= since)
    : [];

  // Everything that predates the cutoff, against which "new" is judged.
  const older = since ? members.filter((m) => m.created_at < since) : members;
  const knownTypes = new Set(older.map((m) => m.source_type));
  const knownTags = new Set(older.flatMap((m) => m.tags));

  const newSourceTypes = [
    ...new Set(newMembers.map((m) => m.source_type).filter((t) => !knownTypes.has(t))),
  ];
  const newTags = [...new Set(newMembers.flatMap((m) => m.tags).filter((t) => !knownTags.has(t)))];

  // One generation means the whole event landed in a single pass. Whatever the
  // cutoff, "new since then" is an artefact of when ingestion ran, not of the
  // story developing.
  if (generations.size <= 1) {
    return {
      confidence: "SINGLE_GENERATION",
      new_members: [],
      new_source_types: [],
      new_tags: [],
      ingestion_generations: generations.size,
      summary: "No new developments observed in the available ingestion history.",
    };
  }

  if (!newMembers.length) {
    return {
      confidence: "OBSERVED",
      new_members: [],
      new_source_types: [],
      new_tags: [],
      ingestion_generations: generations.size,
      summary: "No new reports since the last check.",
    };
  }

  const parts = [
    `${newMembers.length} new report${newMembers.length === 1 ? "" : "s"}`,
  ];
  if (newSourceTypes.length) {
    parts.push(`first coverage from ${newSourceTypes.join(", ").toLowerCase()}`);
  }
  if (newTags.length) {
    parts.push(`${newTags.length} new tag${newTags.length === 1 ? "" : "s"}`);
  }

  return {
    confidence: "OBSERVED",
    new_members: newMembers,
    new_source_types: newSourceTypes,
    new_tags: newTags,
    ingestion_generations: generations.size,
    summary: `${parts.join(" · ")}.`,
  };
}

// ---------------------------------------------------------------------------
// Importance breakdown
// ---------------------------------------------------------------------------

export interface ImportanceComponent {
  label: string;
  value: number;
  detail: string;
}

export interface ImportanceBreakdown {
  components: ImportanceComponent[];
  /** Sum before the cap. */
  raw: number;
  /** The stored score, i.e. after the 100 cap. */
  final: number;
  capped: boolean;
  /** The member the strongest-article term came from. */
  strongest: Article | null;
}

/**
 * Re-derives the components of `TechEvent.importance_score`.
 *
 * The formula is unchanged and is NOT re-tuned here — this reproduces what
 * `clusterArticles` already computed, so the page can show why a number is what
 * it is. It mirrors:
 *
 *   min(100, round(max(member scores) + min(members - 1, 4) * 2))
 *
 * If this and the stored score ever disagree, the event was scored by a
 * different version of the clusterer; `final` reports the stored value so the
 * UI never contradicts the record.
 */
export const CORROBORATION_BONUS_PER_MEMBER = 2;
export const MAX_CORROBORATION_MEMBERS = 4;

export function importanceBreakdown(
  event: TechEvent,
  members: Article[],
): ImportanceBreakdown {
  const strongest = members.reduce<Article | null>(
    (best, m) => (!best || m.importance_score > best.importance_score ? m : best),
    null,
  );
  const base = strongest?.importance_score ?? 0;
  const extra = Math.min(Math.max(members.length - 1, 0), MAX_CORROBORATION_MEMBERS);
  const bonus = extra * CORROBORATION_BONUS_PER_MEMBER;
  const raw = Math.round(base + bonus);

  return {
    components: [
      {
        label: "Strongest article score",
        value: base,
        detail: strongest ? strongest.source_name : "no members",
      },
      {
        label: "Corroborating members",
        value: bonus,
        detail:
          extra === 0
            ? "no additional reports"
            : `${extra} additional report${extra === 1 ? "" : "s"} × ${CORROBORATION_BONUS_PER_MEMBER}` +
              (members.length - 1 > MAX_CORROBORATION_MEMBERS
                ? ` (capped at ${MAX_CORROBORATION_MEMBERS})`
                : ""),
      },
    ],
    raw,
    final: event.importance_score,
    capped: raw > 100,
    strongest,
  };
}

// ---------------------------------------------------------------------------
// Clustering explanation
// ---------------------------------------------------------------------------

export interface ClusterEvidence {
  /** Headline words shared by at least two members. */
  shared_title_tokens: string[];
  /** Organisation tags common to at least two members. */
  shared_organizations: string[];
  /** Technology tags common to at least two members. */
  shared_technologies: string[];
  /** Distinct feeds represented — the threshold an event has to clear. */
  distinct_sources: string[];
  source_types: SourceType[];
  /** Hours between the earliest and latest member. */
  span_hours: number;
  member_count: number;
}

/**
 * The actual evidence behind this cluster.
 *
 * Recomputed from the members using the same notion of a significant headline
 * token that `clusterArticles` uses — the shared GENERIC_TOKENS list and length
 * filter — so the page names words that really could have contributed.
 *
 * What this deliberately does NOT do is claim a specific token *caused* the
 * grouping. The clusterer scores a weighted blend of title overlap, tag overlap
 * and organisation overlap against a threshold, and can also match outright on
 * a shared link. Attributing the decision to one word would be a story about
 * the algorithm rather than a description of it, so the UI presents these as
 * what the members have in common.
 */
export function clusterEvidence(members: Article[]): ClusterEvidence {
  const titleCounts = new Map<string, number>();
  for (const article of members) {
    // Same tokenizer and same filters the clusterer applies when it builds a
    // signature, so a word shown here is one that could really have counted.
    const tokens = new Set(
      tokenize(article.title).filter((t) => t.length > 3 && !GENERIC_TOKENS.has(t)),
    );
    for (const token of tokens) titleCounts.set(token, (titleCounts.get(token) ?? 0) + 1);
  }

  const tagCounts = new Map<string, number>();
  for (const article of members) {
    for (const tag of new Set(article.tags)) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }

  // "Shared" means present in at least two members. Distinct from the
  // clusterer's MIN_SHARED_TITLE_TOKENS, which counts how many words a pair
  // must have in common — a different quantity that happens to equal 2.
  const SHARED_BY_AT_LEAST = 2;
  const shared = (counts: Map<string, number>) =>
    [...counts.entries()]
      .filter(([, n]) => n >= SHARED_BY_AT_LEAST)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value]) => value);

  const sharedTags = shared(tagCounts);
  const times = members.map((m) => new Date(m.published_at).getTime());

  return {
    shared_title_tokens: shared(titleCounts).slice(0, 10),
    shared_organizations: sharedTags.filter((t) => tagKind(t) === "organization"),
    shared_technologies: sharedTags.filter((t) => tagKind(t) !== "organization"),
    distinct_sources: [...new Set(members.map((m) => m.source_name))].sort(),
    source_types: [...new Set(members.map((m) => m.source_type))],
    span_hours:
      times.length < 2
        ? 0
        : Math.round(((Math.max(...times) - Math.min(...times)) / 3600_000) * 10) / 10,
    member_count: members.length,
  };
}
