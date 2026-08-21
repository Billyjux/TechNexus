import type { DataStore } from "@/lib/db/store";
import {
  X_ACCOUNTS_PER_RUN,
  X_MAX_POSTS_PER_ACCOUNT,
  X_SYNC_COOLDOWN_MINUTES,
  hasX,
} from "@/lib/env";
import { clusterArticles } from "@/lib/intelligence/events";
import { computeSignals } from "@/lib/intelligence/signals";
import { TECH_NODES } from "@/lib/knowledge/graph";
import { ARXIV_SOURCE_IDS } from "@/lib/sources";
import type { Article, ResearchPaper, Source, SourceStatus, SourceType } from "@/lib/types";
import { canonicalizeUrl, hashString, isoDaysAgo, stableId, truncate } from "@/lib/utils";
import { getXProvider } from "@/lib/x";
import { normalizeXPost } from "@/lib/x/normalize";
import { XApiError, XNotConfiguredError, XRateLimitError } from "@/lib/x/provider";

import { classify, extractTags } from "./classify";
import { parseFeed, type ParsedItem } from "./parser";
import { computeImportance } from "./score";

/**
 * Ingestion pipeline: fetch → parse → normalize → classify → score → dedupe → store.
 *
 * Every stage is defensive. A single dead feed must never fail the run, and a
 * malformed entry must never fail its feed — failures are recorded against the
 * source so SOURCE HEALTH can show them.
 */

/** Several publishers 403 non-browser agents; this UA is accepted broadly. */
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) " +
  "Chrome/126.0.0.0 Safari/537.36 TECH-NEXUS/1.0";

const FETCH_TIMEOUT_MS = 20_000;
/** Items taken per feed per run — arXiv feeds return hundreds. */
const MAX_ITEMS_PER_FEED = 40;
/** Items older than this are skipped; the dashboard is about what is happening now. */
const MAX_AGE_DAYS = 21;
/** Parallel feed fetches. Kept low to stay polite to origins. */
const CONCURRENCY = 6;

export interface SourceIngestReport {
  source_id: string;
  source_name: string;
  source_type: SourceType;
  status: SourceStatus;
  fetched: number;
  added: number;
  papers: number;
  /** True when an X account was inside its cooldown and no request was made. */
  skipped: boolean;
  error: string | null;
  duration_ms: number;
}

export interface IngestReport {
  started_at: string;
  finished_at: string;
  duration_ms: number;
  sources_total: number;
  sources_ok: number;
  articles_added: number;
  papers_added: number;
  x_posts_added: number;
  events_detected: number;
  /** Trending topics written to the materialized snapshot this run. */
  signals_computed: number;
  results: SourceIngestReport[];
}

async function fetchFeed(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
      "accept-language": "en",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    // Feeds are re-fetched on a schedule; Next's data cache would defeat that.
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  const body = await res.text();
  if (!body.trim()) throw new Error("Empty response body");
  return body;
}

/** Turns a parsed feed item into a fully normalized Article. */
export function normalizeArticle(item: ParsedItem, source: Source): Article | null {
  const url = canonicalizeUrl(item.link);
  if (!url) return null;

  const publishedAt = item.published_at ?? new Date().toISOString();
  const body = item.content || item.description;
  const classification = classify(item.title, body, item.categories, source);
  const tags = extractTags(item.title, body, classification);

  const importance = computeImportance({
    title: item.title,
    body,
    published_at: publishedAt,
    sourceWeight: source.weight,
    category: classification.category,
    tags,
    confidence: classification.confidence,
  });

  const urlHash = hashString(url);
  const now = new Date().toISOString();

  return {
    id: stableId("art", url),
    title: truncate(item.title, 300),
    url,
    source_id: source.id,
    source_name: source.name,
    author: item.author,
    published_at: publishedAt,
    description: item.description ? truncate(item.description, 600) : null,
    content: body ? body.slice(0, 12000) : null,
    image_url: item.image_url,
    category: classification.category,
    tags,
    importance_score: importance,
    ai_summary: null,
    url_hash: urlHash,
    is_demo: false,
    source_type: source.source_type,
    metadata: {},
    event_id: null,
    created_at: now,
    updated_at: now,
  };
}

function normalizePaper(item: ParsedItem, source: Source): ResearchPaper | null {
  if (!item.arxiv_id) return null;
  const authors = item.author
    ? item.author.split(/,|;| and /).map((a) => a.trim()).filter(Boolean).slice(0, 12)
    : [];
  return {
    id: stableId("pap", item.arxiv_id),
    arxiv_id: item.arxiv_id,
    title: truncate(item.title, 300),
    authors,
    published_at: item.published_at ?? new Date().toISOString(),
    abstract: (item.content || item.description).slice(0, 4000),
    topics: item.categories.slice(0, 6),
    url: item.link,
    pdf_url: `https://arxiv.org/pdf/${item.arxiv_id.replace(/v\d+$/, "")}`,
    ai_summary: null,
    primary_category: item.categories[0] ?? source.category,
    is_demo: false,
    created_at: new Date().toISOString(),
  };
}

/**
 * Fetches one monitored X account.
 *
 * Quota discipline, in order of cheapness:
 *  1. A cooldown skip so repeated syncs cannot burn the quota (no request).
 *  2. `since_id` so only genuinely new posts are returned.
 *  3. A local rate-limit gate inside the provider, which refuses before
 *     spending a request the API would reject anyway.
 */
async function ingestXAccount(
  source: Source,
  store: DataStore,
  base: SourceIngestReport,
): Promise<SourceIngestReport> {
  const provider = getXProvider();

  if (!provider.live) {
    base.status = "NOT_CONFIGURED";
    base.error = "X_BEARER_TOKEN is not set";
    return base;
  }
  if (!source.x_user_id) {
    base.status = "DEGRADED";
    base.error = "Account has no resolved X user id — remove and re-add it";
    return base;
  }

  // Cooldown: never poll the same account more often than the configured floor.
  if (source.last_synced) {
    const ageMinutes = (Date.now() - new Date(source.last_synced).getTime()) / 60_000;
    if (ageMinutes < X_SYNC_COOLDOWN_MINUTES) {
      base.status = source.status === "OFFLINE" ? "DEGRADED" : "ONLINE";
      base.skipped = true;
      base.error = null;
      return base;
    }
  }

  try {
    // Highest post id already stored for this account = incremental cursor.
    const existing = await store.listArticles({
      source_id: source.id,
      limit: 1,
      rank: "recent",
    });
    const sinceId = existing.items[0]?.metadata?.x?.post_id ?? null;

    const posts = await provider.getUserPosts(source.x_user_id, {
      sinceId,
      maxResults: X_MAX_POSTS_PER_ACCOUNT,
      excludeReplies: true,
      excludeReposts: true,
    });
    base.fetched = posts.length;

    const articles: Article[] = [];
    const seen = new Set<string>();
    for (const post of posts) {
      const normalized = normalizeXPost(post, source);
      if (!normalized) continue;
      if (seen.has(normalized.article.url_hash)) continue;
      seen.add(normalized.article.url_hash);
      articles.push(normalized.article);
    }

    base.added = articles.length ? await store.insertArticles(articles) : 0;
  } catch (err) {
    if (err instanceof XRateLimitError) {
      base.status = "RATE_LIMITED";
      base.error = err.message;
    } else if (err instanceof XNotConfiguredError) {
      base.status = "NOT_CONFIGURED";
      base.error = err.message;
    } else if (err instanceof XApiError) {
      base.status = "OFFLINE";
      base.error = err.message;
    } else {
      base.status = "OFFLINE";
      base.error = (err as Error).message.slice(0, 300);
    }
  }

  return base;
}

async function ingestSource(source: Source, store: DataStore): Promise<SourceIngestReport> {
  const started = Date.now();
  const base: SourceIngestReport = {
    source_id: source.id,
    source_name: source.name,
    source_type: source.source_type,
    status: "ONLINE",
    fetched: 0,
    added: 0,
    papers: 0,
    skipped: false,
    error: null,
    duration_ms: 0,
  };

  // X accounts take the API path; everything else is fetched as a feed.
  if (source.source_type === "X") {
    const result = await ingestXAccount(source, store, base);
    result.duration_ms = Date.now() - started;
    // A cooldown skip is not a sync — recording it would reset the cooldown.
    if (!result.skipped) {
      await store.recordSourceSync(source.id, {
        status: result.status,
        added: result.added,
        error: result.error,
      });
    }
    return result;
  }

  if (!source.rss_url) {
    base.status = "DEGRADED";
    base.error = `Source type ${source.source_type} has no feed URL`;
    base.duration_ms = Date.now() - started;
    await store.recordSourceSync(source.id, {
      status: base.status,
      added: 0,
      error: base.error,
    });
    return base;
  }

  try {
    const xml = await fetchFeed(source.rss_url);
    const feed = parseFeed(xml);
    const cutoff = Date.now() - MAX_AGE_DAYS * 86400_000;

    const items = feed.items
      .filter((item) => {
        if (!item.published_at) return true; // undated items are treated as current
        return new Date(item.published_at).getTime() >= cutoff;
      })
      .slice(0, MAX_ITEMS_PER_FEED);

    base.fetched = items.length;

    const articles: Article[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      const article = normalizeArticle(item, source);
      if (!article) continue;
      // Intra-batch dedupe: some feeds repeat an entry across pages.
      if (seen.has(article.url_hash)) continue;
      seen.add(article.url_hash);
      articles.push(article);
    }

    base.added = articles.length ? await store.insertArticles(articles) : 0;

    if (ARXIV_SOURCE_IDS.includes(source.id)) {
      const papers = items
        .map((item) => normalizePaper(item, source))
        .filter((p): p is ResearchPaper => p !== null);
      if (papers.length) base.papers = await store.insertPapers(papers);
    }

    if (base.fetched === 0) {
      base.status = "DEGRADED";
      base.error = "Feed reachable but returned no recent items";
    }
  } catch (err) {
    base.status = "OFFLINE";
    base.error = (err as Error).message.slice(0, 300);
  }

  base.duration_ms = Date.now() - started;
  await store.recordSourceSync(source.id, {
    status: base.status,
    added: base.added,
    error: base.error,
  });
  return base;
}

/**
 * Runs a full ingestion pass over every enabled source.
 * `sourceIds` restricts the run to specific feeds (used by the per-source retry).
 */
export async function runIngestion(
  store: DataStore,
  opts: { sourceIds?: string[]; types?: SourceType[] } = {},
): Promise<IngestReport> {
  const startedAt = new Date();
  await store.ensureSeedSources();

  const all = await store.listSources({ enabledOnly: true });

  let targets = opts.sourceIds?.length
    ? all.filter((s) => opts.sourceIds!.includes(s.id))
    : all;
  if (opts.types?.length) {
    targets = targets.filter((s) => opts.types!.includes(s.source_type));
  }

  // Without credentials, X accounts are reported as NOT CONFIGURED rather than
  // attempted — but only when the caller did not ask for them specifically, so
  // an explicit X sync still returns a precise reason.
  if (!hasX && !opts.sourceIds?.length && !opts.types?.length) {
    targets = targets.filter((s) => s.source_type !== "X");
  }

  // Budget the API: sync the least-recently-synced accounts first, capped per
  // run, so a large watchlist rotates instead of exhausting the quota at once.
  const xTargets = targets
    .filter((s) => s.source_type === "X")
    .sort((a, b) => (a.last_synced ?? "").localeCompare(b.last_synced ?? ""))
    .slice(0, opts.sourceIds?.length ? undefined : X_ACCOUNTS_PER_RUN);

  const feedTargets = targets.filter((s) => s.source_type !== "X");
  const scheduled = [...feedTargets, ...xTargets];

  const queue = [...scheduled];
  const results: SourceIngestReport[] = [];

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length || 1) }, async () => {
      while (queue.length) {
        const source = queue.shift();
        if (!source) break;
        results.push(await ingestSource(source, store));
      }
    }),
  );

  const articlesAdded = results.reduce((sum, r) => sum + r.added, 0);

  // Post-processing over the fresh corpus. Both passes are enhancements: a
  // failure here must never fail an ingestion run that already stored articles.
  let eventsDetected = 0;
  let signalsComputed = 0;

  if (articlesAdded > 0) {
    // One read serves both clustering and signals.
    let window: Article[] = [];
    try {
      window = await store.recentArticles(isoDaysAgo(21), 600);
    } catch (err) {
      console.error("[ingest] post-processing read failed", err);
    }

    if (window.length) {
      // Cluster so X posts, company posts, news and preprints about the same
      // development are correlated.
      try {
        const recent = window.filter((a) => a.published_at >= isoDaysAgo(7));
        const { events, assignments } = clusterArticles(recent);
        if (events.length) await store.upsertTechEvents(events);
        // Always run the assignment pass, even with no events: it is also what
        // clears articles that dropped out of a cluster and prunes events left
        // without members.
        await store.assignArticlesToEvents(
          assignments,
          recent.map((a) => a.id),
        );
        eventsDetected = events.length;
      } catch (err) {
        console.error("[ingest] clustering failed", err);
      }

      // Materialize TECHNOLOGY SIGNALS here rather than on every dashboard
      // request. Momentum needs two 7-day windows, hence the 21-day read.
      try {
        const signals = computeSignals(window, { windowDays: 7, limit: 12 });
        await store.replaceSignals(signals);
        signalsComputed = signals.length;
      } catch (err) {
        console.error("[ingest] signal computation failed", err);
      }
    }
  }

  // Project the curated knowledge graph into the topics table. Idempotent and
  // cheap; keeps the DB in step when nodes are added in code.
  try {
    await store.upsertTopics(
      TECH_NODES.map((node) => ({
        id: node.id,
        label: node.label,
        category: node.category,
        parent_id: node.parent,
        description: node.blurb,
        keywords: node.keywords,
      })),
    );
  } catch (err) {
    console.error("[ingest] topic projection failed", err);
  }

  const finishedAt = new Date();
  results.sort((a, b) => b.added - a.added);

  return {
    started_at: startedAt.toISOString(),
    finished_at: finishedAt.toISOString(),
    duration_ms: finishedAt.getTime() - startedAt.getTime(),
    sources_total: scheduled.length,
    sources_ok: results.filter((r) => r.status === "ONLINE").length,
    articles_added: articlesAdded,
    papers_added: results.reduce((sum, r) => sum + r.papers, 0),
    x_posts_added: results
      .filter((r) => r.source_type === "X")
      .reduce((sum, r) => sum + r.added, 0),
    events_detected: eventsDetected,
    signals_computed: signalsComputed,
    results,
  };
}
