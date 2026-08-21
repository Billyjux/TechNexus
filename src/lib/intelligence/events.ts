import { ORG_TAG_NAMES } from "@/lib/ingest/classify";
import type { Article, EventVerification, SourceType, TechEvent } from "@/lib/types";
import { canonicalizeUrl, hashString, stableId, tokenize, truncate, unique } from "@/lib/utils";

import { xMeta } from "@/lib/x/normalize";

/**
 * TECH//EVENT clustering.
 *
 * Correlates the same development across X, company blogs, news and arXiv so a
 * single announcement does not read as three unrelated headlines.
 *
 * Deterministic on purpose — no AI call. Clustering runs on every ingestion
 * pass, so it must be free, instant, and identical with or without an API key.
 *
 * The comparison is lexical-plus-structural rather than semantic:
 *   - shared significant tokens from the title (the bulk of the signal)
 *   - shared organisation tags (NVIDIA, ST, BOSTON DYNAMICS…)
 *   - a hard link: an X post whose outbound URL *is* another item's URL
 * A hard link short-circuits to a match, because that is direct evidence rather
 * than an inference.
 */

/** Only items published within this window of each other can cluster. */
const WINDOW_MS = 96 * 3600_000;
/** Similarity needed to join an existing cluster. */
const JOIN_THRESHOLD = 0.34;
/** A cluster must span this many distinct sources before it becomes an event. */
const MIN_DISTINCT_SOURCES = 2;

// Organisation tags are a strong correlation signal for clustering. The
// registry lives in the classifier that emits them — this file used to keep a
// hand-copied duplicate, which meant adding a vendor in one place and not the
// other would quietly change clustering behaviour with nothing to catch it.

/**
 * Words that appear in every announcement and so carry no discriminating power.
 *
 * Exported so the event-intelligence explanation filters headline words exactly
 * as the clusterer does. A second copy would drift and start naming words as
 * shared evidence that the clusterer had already discarded.
 */
export const GENERIC_TOKENS = new Set([
  "new", "announce", "announces", "announced", "launch", "launches", "launched",
  "introduce", "introduces", "introducing", "unveil", "unveils", "release",
  "releases", "released", "update", "updates", "week", "today", "now",
  "available", "first", "next", "best", "top", "video", "friday", "news",
]);

interface Signature {
  article: Article;
  /** Tokens from the headline. The primary evidence that two items are the same story. */
  titleTokens: Set<string>;
  /** Tokens from tags. Corroborating only — tags are shared far too broadly to lead. */
  tagTokens: Set<string>;
  orgs: Set<string>;
  /** url_hash of this item, plus (for X posts) of everything it links out to. */
  linkHashes: Set<string>;
  publishedMs: number;
}

function buildSignature(article: Article): Signature {
  const titleTokens = new Set(
    tokenize(article.title)
      .filter((t) => t.length > 3 && !GENERIC_TOKENS.has(t))
      .slice(0, 24),
  );

  // Kept separate from title tokens: mixing them lets two unrelated stories
  // that merely share a vendor tag look similar.
  const tagTokens = new Set<string>();
  for (const tag of article.tags) {
    for (const token of tokenize(tag)) {
      if (token.length > 3 && !GENERIC_TOKENS.has(token)) tagTokens.add(token);
    }
  }

  const orgs = new Set(article.tags.filter((tag) => ORG_TAG_NAMES.has(tag)));

  const linkHashes = new Set<string>([article.url_hash]);
  const meta = xMeta(article);
  if (meta) {
    // Must be canonicalized the same way url_hash is, or a post linking to
    // "https://www.nvidia.com/blog/x/?utm_source=twitter" would never match the
    // ingested article whose hash came from the stripped canonical form.
    for (const href of meta.outbound_urls) {
      linkHashes.add(hashString(canonicalizeUrl(href)));
    }
  }

  return {
    article,
    titleTokens,
    tagTokens,
    orgs,
    linkHashes,
    publishedMs: new Date(article.published_at).getTime(),
  };
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const value of a) if (b.has(value)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

function sharedCount(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const value of a) if (b.has(value)) count++;
  return count;
}

/** Distinct headline words two items must share before they can be the same story. */
const MIN_SHARED_TITLE_TOKENS = 2;

/** 0–1 similarity, or 1 when one item explicitly links to the other. */
function similarity(a: Signature, b: Signature): number {
  if (Math.abs(a.publishedMs - b.publishedMs) > WINDOW_MS) return 0;

  // Hard link: an X post pointing at the article about the same thing. This is
  // direct evidence, so it bypasses the lexical test entirely.
  for (const hash of a.linkHashes) {
    if (b.linkHashes.has(hash)) return 1;
  }

  // Headline overlap is the gate. Without it, two unrelated stories that merely
  // share a vendor tag ("GOOGLE", "EDGE AI") would cluster together.
  if (sharedCount(a.titleTokens, b.titleTokens) < MIN_SHARED_TITLE_TOKENS) return 0;

  const titleSim = jaccard(a.titleTokens, b.titleTokens);
  const tagSim = jaccard(a.tagTokens, b.tagTokens);
  const orgOverlap = jaccard(a.orgs, b.orgs);

  // Weighted so the headline dominates: an org match alone is not enough,
  // because NVIDIA publishes about many unrelated things on the same day.
  const score = titleSim * 0.6 + tagSim * 0.2 + orgOverlap * 0.2;

  // Same category is weak corroboration; a small nudge only.
  return a.article.category === b.article.category ? score + 0.04 : score;
}

interface Cluster {
  members: Signature[];
  titleTokens: Set<string>;
  tagTokens: Set<string>;
  orgs: Set<string>;
  linkHashes: Set<string>;
}

function clusterCentroid(cluster: Cluster): Signature {
  // The centroid is the union of member signatures, dated to the newest member
  // so the window slides forward as a story develops.
  return {
    article: cluster.members[0].article,
    titleTokens: cluster.titleTokens,
    tagTokens: cluster.tagTokens,
    orgs: cluster.orgs,
    linkHashes: cluster.linkHashes,
    publishedMs: Math.max(...cluster.members.map((m) => m.publishedMs)),
  };
}

/**
 * Verification state.
 *
 * X never verifies anything on its own: a cluster of nothing but posts stays
 * EARLY_SIGNAL however many accounts carried it. First-party publication
 * (WEBSITE) or a preprint (ARXIV) is what upgrades a story to CONFIRMED.
 */
export function verificationFor(sourceTypes: SourceType[]): EventVerification {
  const set = new Set(sourceTypes);
  const nonX = [...set].filter((type) => type !== "X");
  if (nonX.length === 0) return "EARLY_SIGNAL";
  if (set.has("WEBSITE") || set.has("ARXIV")) return "CONFIRMED";
  return "CORROBORATED";
}

export interface ClusterResult {
  events: TechEvent[];
  /** article id → event id, for the members that were clustered. */
  assignments: Map<string, string>;
}

/**
 * Groups a corpus slice into events.
 *
 * Idempotent for a stable input: event ids derive from the earliest member's
 * URL hash, so re-running over a superset keeps existing ids and only grows the
 * clusters.
 */
export function clusterArticles(articles: Article[]): ClusterResult {
  // Oldest first, so the earliest report seeds each cluster and "first detected"
  // is a real observation rather than an artefact of iteration order.
  const signatures = articles
    .filter((a) => !a.is_demo)
    .map(buildSignature)
    .sort((a, b) => a.publishedMs - b.publishedMs);

  const clusters: Cluster[] = [];

  for (const signature of signatures) {
    let best: { cluster: Cluster; score: number } | null = null;

    for (const cluster of clusters) {
      const score = similarity(signature, clusterCentroid(cluster));
      if (score >= JOIN_THRESHOLD && (!best || score > best.score)) {
        best = { cluster, score };
      }
    }

    if (best) {
      best.cluster.members.push(signature);
      for (const token of signature.titleTokens) best.cluster.titleTokens.add(token);
      for (const token of signature.tagTokens) best.cluster.tagTokens.add(token);
      for (const org of signature.orgs) best.cluster.orgs.add(org);
      for (const hash of signature.linkHashes) best.cluster.linkHashes.add(hash);
    } else {
      clusters.push({
        members: [signature],
        titleTokens: new Set(signature.titleTokens),
        tagTokens: new Set(signature.tagTokens),
        orgs: new Set(signature.orgs),
        linkHashes: new Set(signature.linkHashes),
      });
    }
  }

  const events: TechEvent[] = [];
  const assignments = new Map<string, string>();

  for (const cluster of clusters) {
    const distinctSources = new Set(cluster.members.map((m) => m.article.source_id));
    // A lone report is not an event; leave it as a plain article.
    if (cluster.members.length < 2 || distinctSources.size < MIN_DISTINCT_SOURCES) continue;

    const members = cluster.members.map((m) => m.article);
    const sourceTypes = unique(members.map((m) => m.source_type));
    const eventId = stableId("evt", cluster.members[0].article.url_hash);

    // Title comes from the most substantial non-X member where one exists:
    // a company post or news article names the thing better than a short post.
    const titleCandidates = [...members].sort((a, b) => {
      const rank = (m: Article) => (m.source_type === "X" ? 1 : 0);
      return rank(a) - rank(b) || b.importance_score - a.importance_score;
    });

    const firstSeen = members.reduce(
      (min, m) => (m.published_at < min ? m.published_at : min),
      members[0].published_at,
    );
    const lastUpdate = members.reduce(
      (max, m) => (m.published_at > max ? m.published_at : max),
      members[0].published_at,
    );

    const tagCounts = new Map<string, number>();
    for (const member of members) {
      for (const tag of member.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }

    const categoryCounts = new Map<string, number>();
    for (const member of members) {
      categoryCounts.set(member.category, (categoryCounts.get(member.category) ?? 0) + 1);
    }
    const category = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];

    const now = new Date().toISOString();
    events.push({
      id: eventId,
      title: truncate(titleCandidates[0].title, 160),
      summary: null,
      category: category as TechEvent["category"],
      tags: [...tagCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([tag]) => tag),
      first_seen_at: firstSeen,
      last_update_at: lastUpdate,
      member_count: members.length,
      source_types: sourceTypes,
      verification: verificationFor(sourceTypes),
      // Corroboration is itself evidence of importance, so an event outranks
      // its strongest single member by a small, capped margin.
      importance_score: Math.min(
        100,
        Math.round(
          Math.max(...members.map((m) => m.importance_score)) + Math.min(members.length - 1, 4) * 2,
        ),
      ),
      created_at: now,
      updated_at: now,
    });

    for (const member of members) assignments.set(member.id, eventId);
  }

  events.sort((a, b) => b.last_update_at.localeCompare(a.last_update_at));
  return { events, assignments };
}

const VERIFICATION_META: Record<
  EventVerification,
  { label: string; accent: string; note: string }
> = {
  EARLY_SIGNAL: {
    label: "EARLY SIGNAL",
    accent: "var(--color-amber)",
    note: "Seen only on X so far. Treat as a lead, not as established fact.",
  },
  CORROBORATED: {
    label: "CORROBORATED",
    accent: "var(--color-cyan)",
    note: "Reported by at least one source outside X.",
  },
  CONFIRMED: {
    label: "CONFIRMED",
    accent: "var(--color-neon)",
    note: "Backed by a first-party publication or a preprint.",
  },
};

export function verificationMeta(state: EventVerification) {
  return VERIFICATION_META[state];
}
