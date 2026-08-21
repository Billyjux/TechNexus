import { DEFAULT_INTERESTS } from "@/lib/categories";
import { demoArticles, demoPapers } from "@/lib/seed/demo-articles";
import { SEED_SOURCES } from "@/lib/sources";
import type {
  AiConversation,
  AiMessage,
  Article,
  ArticleFilter,
  CategoryId,
  EntityProfile,
  EntityRelated,
  EventIntelligenceRow,
  Paged,
  Project,
  ProjectBlueprint,
  ReadingEvent,
  ResearchPaper,
  SavedArticle,
  Source,
  TechEvent,
  TagCooccurrence,
  TagFirstSeen,
  TechnologySignal,
  TopicAffinity,
  TopicKind,
  TopicStance,
  TopicStanceRow,
  TopicVelocityPoint,
  TopicNode,
  UserPreferences,
} from "@/lib/types";
import { randomId, tokenize } from "@/lib/utils";

import { verificationFor } from "@/lib/intelligence/events";
import { matchesEventQuery } from "@/lib/search";

import { stanceKey } from "./store";
import type { DataStore, SavedEntry, SourceSyncResult } from "./store";

/**
 * In-process fallback store.
 *
 * Used when Supabase is not configured, so the app is fully functional on a
 * clean checkout: real RSS ingestion writes here, and the demo corpus provides
 * something to look at before the first sync. State lives for the lifetime of
 * the server process — it is a development and single-operator convenience,
 * not a production database.
 */

interface MemoryState {
  sources: Map<string, Source>;
  articles: Map<string, Article>;
  techEvents: Map<string, TechEvent>;
  urlHashes: Map<string, string>;
  papers: Map<string, ResearchPaper>;
  saved: Map<string, SavedArticle>;
  events: ReadingEvent[];
  projects: Map<string, Project>;
  conversations: Map<string, AiConversation>;
  messages: Map<string, AiMessage[]>;
  prefs: Map<string, UserPreferences>;
  cache: Map<string, { payload: unknown; expires: number | null }>;
  signals: TechnologySignal[];
  topics: Map<string, TopicNode>;
  affinity: Map<string, TopicAffinity[]>;
  seeded: boolean;
}

// Hung off globalThis so Next.js dev-mode module reloads do not wipe the corpus.
const globalRef = globalThis as unknown as { __technexus_state?: MemoryState };

function state(): MemoryState {
  if (!globalRef.__technexus_state) {
    globalRef.__technexus_state = {
      sources: new Map(),
      articles: new Map(),
      techEvents: new Map(),
      urlHashes: new Map(),
      papers: new Map(),
      saved: new Map(),
      events: [],
      projects: new Map(),
      conversations: new Map(),
      messages: new Map(),
      prefs: new Map(),
      cache: new Map(),
      signals: [],
      topics: new Map(),
      affinity: new Map(),
      seeded: false,
    };
  }
  const s = globalRef.__technexus_state;
  if (!s.seeded) {
    s.seeded = true;
    for (const source of SEED_SOURCES) s.sources.set(source.id, { ...source });
    for (const article of demoArticles()) {
      s.articles.set(article.id, article);
      s.urlHashes.set(article.url_hash, article.id);
    }
    for (const paper of demoPapers()) s.papers.set(paper.id, paper);
  }
  return s;
}

function matchesFilter(article: Article, filter: ArticleFilter): boolean {
  if (filter.category && article.category !== filter.category) return false;
  if (filter.source_id && article.source_id !== filter.source_id) return false;
  if (filter.source_types?.length && !filter.source_types.includes(article.source_type)) {
    return false;
  }
  if (filter.event_id && article.event_id !== filter.event_id) return false;
  if (filter.tag && !article.tags.some((t) => t.toLowerCase() === filter.tag!.toLowerCase())) {
    return false;
  }
  if (filter.since && article.published_at < filter.since) return false;
  if (filter.query) {
    const haystack =
      `${article.title} ${article.description ?? ""} ${article.tags.join(" ")} ${article.source_name}`.toLowerCase();
    const terms = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.every((term) => haystack.includes(term))) return false;
  }
  return true;
}

/** Blends recency with importance so a strong story does not vanish overnight. */
function signalRank(article: Article): number {
  const ageHours = (Date.now() - new Date(article.published_at).getTime()) / 3600_000;
  const decay = Math.exp(-ageHours / 60);
  return article.importance_score * (0.45 + 0.55 * decay);
}

function defaultPrefs(userId: string): UserPreferences {
  return {
    user_id: userId,
    interests: { ...DEFAULT_INTERESTS },
    notification_categories: ["ROBOTICS", "EMBEDDED", "PHYSICAL_AI"],
    daily_brief_enabled: true,
    weekly_report_enabled: true,
    display_name: "OPERATOR",
    updated_at: new Date().toISOString(),
  };
}

/**
 * UTC bucket start, matching Postgres `date_trunc(unit, ts)` on a UTC database.
 *
 * Weeks start Monday, as they do in Postgres — a Sunday-start bucket would put
 * the same article in a different week here than in the SQL implementation.
 */
function truncateUtc(iso: string, unit: "day" | "week"): string {
  const date = new Date(iso);
  date.setUTCHours(0, 0, 0, 0);
  if (unit === "week") {
    // getUTCDay(): 0 = Sunday. Postgres treats Monday as day 1 of the week.
    const dayOfWeek = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - dayOfWeek);
  }
  return date.toISOString();
}

export class MemoryStore implements DataStore {
  readonly kind = "memory" as const;

  async healthy(): Promise<boolean> {
    return true;
  }

  // ---- sources -----------------------------------------------------------
  async listSources(opts?: { enabledOnly?: boolean }): Promise<Source[]> {
    const all = [...state().sources.values()];
    const filtered = opts?.enabledOnly ? all.filter((s) => s.enabled) : all;
    return filtered.sort((a, b) => a.name.localeCompare(b.name));
  }

  async getSource(id: string): Promise<Source | null> {
    return state().sources.get(id) ?? null;
  }

  async ensureSeedSources(): Promise<void> {
    const s = state();
    for (const seed of SEED_SOURCES) {
      if (!s.sources.has(seed.id)) s.sources.set(seed.id, { ...seed });
    }
  }

  async reconcileSourceTypes(): Promise<{ sources: number; articles: number }> {
    // Mirrors SupabaseStore exactly, including the counts it reports. This
    // store never had the bug — it stores the whole seed object — but the
    // method must still converge and still report zero on a second call, or
    // the two implementations would disagree about what a repair means.
    const s = state();
    const expected = new Map(SEED_SOURCES.map((seed) => [seed.id, seed.source_type]));

    let sources = 0;
    for (const source of s.sources.values()) {
      const want = expected.get(source.id);
      // Not in the registry — not ours to touch.
      if (!want || want === source.source_type) continue;
      source.source_type = want;
      sources++;
    }

    let articles = 0;
    for (const article of s.articles.values()) {
      const want = expected.get(article.source_id);
      if (!want || want === article.source_type) continue;
      article.source_type = want;
      articles++;
    }

    return { sources, articles };
  }

  async recordSourceSync(id: string, result: SourceSyncResult): Promise<void> {
    const source = state().sources.get(id);
    if (!source) return;
    source.status = result.status;
    source.last_error = result.error;
    source.last_synced = new Date().toISOString();
    source.article_count += Math.max(0, result.added);
  }

  async setSourceEnabled(id: string, enabled: boolean): Promise<void> {
    const source = state().sources.get(id);
    if (source) source.enabled = enabled;
  }

  // ---- X accounts --------------------------------------------------------
  async listXAccounts(): Promise<Source[]> {
    return [...state().sources.values()]
      .filter((s) => s.source_type === "X")
      .sort((a, b) => Number(b.priority) - Number(a.priority) || a.name.localeCompare(b.name));
  }

  async upsertSource(source: Source): Promise<Source> {
    const existing = state().sources.get(source.id);
    // Preserve accumulated health/sync state when re-adding a known account.
    const merged: Source = existing
      ? {
          ...source,
          last_synced: existing.last_synced,
          article_count: existing.article_count,
          status: existing.status,
          last_error: existing.last_error,
        }
      : source;
    state().sources.set(source.id, merged);
    return merged;
  }

  async updateSource(id: string, patch: Partial<Source>): Promise<Source | null> {
    const source = state().sources.get(id);
    if (!source) return null;
    const next = { ...source, ...patch, id };
    state().sources.set(id, next);
    return next;
  }

  async removeSource(id: string): Promise<void> {
    const s = state();
    s.sources.delete(id);
    // Drop the source's articles too, so the feed cannot reference a source
    // that no longer exists.
    for (const [articleId, article] of s.articles) {
      if (article.source_id === id) {
        s.articles.delete(articleId);
        s.urlHashes.delete(article.url_hash);
      }
    }
  }

  // ---- tech events (story clusters) --------------------------------------
  async listTechEvents(
    opts: { limit?: number; offset?: number; since?: string | null } = {},
  ): Promise<Paged<TechEvent>> {
    const limit = opts.limit ?? 20;
    const offset = opts.offset ?? 0;
    const items = [...state().techEvents.values()]
      .filter((e) => !opts.since || e.last_update_at >= opts.since)
      .sort((a, b) => b.last_update_at.localeCompare(a.last_update_at));
    return {
      items: items.slice(offset, offset + limit),
      total: items.length,
      has_more: offset + limit < items.length,
    };
  }

  async getTechEvent(id: string): Promise<TechEvent | null> {
    return state().techEvents.get(id) ?? null;
  }

  async upsertTechEvents(events: TechEvent[]): Promise<void> {
    const s = state();
    for (const event of events) {
      const existing = s.techEvents.get(event.id);
      s.techEvents.set(event.id, {
        ...event,
        // A generated summary is expensive; never lose it on recluster.
        summary: event.summary ?? existing?.summary ?? null,
        created_at: existing?.created_at ?? event.created_at,
      });
    }
  }

  async assignArticlesToEvents(
    assignments: Map<string, string>,
    consideredIds: string[],
  ): Promise<void> {
    const s = state();

    // Clear articles this pass considered but did not cluster, so a shifted
    // window cannot leave an article pointing at an event that dropped it.
    for (const id of consideredIds) {
      if (assignments.has(id)) continue;
      const article = s.articles.get(id);
      if (article) article.event_id = null;
    }

    for (const [articleId, eventId] of assignments) {
      const article = s.articles.get(articleId);
      if (article) article.event_id = eventId;
    }

    // Drop events nothing references any more.
    const referenced = new Set<string>();
    for (const article of s.articles.values()) {
      if (article.event_id) referenced.add(article.event_id);
    }
    for (const id of [...s.techEvents.keys()]) {
      if (!referenced.has(id)) s.techEvents.delete(id);
    }
  }

  async findArticlesByUrlHashes(hashes: string[]): Promise<Article[]> {
    const s = state();
    const out: Article[] = [];
    for (const hash of hashes) {
      const id = s.urlHashes.get(hash);
      const article = id ? s.articles.get(id) : undefined;
      if (article) out.push(article);
    }
    return out;
  }

  async eventIntelligence(since: string | null = null): Promise<EventIntelligenceRow[]> {
    // Mirrors migration 007's SQL, including the five-minute generation bucket,
    // so an offline result matches one computed against Postgres.
    const s = state();
    const byEvent = new Map<string, Article[]>();
    for (const article of s.articles.values()) {
      if (!article.event_id) continue;
      // Only events that actually exist, matching the SQL's inner join.
      if (!s.techEvents.has(article.event_id)) continue;
      const list = byEvent.get(article.event_id) ?? [];
      list.push(article);
      byEvent.set(article.event_id, list);
    }

    return [...byEvent.entries()].map(([eventId, members]) => {
      const published = members.map((m) => m.published_at).sort();
      const ingested = members.map((m) => m.created_at).sort();
      const top = [...members].sort(
        (a, b) => b.importance_score - a.importance_score || a.id.localeCompare(b.id),
      )[0];

      return {
        event_id: eventId,
        member_count: members.length,
        distinct_sources: new Set(members.map((m) => m.source_id)).size,
        distinct_source_types: new Set(members.map((m) => m.source_type)).size,
        source_types: [...new Set(members.map((m) => m.source_type))].sort(),
        first_published_at: published[0],
        last_published_at: published[published.length - 1],
        first_ingested_at: ingested[0],
        last_ingested_at: ingested[ingested.length - 1],
        new_members_since: since
          ? members.filter((m) => m.created_at >= since).length
          : 0,
        // floor(epoch_seconds / 300), matching the SQL exactly.
        ingestion_generations: new Set(
          members.map((m) => Math.floor(new Date(m.created_at).getTime() / 1000 / 300)),
        ).size,
        top_article_id: top?.id ?? null,
        top_article_score: top?.importance_score ?? 0,
      };
    });
  }

  async reconcileEventVerification(): Promise<number> {
    
    const rows = await this.eventIntelligence(null);
    let changed = 0;

    for (const row of rows) {
      const sourceTypes = [...row.source_types].sort();
      const verification = verificationFor(sourceTypes);
      const event = await this.getTechEvent(row.event_id);
      if (!event) continue;

      const sameTypes =
        event.source_types.length === sourceTypes.length &&
        [...event.source_types].sort().every((t, i) => t === sourceTypes[i]);
      if (sameTypes && event.verification === verification) continue;

      state().techEvents.set(row.event_id, { ...event, source_types: sourceTypes, verification });
      changed++;
    }

    return changed;
  }

  // ---- technology signals ------------------------------------------------
  async listSignals(limit = 8): Promise<TechnologySignal[]> {
    return state().signals.slice(0, limit);
  }

  async replaceSignals(signals: TechnologySignal[]): Promise<void> {
    // Whole-snapshot replacement: a topic that stopped trending must disappear,
    // which an upsert would not achieve.
    const computedAt = new Date().toISOString();
    state().signals = signals.map((s) => ({ ...s, computed_at: computedAt }));
  }

  // ---- topics ------------------------------------------------------------
  async listTopics(): Promise<TopicNode[]> {
    return [...state().topics.values()];
  }

  async upsertTopics(topics: TopicNode[]): Promise<void> {
    const s = state();
    for (const topic of topics) s.topics.set(topic.id, topic);
  }

  // ---- technology intelligence (derived, not stored) ---------------------
  // Mirrors migration 006's SQL functions in process. The semantics are copied
  // deliberately — bucket truncation in UTC (Supabase runs date_trunc in UTC),
  // the same argument clamps, the same ordering and the same sample selection —
  // so a result computed offline matches one computed against Postgres. A
  // fallback store that answers a different question is worse than none.
  async topicVelocity(
    opts: { days?: number; bucket?: "day" | "week"; limitTags?: number } = {},
  ): Promise<TopicVelocityPoint[]> {
    const days = Math.max(1, Math.min(opts.days ?? 21, 365));
    const unit = opts.bucket === "week" ? "week" : "day";
    const limitTags = Math.max(1, Math.min(opts.limitTags ?? 12, 60));
    const since = Date.now() - days * 86400_000;

    const scoped = [...state().articles.values()].filter(
      (a) => new Date(a.published_at).getTime() >= since,
    );

    const bucketTotals = new Map<string, number>();
    const perBucketTag = new Map<string, Map<string, number>>();
    const tagTotals = new Map<string, number>();

    for (const article of scoped) {
      const bucket = truncateUtc(article.published_at, unit);
      bucketTotals.set(bucket, (bucketTotals.get(bucket) ?? 0) + 1);

      let tags = perBucketTag.get(bucket);
      if (!tags) {
        tags = new Map();
        perBucketTag.set(bucket, tags);
      }
      // A tag repeated on one article counts once, matching the join against
      // article_tags whose primary key is (article_id, tag).
      for (const tag of new Set(article.tags)) {
        tags.set(tag, (tags.get(tag) ?? 0) + 1);
        tagTotals.set(tag, (tagTotals.get(tag) ?? 0) + 1);
      }
    }

    const topTags = new Set(
      [...tagTotals.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, limitTags)
        .map(([tag]) => tag),
    );

    const points: TopicVelocityPoint[] = [];
    for (const [bucket, tags] of perBucketTag) {
      for (const [tag, mentions] of tags) {
        if (!topTags.has(tag)) continue;
        points.push({
          bucket_start: bucket,
          tag,
          mentions,
          bucket_total: bucketTotals.get(bucket) ?? 0,
        });
      }
    }

    return points.sort(
      (a, b) => a.bucket_start.localeCompare(b.bucket_start) || b.mentions - a.mentions,
    );
  }

  async tagCooccurrence(
    opts: { since?: string | null; minCount?: number; limit?: number } = {},
  ): Promise<TagCooccurrence[]> {
    const minCount = Math.max(1, opts.minCount ?? 3);
    const limit = Math.max(1, Math.min(opts.limit ?? 40, 200));

    const scoped = [...state().articles.values()].filter(
      (a) => !opts.since || a.published_at >= opts.since,
    );

    const pairs = new Map<string, { a: string; b: string; articles: Article[] }>();
    for (const article of scoped) {
      // Sorted and de-duplicated so each unordered pair is counted once, which
      // is what `a.tag < b.tag` achieves in SQL.
      const tags = [...new Set(article.tags)].sort();
      for (let i = 0; i < tags.length; i++) {
        for (let j = i + 1; j < tags.length; j++) {
          const key = `${tags[i]}\u0000${tags[j]}`;
          const entry = pairs.get(key) ?? { a: tags[i], b: tags[j], articles: [] };
          entry.articles.push(article);
          pairs.set(key, entry);
        }
      }
    }

    return [...pairs.values()]
      .filter((entry) => entry.articles.length >= minCount)
      .map((entry) => ({
        tag_a: entry.a,
        tag_b: entry.b,
        pair_count: entry.articles.length,
        sample_article_ids: [...entry.articles]
          .sort((x, y) => y.importance_score - x.importance_score)
          .slice(0, 5)
          .map((x) => x.id),
      }))
      .sort((x, y) => y.pair_count - x.pair_count || x.tag_a.localeCompare(y.tag_a))
      .slice(0, limit);
  }

  async tagFirstSeen(): Promise<TagFirstSeen[]> {
    const byTag = new Map<string, Article[]>();
    for (const article of state().articles.values()) {
      for (const tag of new Set(article.tags)) {
        const list = byTag.get(tag) ?? [];
        list.push(article);
        byTag.set(tag, list);
      }
    }

    return [...byTag.entries()]
      .map(([tag, articles]) => {
        const dates = articles.map((a) => a.published_at);
        return {
          tag,
          first_seen_at: dates.reduce((min, d) => (d < min ? d : min), dates[0]),
          last_seen_at: dates.reduce((max, d) => (d > max ? d : max), dates[0]),
          total_mentions: articles.length,
          sample_article_ids: [...articles]
            .sort((x, y) => y.published_at.localeCompare(x.published_at))
            .slice(0, 5)
            .map((x) => x.id),
        };
      })
      .sort((a, b) => b.first_seen_at.localeCompare(a.first_seen_at));
  }

  async entityProfile(
    tag: string,
    opts: { relatedLimit?: number; articleLimit?: number } = {},
  ): Promise<EntityProfile | null> {
    // Mirrors migration 008's SQL exactly: the same windows, the same ordering
    // and the same "no articles means no entity" rule, so an offline result
    // matches one computed against Postgres.
    const relatedLimit = Math.max(1, Math.min(opts.relatedLimit ?? 8, 50));
    const articleLimit = Math.max(1, Math.min(opts.articleLimit ?? 8, 50));

    const s = state();
    const tagged = [...s.articles.values()].filter((a) => a.tags.includes(tag));
    if (!tagged.length) return null;

    const now = Date.now();
    const since7 = new Date(now - 7 * 86400_000).toISOString();
    const since14 = new Date(now - 14 * 86400_000).toISOString();

    const relatedCounts = new Map<string, number>();
    for (const article of tagged) {
      for (const other of new Set(article.tags)) {
        if (other === tag) continue;
        relatedCounts.set(other, (relatedCounts.get(other) ?? 0) + 1);
      }
    }
    const related: EntityRelated[] = [...relatedCounts.entries()]
      .map(([t, count]) => ({ tag: t, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, relatedLimit);

    const memberEventIds = new Set(tagged.map((a) => a.event_id).filter(Boolean) as string[]);
    const events = [...s.techEvents.values()]
      .filter((e) => e.tags.includes(tag) || memberEventIds.has(e.id))
      .sort(
        (a, b) =>
          b.importance_score - a.importance_score ||
          b.last_update_at.localeCompare(a.last_update_at),
      )
      .slice(0, 10)
      .map((e) => ({
        id: e.id,
        title: e.title,
        verification: e.verification,
        member_count: e.member_count,
        importance_score: e.importance_score,
        last_update_at: e.last_update_at,
      }));

    const published = tagged.map((a) => a.published_at).sort();

    return {
      tag,
      article_count: tagged.length,
      first_seen_at: published[0] ?? null,
      last_seen_at: published[published.length - 1] ?? null,
      articles_7d: tagged.filter((a) => a.published_at >= since7).length,
      articles_prior_7d: tagged.filter(
        (a) => a.published_at >= since14 && a.published_at < since7,
      ).length,
      categories: [...new Set(tagged.map((a) => a.category))].sort(),
      related,
      events,
      top_article_ids: [...tagged]
        .sort(
          (a, b) =>
            b.importance_score - a.importance_score ||
            b.published_at.localeCompare(a.published_at),
        )
        .slice(0, articleLimit)
        .map((a) => a.id),
    };
  }

  async searchEvents(query: string, limit = 10): Promise<TechEvent[]> {
    const all = await this.listTechEvents({ limit: 500 });
    return all.items.filter((e) => matchesEventQuery(e, query)).slice(0, limit);
  }

  // ---- articles ----------------------------------------------------------
  async listArticles(filter: ArticleFilter): Promise<Paged<Article>> {
    const limit = filter.limit ?? 30;
    const offset = filter.offset ?? 0;
    const matched = [...state().articles.values()].filter((a) => matchesFilter(a, filter));
    matched.sort((a, b) =>
      filter.rank === "signal"
        ? signalRank(b) - signalRank(a)
        : b.published_at.localeCompare(a.published_at),
    );
    return {
      items: matched.slice(offset, offset + limit),
      total: matched.length,
      has_more: offset + limit < matched.length,
    };
  }

  async getArticle(id: string): Promise<Article | null> {
    return state().articles.get(id) ?? null;
  }

  async getArticles(ids: string[]): Promise<Article[]> {
    // Same contract as SupabaseStore: requested order preserved, duplicates
    // collapsed, missing ids omitted rather than returned as holes.
    const s = state();
    const unique = [...new Set(ids)];
    return unique
      .map((id) => s.articles.get(id))
      .filter((a): a is Article => a !== undefined);
  }

  async insertArticles(articles: Article[]): Promise<number> {
    const s = state();
    let added = 0;
    for (const article of articles) {
      if (s.urlHashes.has(article.url_hash)) continue;
      s.articles.set(article.id, article);
      s.urlHashes.set(article.url_hash, article.id);
      added++;
    }

    // The demo seed exists only to give a clean checkout something to render.
    // Once real articles land, drop it — showing sample records alongside live
    // news is exactly the confusion the seed is supposed to avoid.
    if (added > 0) {
      for (const [id, existing] of s.articles) {
        if (!existing.is_demo) continue;
        s.articles.delete(id);
        s.urlHashes.delete(existing.url_hash);
      }
      for (const [id, paper] of s.papers) {
        if (paper.is_demo) s.papers.delete(id);
      }
    }
    return added;
  }

  async searchArticles(query: string, limit = 40): Promise<Article[]> {
    const terms = tokenize(query);
    if (!terms.length) return [];
    const scored: Array<{ article: Article; score: number }> = [];
    for (const article of state().articles.values()) {
      const title = article.title.toLowerCase();
      const body = `${article.description ?? ""} ${article.content ?? ""}`.toLowerCase();
      const tags = article.tags.join(" ").toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (title.includes(term)) score += 6;
        if (tags.includes(term)) score += 4;
        if (body.includes(term)) score += 1;
      }
      if (score > 0) scored.push({ article, score: score + signalRank(article) / 100 });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => s.article);
  }

  async recentArticles(sinceIso: string, limit = 300): Promise<Article[]> {
    return [...state().articles.values()]
      .filter((a) => a.published_at >= sinceIso)
      .sort((a, b) => b.published_at.localeCompare(a.published_at))
      .slice(0, limit);
  }

  async setArticleSummary(id: string, summary: string): Promise<void> {
    const article = state().articles.get(id);
    if (article) {
      article.ai_summary = summary;
      article.updated_at = new Date().toISOString();
    }
  }

  async totalArticles(): Promise<number> {
    return state().articles.size;
  }

  // ---- research ----------------------------------------------------------
  async listPapers(opts: {
    topic?: string | null;
    query?: string | null;
    limit?: number;
    offset?: number;
  }): Promise<Paged<ResearchPaper>> {
    const limit = opts.limit ?? 20;
    const offset = opts.offset ?? 0;
    let items = [...state().papers.values()];
    if (opts.topic) {
      const topic = opts.topic.toLowerCase();
      items = items.filter(
        (p) =>
          p.topics.some((t) => t.toLowerCase() === topic) ||
          p.primary_category.toLowerCase() === topic,
      );
    }
    if (opts.query) {
      const q = opts.query.toLowerCase();
      items = items.filter(
        (p) => p.title.toLowerCase().includes(q) || p.abstract.toLowerCase().includes(q),
      );
    }
    items.sort((a, b) => b.published_at.localeCompare(a.published_at));
    return {
      items: items.slice(offset, offset + limit),
      total: items.length,
      has_more: offset + limit < items.length,
    };
  }

  async getPaper(id: string): Promise<ResearchPaper | null> {
    return state().papers.get(id) ?? null;
  }

  async insertPapers(papers: ResearchPaper[]): Promise<number> {
    const s = state();
    let added = 0;
    for (const paper of papers) {
      if (s.papers.has(paper.id)) continue;
      s.papers.set(paper.id, paper);
      added++;
    }
    return added;
  }

  async setPaperSummary(id: string, summary: string): Promise<void> {
    const paper = state().papers.get(id);
    if (paper) paper.ai_summary = summary;
  }

  // ---- user state --------------------------------------------------------
  async getPreferences(userId: string): Promise<UserPreferences> {
    const s = state();
    let prefs = s.prefs.get(userId);
    if (!prefs) {
      prefs = defaultPrefs(userId);
      s.prefs.set(userId, prefs);
    }
    return prefs;
  }

  async savePreferences(
    userId: string,
    patch: Partial<UserPreferences>,
  ): Promise<UserPreferences> {
    const current = await this.getPreferences(userId);
    const next: UserPreferences = {
      ...current,
      ...patch,
      user_id: userId,
      updated_at: new Date().toISOString(),
    };
    state().prefs.set(userId, next);
    return next;
  }

  async listSaved(userId: string, folder?: string | null): Promise<SavedEntry[]> {
    const s = state();
    return [...s.saved.values()]
      .filter((row) => row.user_id === userId && (!folder || row.folder === folder))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((saved) => ({ saved, article: s.articles.get(saved.article_id) ?? null }));
  }

  async savedIds(userId: string): Promise<Set<string>> {
    return new Set(
      [...state().saved.values()].filter((r) => r.user_id === userId).map((r) => r.article_id),
    );
  }

  async saveArticle(userId: string, articleId: string, folder: string): Promise<void> {
    const s = state();
    const key = `${userId}:${articleId}`;
    const existing = s.saved.get(key);
    if (existing) {
      existing.folder = folder;
      return;
    }
    s.saved.set(key, {
      id: randomId("sav"),
      user_id: userId,
      article_id: articleId,
      folder,
      note: null,
      created_at: new Date().toISOString(),
    });
  }

  async unsaveArticle(userId: string, articleId: string): Promise<void> {
    state().saved.delete(`${userId}:${articleId}`);
  }

  async listFolders(userId: string): Promise<string[]> {
    return [
      ...new Set(
        [...state().saved.values()].filter((r) => r.user_id === userId).map((r) => r.folder),
      ),
    ].sort();
  }

  async recordEvent(
    userId: string,
    articleId: string | null,
    category: CategoryId,
    event: ReadingEvent["event"],
    subject: string | null = null,
  ): Promise<void> {
    const s = state();
    s.events.push({
      id: randomId("evt"),
      user_id: userId,
      article_id: articleId,
      category,
      event,
      subject,
      created_at: new Date().toISOString(),
    });
    // Bound the in-memory history so a long-running dev server cannot grow without limit.
    if (s.events.length > 5000) s.events.splice(0, s.events.length - 5000);
  }

  async listEvents(userId: string, limit = 200): Promise<ReadingEvent[]> {
    return state()
      .events.filter((e) => e.user_id === userId)
      .slice(-limit)
      .reverse();
  }

  async readIds(userId: string): Promise<Set<string>> {
    return new Set(
      state()
        .events.filter(
          (e): e is ReadingEvent & { article_id: string } =>
            e.user_id === userId && e.event === "read" && e.article_id !== null,
        )
        .map((e) => e.article_id),
    );
  }

  // ---- learned affinity --------------------------------------------------
  async listAffinity(userId: string, limit = 100): Promise<TopicAffinity[]> {
    return (state().affinity.get(userId) ?? []).slice(0, limit);
  }

  async replaceAffinity(userId: string, rows: TopicAffinity[]): Promise<void> {
    // Whole-profile replacement: a topic that decayed out must disappear, which
    // an upsert would not achieve.
    //
    // The declared half of the profile is not part of that replacement. Stances
    // are carried onto the incoming rows, and any stance on a topic the decay
    // model no longer scores is re-added as a score-0 row — otherwise following
    // something you have not read yet would be erased by your next interaction.
    const previous = state().affinity.get(userId) ?? [];
    const stances = new Map(
      previous
        .filter((row) => row.stance)
        .map((row) => [stanceKey(row.kind, row.topic), row.stance as TopicStance]),
    );

    const next = rows.map((row) => ({
      ...row,
      stance: stances.get(stanceKey(row.kind, row.topic)) ?? null,
    }));

    const scored = new Set(next.map((row) => stanceKey(row.kind, row.topic)));
    for (const row of previous) {
      if (!row.stance || scored.has(stanceKey(row.kind, row.topic))) continue;
      next.push({
        ...row,
        score: 0,
        weight: 0,
        interactions: 0,
        last_interaction_at: null,
        stance: row.stance,
      });
    }

    state().affinity.set(userId, next);
  }

  // ---- declared stance ---------------------------------------------------
  async listStances(userId: string): Promise<TopicStanceRow[]> {
    return (state().affinity.get(userId) ?? [])
      .filter((row) => row.stance)
      .map((row) => ({ topic: row.topic, kind: row.kind, stance: row.stance as TopicStance }));
  }

  async setStance(
    userId: string,
    kind: TopicKind,
    topic: string,
    stance: TopicStance | null,
  ): Promise<void> {
    const rows = [...(state().affinity.get(userId) ?? [])];
    const index = rows.findIndex((row) => row.kind === kind && row.topic === topic);

    if (index >= 0) {
      rows[index] = { ...rows[index], stance };
    } else {
      // Declaring interest in a topic you have never opened must create the
      // row. It starts unscored: a declaration is not an interaction.
      rows.push({
        topic,
        kind,
        score: 0,
        weight: 0,
        interactions: 0,
        last_interaction_at: null,
        stance,
      });
    }

    state().affinity.set(userId, rows);
  }

  // ---- projects ----------------------------------------------------------
  async listProjects(userId: string): Promise<Project[]> {
    return [...state().projects.values()]
      .filter((p) => p.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async getProject(userId: string, id: string): Promise<Project | null> {
    const project = state().projects.get(id);
    return project && project.user_id === userId ? project : null;
  }

  async createProject(
    userId: string,
    blueprint: ProjectBlueprint,
    source?: { id: string; title: string } | null,
  ): Promise<Project> {
    const now = new Date().toISOString();
    const project: Project = {
      id: randomId("prj"),
      user_id: userId,
      title: blueprint.title,
      summary: blueprint.summary,
      difficulty: blueprint.difficulty,
      status: "IDEA",
      components: blueprint.components,
      skills: blueprint.skills,
      steps: blueprint.steps,
      estimated_cost: blueprint.estimated_cost,
      source_article_id: source?.id ?? null,
      source_article_title: source?.title ?? null,
      created_at: now,
      updated_at: now,
    };
    state().projects.set(project.id, project);
    return project;
  }

  async updateProject(
    userId: string,
    id: string,
    patch: Partial<Project>,
  ): Promise<Project | null> {
    const project = await this.getProject(userId, id);
    if (!project) return null;
    const next = { ...project, ...patch, id, user_id: userId, updated_at: new Date().toISOString() };
    state().projects.set(id, next);
    return next;
  }

  async deleteProject(userId: string, id: string): Promise<void> {
    const project = await this.getProject(userId, id);
    if (project) state().projects.delete(id);
  }

  // ---- AI conversations --------------------------------------------------
  async getOrCreateConversation(
    userId: string,
    articleId: string | null,
    title: string,
  ): Promise<AiConversation> {
    const s = state();
    const existing = [...s.conversations.values()].find(
      (c) => c.user_id === userId && c.article_id === articleId,
    );
    if (existing) return existing;
    const conversation: AiConversation = {
      id: randomId("cnv"),
      user_id: userId,
      article_id: articleId,
      title,
      created_at: new Date().toISOString(),
    };
    s.conversations.set(conversation.id, conversation);
    s.messages.set(conversation.id, []);
    return conversation;
  }

  async listMessages(conversationId: string, limit = 50): Promise<AiMessage[]> {
    return (state().messages.get(conversationId) ?? []).slice(-limit);
  }

  async addMessage(msg: Omit<AiMessage, "id" | "created_at">): Promise<AiMessage> {
    const s = state();
    const full: AiMessage = { ...msg, id: randomId("msg"), created_at: new Date().toISOString() };
    const list = s.messages.get(msg.conversation_id) ?? [];
    list.push(full);
    s.messages.set(msg.conversation_id, list);
    return full;
  }

  async listConversations(userId: string, limit = 20): Promise<AiConversation[]> {
    return [...state().conversations.values()]
      .filter((c) => c.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }

  // ---- AI cache ----------------------------------------------------------
  async getCache<T>(key: string): Promise<T | null> {
    const entry = state().cache.get(key);
    if (!entry) return null;
    if (entry.expires && entry.expires < Date.now()) {
      state().cache.delete(key);
      return null;
    }
    return entry.payload as T;
  }

  async setCache<T>(key: string, _kind: string, payload: T, ttlSeconds?: number): Promise<void> {
    state().cache.set(key, {
      payload,
      expires: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
    });
  }
}
