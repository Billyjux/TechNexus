import type { SupabaseClient } from "@supabase/supabase-js";

import { DEFAULT_INTERESTS } from "@/lib/categories";
import { SEED_SOURCES } from "@/lib/sources";
import type {
  AiConversation,
  AiMessage,
  Article,
  ArticleFilter,
  CategoryId,
  EntityEventRef,
  EntityProfile,
  EntityRelated,
  EventIntelligenceRow,
  Paged,
  Project,
  ProjectBlueprint,
  ReadingEvent,
  ResearchPaper,
  Source,
  SourceType,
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

import { verificationFor } from "@/lib/intelligence/events";
import { matchesEventQuery, sanitizeQuery } from "@/lib/search";

import { stanceKey } from "./store";
import type { DataStore, SavedEntry, SourceSyncResult } from "./store";

/**
 * Supabase repository.
 *
 * Reads go through the request-scoped client (RLS applies); corpus writes go
 * through the service-role client, which is the only component allowed to
 * mutate shared tables. If `admin` is absent, ingestion is disabled but reads
 * still work.
 */
export class SupabaseStore implements DataStore {
  readonly kind = "supabase" as const;

  constructor(
    private readonly rls: SupabaseClient,
    private readonly admin: SupabaseClient | null,
  ) {}

  /** Client used for shared-corpus writes. */
  private get writer(): SupabaseClient {
    return this.admin ?? this.rls;
  }

  async healthy(): Promise<boolean> {
    const { error } = await this.rls.from("sources").select("id", { head: true, count: "exact" });
    return !error;
  }

  // ---- sources -----------------------------------------------------------
  async listSources(opts?: { enabledOnly?: boolean }): Promise<Source[]> {
    let query = this.rls.from("sources").select("*").order("name");
    if (opts?.enabledOnly) query = query.eq("enabled", true);
    const { data, error } = await query;
    if (error) throw new Error(`listSources: ${error.message}`);
    return (data ?? []) as Source[];
  }

  async getSource(id: string): Promise<Source | null> {
    const { data } = await this.rls.from("sources").select("*").eq("id", id).maybeSingle();
    return (data as Source) ?? null;
  }

  async ensureSeedSources(): Promise<void> {
    if (!this.admin) return;
    // Only the registry-owned columns are written; runtime health fields
    // (status, last_synced, last_error, article_count) are left to the database.
    // ignoreDuplicates keeps operator edits (enabled flags, weights) intact.
    const rows = SEED_SOURCES.map((s) => ({
      id: s.id,
      name: s.name,
      url: s.url,
      rss_url: s.rss_url,
      // Previously omitted, which left every seeded source at the column
      // default of 'RSS' — including arXiv feeds and first-party blogs — and
      // so made CONFIRMED unreachable for every event.
      source_type: s.source_type,
      category: s.category,
      logo: s.logo,
      enabled: s.enabled,
      weight: s.weight,
    }));
    const { error } = await this.admin
      .from("sources")
      .upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(`ensureSeedSources: ${error.message}`);
  }

  async reconcileSourceTypes(): Promise<{ sources: number; articles: number }> {
    if (!this.admin) throw new Error("Reconciliation requires SUPABASE_SERVICE_ROLE_KEY");

    // The registry is TypeScript, deliberately: encoding which feeds are
    // first-party or arXiv into SQL would be a second copy of a list that
    // already exists, and the two would drift.
    const expected = new Map(SEED_SOURCES.map((s) => [s.id, s.source_type]));

    const { data: current, error } = await this.admin
      .from("sources")
      .select("id, source_type");
    if (error) throw new Error(`reconcileSourceTypes: ${error.message}`);

    // Group the corrections by target type so this is a handful of statements
    // rather than one per source.
    const byType = new Map<SourceType, string[]>();
    for (const row of (current ?? []) as Array<{ id: string; source_type: SourceType }>) {
      const want = expected.get(row.id);
      // Unknown to the registry (an operator-added X account) — not ours to touch.
      if (!want || want === row.source_type) continue;
      const list = byType.get(want) ?? [];
      list.push(row.id);
      byType.set(want, list);
    }

    let sources = 0;
    for (const [type, ids] of byType) {
      const { data, error: updErr } = await this.admin
        .from("sources")
        .update({ source_type: type })
        .in("id", ids)
        .select("id");
      if (updErr) throw new Error(`reconcileSourceTypes (sources): ${updErr.message}`);
      sources += (data ?? []).length;
    }

    // articles.source_type is denormalized from the source at ingest time, so
    // correcting the sources alone leaves 600-odd rows still claiming RSS.
    // Driven off the registry's full membership rather than only the ids just
    // changed, so a partially-repaired database converges too.
    const idsByType = new Map<SourceType, string[]>();
    for (const [id, type] of expected) {
      const list = idsByType.get(type) ?? [];
      list.push(id);
      idsByType.set(type, list);
    }

    let articles = 0;
    for (const [type, ids] of idsByType) {
      const { data, error: artErr } = await this.admin
        .from("articles")
        .update({ source_type: type })
        .in("source_id", ids)
        .neq("source_type", type)
        .select("id");
      if (artErr) throw new Error(`reconcileSourceTypes (articles): ${artErr.message}`);
      articles += (data ?? []).length;
    }

    return { sources, articles };
  }

  async recordSourceSync(id: string, result: SourceSyncResult): Promise<void> {
    if (!this.admin) return;
    const { error } = await this.admin.rpc("bump_source_stats", {
      p_source_id: id,
      p_added: result.added,
      p_status: result.status,
      p_error: result.error,
    });
    if (error) {
      // RPC missing (schema not fully applied) — fall back to a plain update.
      await this.admin
        .from("sources")
        .update({
          status: result.status,
          last_error: result.error,
          last_synced: new Date().toISOString(),
        })
        .eq("id", id);
    }
  }

  async setSourceEnabled(id: string, enabled: boolean): Promise<void> {
    if (!this.admin) throw new Error("Source management requires SUPABASE_SERVICE_ROLE_KEY");
    const { error } = await this.admin.from("sources").update({ enabled }).eq("id", id);
    if (error) throw new Error(`setSourceEnabled: ${error.message}`);
  }

  // ---- X accounts --------------------------------------------------------
  async listXAccounts(): Promise<Source[]> {
    const { data, error } = await this.rls
      .from("sources")
      .select("*")
      .eq("source_type", "X")
      .order("priority", { ascending: false })
      .order("name");
    if (error) throw new Error(`listXAccounts: ${error.message}`);
    return (data ?? []) as Source[];
  }

  async upsertSource(source: Source): Promise<Source> {
    if (!this.admin) throw new Error("Adding a source requires SUPABASE_SERVICE_ROLE_KEY");
    // Health/sync columns are omitted so re-adding a known account keeps its history.
    const writable = {
      id: source.id,
      name: source.name,
      url: source.url,
      rss_url: source.rss_url,
      source_type: source.source_type,
      category: source.category,
      logo: source.logo,
      enabled: source.enabled,
      weight: source.weight,
      priority: source.priority,
      x_user_id: source.x_user_id,
      x_username: source.x_username,
      x_display_name: source.x_display_name,
      x_profile_url: source.x_profile_url,
      x_verified: source.x_verified,
    };

    const { data, error } = await this.admin
      .from("sources")
      .upsert(writable, { onConflict: "id" })
      .select("*")
      .single();
    if (error) throw new Error(`upsertSource: ${error.message}`);
    return data as Source;
  }

  async updateSource(id: string, patch: Partial<Source>): Promise<Source | null> {
    if (!this.admin) throw new Error("Source management requires SUPABASE_SERVICE_ROLE_KEY");
    const { data } = await this.admin
      .from("sources")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle();
    return (data as Source) ?? null;
  }

  async removeSource(id: string): Promise<void> {
    if (!this.admin) throw new Error("Source management requires SUPABASE_SERVICE_ROLE_KEY");
    // articles.source_id cascades on delete, so the corpus stays consistent.
    const { error } = await this.admin.from("sources").delete().eq("id", id);
    if (error) throw new Error(`removeSource: ${error.message}`);
  }

  // ---- tech events (story clusters) --------------------------------------
  async listTechEvents(
    opts: { limit?: number; offset?: number; since?: string | null } = {},
  ): Promise<Paged<TechEvent>> {
    const limit = opts.limit ?? 20;
    const offset = opts.offset ?? 0;
    let query = this.rls.from("tech_events").select("*", { count: "exact" });
    if (opts.since) query = query.gte("last_update_at", opts.since);

    const { data, error, count } = await query
      .order("last_update_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw new Error(`listEvents: ${error.message}`);
    const total = count ?? data?.length ?? 0;
    return { items: (data ?? []) as TechEvent[], total, has_more: offset + limit < total };
  }

  async getTechEvent(id: string): Promise<TechEvent | null> {
    const { data } = await this.rls.from("tech_events").select("*").eq("id", id).maybeSingle();
    return (data as TechEvent) ?? null;
  }

  async upsertTechEvents(events: TechEvent[]): Promise<void> {
    if (!this.admin || !events.length) return;
    // `summary` and `created_at` are excluded so an AI-generated summary and the
    // original detection time both survive a recluster.
    const rows = events.map((event) => ({
      id: event.id,
      title: event.title,
      category: event.category,
      tags: event.tags,
      first_seen_at: event.first_seen_at,
      last_update_at: event.last_update_at,
      member_count: event.member_count,
      source_types: event.source_types,
      verification: event.verification,
      importance_score: event.importance_score,
    }));
    const { error } = await this.admin.from("tech_events").upsert(rows, { onConflict: "id" });
    if (error) throw new Error(`upsertEvents: ${error.message}`);
  }

  async assignArticlesToEvents(
    assignments: Map<string, string>,
    consideredIds: string[],
  ): Promise<void> {
    if (!this.admin) return;

    // 1. Clear articles this pass looked at but did not cluster. Scoped to the
    //    considered set so assignments outside the clustering window survive.
    const dropped = consideredIds.filter((id) => !assignments.has(id));
    for (let i = 0; i < dropped.length; i += 200) {
      const batch = dropped.slice(i, i + 200);
      if (!batch.length) continue;
      await this.admin
        .from("articles")
        .update({ event_id: null })
        .in("id", batch)
        .not("event_id", "is", null);
    }

    // 2. Apply the new assignments, grouped so this is one statement per event
    //    rather than per article.
    const byEvent = new Map<string, string[]>();
    for (const [articleId, eventId] of assignments) {
      const list = byEvent.get(eventId) ?? [];
      list.push(articleId);
      byEvent.set(eventId, list);
    }
    for (const [eventId, articleIds] of byEvent) {
      await this.admin.from("articles").update({ event_id: eventId }).in("id", articleIds);
    }

    // 3. Drop events nothing points at any more. Without this, reclustering
    //    leaves empty events behind that render as stories with no sources.
    const { data: live } = await this.admin
      .from("articles")
      .select("event_id")
      .not("event_id", "is", null);
    const referenced = new Set(
      (live ?? []).map((row) => (row as { event_id: string }).event_id),
    );
    const { data: allEvents } = await this.admin.from("tech_events").select("id");
    const orphans = (allEvents ?? [])
      .map((row) => (row as { id: string }).id)
      .filter((id) => !referenced.has(id));
    if (orphans.length) {
      await this.admin.from("tech_events").delete().in("id", orphans.slice(0, 500));
    }
  }

  async findArticlesByUrlHashes(hashes: string[]): Promise<Article[]> {
    if (!hashes.length) return [];
    const { data } = await this.rls
      .from("articles")
      .select("*")
      .in("url_hash", hashes.slice(0, 200));
    return (data ?? []) as Article[];
  }

  async eventIntelligence(since: string | null = null): Promise<EventIntelligenceRow[]> {
    const { data, error } = await this.rls.rpc("event_intelligence", { p_since: since });
    if (error) throw new Error(`eventIntelligence: ${error.message}`);
    // bigint arrives as a string over PostgREST; the interface promises numbers.
    return (data ?? []).map((row: Record<string, unknown>) => ({
      event_id: String(row.event_id),
      member_count: Number(row.member_count),
      distinct_sources: Number(row.distinct_sources),
      distinct_source_types: Number(row.distinct_source_types),
      source_types: (row.source_types as SourceType[]) ?? [],
      first_published_at: String(row.first_published_at),
      last_published_at: String(row.last_published_at),
      first_ingested_at: String(row.first_ingested_at),
      last_ingested_at: String(row.last_ingested_at),
      new_members_since: Number(row.new_members_since),
      ingestion_generations: Number(row.ingestion_generations),
      top_article_id: (row.top_article_id as string | null) ?? null,
      top_article_score: Number(row.top_article_score ?? 0),
    }));
  }

  async reconcileEventVerification(): Promise<number> {
    if (!this.admin) throw new Error("Reconciliation requires SUPABASE_SERVICE_ROLE_KEY");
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

      const { error } = await this.admin
        .from("tech_events")
        .update({ source_types: sourceTypes, verification })
        .eq("id", row.event_id);
      if (error) throw new Error(`reconcileEventVerification: ${error.message}`);
      changed++;
    }

    return changed;
  }

  // ---- technology signals ------------------------------------------------
  async listSignals(limit = 8): Promise<TechnologySignal[]> {
    const { data, error } = await this.rls
      .from("technology_signals")
      .select("*")
      .order("count", { ascending: false })
      .limit(limit);
    if (error) throw new Error(`listSignals: ${error.message}`);
    return (data ?? []) as TechnologySignal[];
  }

  async replaceSignals(signals: TechnologySignal[]): Promise<void> {
    if (!this.admin) return;
    const computedAt = new Date().toISOString();

    if (signals.length) {
      const { error } = await this.admin.from("technology_signals").upsert(
        signals.map((s) => ({ ...s, computed_at: computedAt })),
        { onConflict: "topic" },
      );
      if (error) throw new Error(`replaceSignals: ${error.message}`);
    }

    // Drop topics that fell out of this snapshot — otherwise a technology that
    // stopped trending would linger forever at its last count. Pruning on the
    // run timestamp rather than a NOT IN list of topic names keeps arbitrary
    // tag text out of a hand-built PostgREST filter.
    const { error } = await this.admin
      .from("technology_signals")
      .delete()
      .lt("computed_at", computedAt);
    if (error) throw new Error(`replaceSignals (prune): ${error.message}`);
  }

  // ---- topics ------------------------------------------------------------
  async listTopics(): Promise<TopicNode[]> {
    const { data, error } = await this.rls.from("topics").select("*").order("label");
    if (error) throw new Error(`listTopics: ${error.message}`);
    return (data ?? []) as TopicNode[];
  }

  async upsertTopics(topics: TopicNode[]): Promise<void> {
    if (!this.admin || !topics.length) return;
    // Parents must exist before children, or the self-referencing FK rejects
    // the row. Roots first, then everything else.
    const roots = topics.filter((t) => t.parent_id === null);
    const children = topics.filter((t) => t.parent_id !== null);
    for (const batch of [roots, children]) {
      if (!batch.length) continue;
      const { error } = await this.admin.from("topics").upsert(batch, { onConflict: "id" });
      if (error) throw new Error(`upsertTopics: ${error.message}`);
    }
  }

  // ---- technology intelligence (derived, not stored) ---------------------
  // These call SQL functions rather than building queries here: PostgREST has
  // no GROUP BY, and the alternative — selecting every article_tags row and
  // aggregating in Node — moves a growing join table over the wire on each
  // page view. Arguments are bound parameters; no topic name is interpolated.
  async topicVelocity(
    opts: { days?: number; bucket?: "day" | "week"; limitTags?: number } = {},
  ): Promise<TopicVelocityPoint[]> {
    const { data, error } = await this.rls.rpc("topic_velocity", {
      p_days: opts.days ?? 21,
      p_bucket: opts.bucket ?? "day",
      p_limit_tags: opts.limitTags ?? 12,
    });
    if (error) throw new Error(`topicVelocity: ${error.message}`);
    // bigint arrives as a string over PostgREST; the interface promises numbers.
    return (data ?? []).map((row: Record<string, unknown>) => ({
      bucket_start: String(row.bucket_start),
      tag: String(row.tag),
      mentions: Number(row.mentions),
      bucket_total: Number(row.bucket_total),
    }));
  }

  async tagCooccurrence(
    opts: { since?: string | null; minCount?: number; limit?: number } = {},
  ): Promise<TagCooccurrence[]> {
    const { data, error } = await this.rls.rpc("tag_cooccurrence", {
      p_since: opts.since ?? null,
      p_min_n: opts.minCount ?? 3,
      p_limit: opts.limit ?? 40,
    });
    if (error) throw new Error(`tagCooccurrence: ${error.message}`);
    return (data ?? []).map((row: Record<string, unknown>) => ({
      tag_a: String(row.tag_a),
      tag_b: String(row.tag_b),
      pair_count: Number(row.pair_count),
      sample_article_ids: (row.sample_article_ids as string[]) ?? [],
    }));
  }

  async tagFirstSeen(): Promise<TagFirstSeen[]> {
    const { data, error } = await this.rls.rpc("tag_first_seen", {});
    if (error) throw new Error(`tagFirstSeen: ${error.message}`);
    return (data ?? []).map((row: Record<string, unknown>) => ({
      tag: String(row.tag),
      first_seen_at: String(row.first_seen_at),
      last_seen_at: String(row.last_seen_at),
      total_mentions: Number(row.total_mentions),
      sample_article_ids: (row.sample_article_ids as string[]) ?? [],
    }));
  }

  async entityProfile(
    tag: string,
    opts: { relatedLimit?: number; articleLimit?: number } = {},
  ): Promise<EntityProfile | null> {
    const { data, error } = await this.rls.rpc("entity_profile", {
      p_tag: sanitizeQuery(tag),
      p_related_limit: opts.relatedLimit ?? 8,
      p_article_limit: opts.articleLimit ?? 8,
    });
    if (error) throw new Error(`entityProfile: ${error.message}`);

    const row = (data ?? [])[0] as Record<string, unknown> | undefined;
    // A tag with no articles is not an entity, and an empty profile page would
    // assert an existence the corpus does not support.
    if (!row || Number(row.article_count) === 0) return null;

    return {
      tag: String(row.tag),
      article_count: Number(row.article_count),
      first_seen_at: (row.first_seen_at as string | null) ?? null,
      last_seen_at: (row.last_seen_at as string | null) ?? null,
      articles_7d: Number(row.articles_7d),
      articles_prior_7d: Number(row.articles_prior_7d),
      categories: (row.categories as CategoryId[]) ?? [],
      related: ((row.related as EntityRelated[]) ?? []).map((r) => ({
        tag: String(r.tag),
        count: Number(r.count),
      })),
      events: ((row.events as EntityEventRef[]) ?? []).map((e) => ({
        ...e,
        member_count: Number(e.member_count),
        importance_score: Number(e.importance_score),
      })),
      top_article_ids: (row.top_article_ids as string[]) ?? [],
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

    let query = this.rls.from("articles").select("*", { count: "exact" });
    if (filter.category) query = query.eq("category", filter.category);
    if (filter.source_id) query = query.eq("source_id", filter.source_id);
    if (filter.tag) query = query.contains("tags", [filter.tag]);
    if (filter.since) query = query.gte("published_at", filter.since);
    if (filter.source_types?.length) query = query.in("source_type", filter.source_types);
    if (filter.event_id) query = query.eq("event_id", filter.event_id);
    if (filter.query) {
      const safe = filter.query.replace(/[%,()]/g, " ").trim();
      if (safe) query = query.or(`title.ilike.%${safe}%,description.ilike.%${safe}%`);
    }

    query =
      filter.rank === "signal"
        ? query.order("importance_score", { ascending: false }).order("published_at", { ascending: false })
        : query.order("published_at", { ascending: false });

    const { data, error, count } = await query.range(offset, offset + limit - 1);
    if (error) throw new Error(`listArticles: ${error.message}`);
    const total = count ?? data?.length ?? 0;
    return {
      items: (data ?? []) as Article[],
      total,
      has_more: offset + limit < total,
    };
  }

  async getArticle(id: string): Promise<Article | null> {
    const { data } = await this.rls.from("articles").select("*").eq("id", id).maybeSingle();
    return (data as Article) ?? null;
  }

  async getArticles(ids: string[]): Promise<Article[]> {
    // De-duplicated before the query so a repeated id cannot inflate the
    // `in` list, and the caller's order is restored afterwards because
    // PostgREST returns rows in whatever order the planner chooses.
    const unique = [...new Set(ids)];
    if (!unique.length) return [];

    const { data, error } = await this.rls.from("articles").select("*").in("id", unique);
    if (error) throw new Error(`getArticles: ${error.message}`);

    const byId = new Map((data ?? []).map((row) => [(row as Article).id, row as Article]));
    return unique.map((id) => byId.get(id)).filter((a): a is Article => a !== undefined);
  }

  async insertArticles(articles: Article[]): Promise<number> {
    if (!this.admin) throw new Error("Ingestion requires SUPABASE_SERVICE_ROLE_KEY");
    if (!articles.length) return 0;

    // url_hash carries a unique constraint, so ignoreDuplicates gives us
    // idempotent ingestion; the returned rows are the ones actually inserted.
    const { data, error } = await this.admin
      .from("articles")
      .upsert(articles, { onConflict: "url_hash", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(`insertArticles: ${error.message}`);

    const inserted = data ?? [];
    if (inserted.length) {
      const insertedIds = new Set(inserted.map((r) => (r as { id: string }).id));
      const tagRows = articles
        .filter((a) => insertedIds.has(a.id))
        .flatMap((a) => a.tags.map((tag) => ({ article_id: a.id, tag })));
      if (tagRows.length) {
        await this.admin.from("article_tags").upsert(tagRows, { ignoreDuplicates: true });
      }
    }
    return inserted.length;
  }

  async searchArticles(query: string, limit = 40): Promise<Article[]> {
    // Control characters cannot survive PostgREST's JSON encoding; stripping
    // them here covers every caller rather than each entry point separately.
    const q = sanitizeQuery(query);
    if (!q) return [];
    const { data, error } = await this.rls.rpc("search_articles", { q, max_rows: limit });
    if (!error && data) return data as Article[];
    // Fall back to ILIKE if the RPC is unavailable.
    const safe = q.replace(/[%,()]/g, " ").trim();
    if (!safe) return [];
    const { data: rows } = await this.rls
      .from("articles")
      .select("*")
      .or(`title.ilike.%${safe}%,description.ilike.%${safe}%`)
      .order("published_at", { ascending: false })
      .limit(limit);
    return (rows ?? []) as Article[];
  }

  async recentArticles(sinceIso: string, limit = 300): Promise<Article[]> {
    const { data, error } = await this.rls
      .from("articles")
      .select("*")
      .gte("published_at", sinceIso)
      .order("published_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(`recentArticles: ${error.message}`);
    return (data ?? []) as Article[];
  }

  async setArticleSummary(id: string, summary: string): Promise<void> {
    await this.writer.from("articles").update({ ai_summary: summary }).eq("id", id);
  }

  async totalArticles(): Promise<number> {
    const { count } = await this.rls
      .from("articles")
      .select("id", { head: true, count: "exact" });
    return count ?? 0;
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

    // Full-text first: it stems, it is indexed, and it reaches authors,
    // topics and the arXiv id, none of which the ILIKE path can see. The
    // ILIKE fallback below is kept for a database where migration 008 has not
    // been applied — losing paper search entirely would be a worse failure
    // than losing its quality.
    const paperQuery = opts.query ? sanitizeQuery(opts.query) : "";
    if (paperQuery) {
      const { data, error } = await this.rls.rpc("search_papers", {
        q: paperQuery,
        max_rows: 200,
      });
      if (!error && data) {
        const rows = (data as ResearchPaper[]).filter(
          (paper) => !opts.topic || paper.topics.includes(opts.topic),
        );
        return {
          items: rows.slice(offset, offset + limit),
          total: rows.length,
          has_more: offset + limit < rows.length,
        };
      }
    }

    let query = this.rls.from("research_papers").select("*", { count: "exact" });
    if (opts.topic) query = query.contains("topics", [opts.topic]);
    if (paperQuery) {
      const safe = paperQuery.replace(/[%,()]/g, " ").trim();
      if (safe) query = query.or(`title.ilike.%${safe}%,abstract.ilike.%${safe}%`);
    }
    const { data, error, count } = await query
      .order("published_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw new Error(`listPapers: ${error.message}`);
    const total = count ?? data?.length ?? 0;
    return { items: (data ?? []) as ResearchPaper[], total, has_more: offset + limit < total };
  }

  async getPaper(id: string): Promise<ResearchPaper | null> {
    const { data } = await this.rls.from("research_papers").select("*").eq("id", id).maybeSingle();
    return (data as ResearchPaper) ?? null;
  }

  async insertPapers(papers: ResearchPaper[]): Promise<number> {
    if (!this.admin || !papers.length) return 0;
    const { data, error } = await this.admin
      .from("research_papers")
      .upsert(papers, { onConflict: "arxiv_id", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(`insertPapers: ${error.message}`);
    return (data ?? []).length;
  }

  async setPaperSummary(id: string, summary: string): Promise<void> {
    await this.writer.from("research_papers").update({ ai_summary: summary }).eq("id", id);
  }

  // ---- user state --------------------------------------------------------
  async getPreferences(userId: string): Promise<UserPreferences> {
    const { data } = await this.rls
      .from("user_preferences")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    if (data) return data as UserPreferences;
    return {
      user_id: userId,
      interests: { ...DEFAULT_INTERESTS },
      notification_categories: ["ROBOTICS", "EMBEDDED", "PHYSICAL_AI"],
      daily_brief_enabled: true,
      weekly_report_enabled: true,
      display_name: null,
      updated_at: new Date().toISOString(),
    };
  }

  async savePreferences(userId: string, patch: Partial<UserPreferences>): Promise<UserPreferences> {
    const current = await this.getPreferences(userId);
    const next = { ...current, ...patch, user_id: userId, updated_at: new Date().toISOString() };
    const { error } = await this.rls.from("user_preferences").upsert(next, { onConflict: "user_id" });
    if (error) throw new Error(`savePreferences: ${error.message}`);
    return next;
  }

  async listSaved(userId: string, folder?: string | null): Promise<SavedEntry[]> {
    let query = this.rls
      .from("saved_articles")
      .select("*, articles(*)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (folder) query = query.eq("folder", folder);
    const { data, error } = await query;
    if (error) throw new Error(`listSaved: ${error.message}`);
    return (data ?? []).map((row) => {
      // The embedded `articles` relation is lifted out; the rest of the row is
      // exactly a saved_articles record.
      const { articles, ...saved } = row as Record<string, unknown> & { articles: Article | null };
      return { saved: saved as unknown as SavedEntry["saved"], article: articles ?? null };
    });
  }

  async savedIds(userId: string): Promise<Set<string>> {
    const { data } = await this.rls
      .from("saved_articles")
      .select("article_id")
      .eq("user_id", userId);
    return new Set((data ?? []).map((r) => (r as { article_id: string }).article_id));
  }

  async saveArticle(userId: string, articleId: string, folder: string): Promise<void> {
    const { error } = await this.rls
      .from("saved_articles")
      .upsert(
        { user_id: userId, article_id: articleId, folder },
        { onConflict: "user_id,article_id" },
      );
    if (error) throw new Error(`saveArticle: ${error.message}`);
  }

  async unsaveArticle(userId: string, articleId: string): Promise<void> {
    await this.rls
      .from("saved_articles")
      .delete()
      .eq("user_id", userId)
      .eq("article_id", articleId);
  }

  async listFolders(userId: string): Promise<string[]> {
    const { data } = await this.rls.from("saved_articles").select("folder").eq("user_id", userId);
    return [...new Set((data ?? []).map((r) => (r as { folder: string }).folder))].sort();
  }

  async recordEvent(
    userId: string,
    articleId: string | null,
    category: CategoryId,
    event: ReadingEvent["event"],
    subject: string | null = null,
  ): Promise<void> {
    await this.rls
      .from("reading_history")
      .insert({ user_id: userId, article_id: articleId, category, event, subject });
  }

  async listEvents(userId: string, limit = 200): Promise<ReadingEvent[]> {
    const { data } = await this.rls
      .from("reading_history")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit);
    return (data ?? []) as ReadingEvent[];
  }

  async readIds(userId: string): Promise<Set<string>> {
    const { data } = await this.rls
      .from("reading_history")
      .select("article_id")
      .eq("user_id", userId)
      .eq("event", "read")
      .not("article_id", "is", null)
      .limit(1000);
    return new Set(
      (data ?? [])
        .map((r) => (r as { article_id: string | null }).article_id)
        .filter((id): id is string => id !== null),
    );
  }

  // ---- learned affinity --------------------------------------------------
  async listAffinity(userId: string, limit = 100): Promise<TopicAffinity[]> {
    const { data, error } = await this.rls
      .from("user_topic_affinity")
      .select("topic, kind, score, weight, interactions, last_interaction_at, stance")
      .eq("user_id", userId)
      .order("score", { ascending: false })
      .limit(limit);
    if (error) throw new Error(`listAffinity: ${error.message}`);
    return (data ?? []) as TopicAffinity[];
  }

  async replaceAffinity(userId: string, rows: TopicAffinity[]): Promise<void> {
    const updatedAt = new Date().toISOString();

    // Declared stance is carried across explicitly rather than left to the
    // upsert's column semantics. Omitting `stance` from the payload would also
    // preserve it — PostgREST only updates the columns it sends — but that is
    // an invariant of a dependency, not of this code, and the cost of being
    // wrong is a user's follows silently disappearing. One extra read (the
    // profile is tens of rows) buys behaviour that is the same in both stores
    // and directly testable.
    const stances = await this.listStances(userId);
    const stanceByKey = new Map(stances.map((s) => [stanceKey(s.kind, s.topic), s.stance]));

    if (rows.length) {
      const { error } = await this.rls.from("user_topic_affinity").upsert(
        rows.map((row) => ({
          ...row,
          user_id: userId,
          updated_at: updatedAt,
          stance: stanceByKey.get(stanceKey(row.kind, row.topic)) ?? null,
        })),
        { onConflict: "user_id,kind,topic" },
      );
      if (error) throw new Error(`replaceAffinity: ${error.message}`);
    }

    // Drop topics that decayed out of the profile. Keyed on the run timestamp
    // rather than a NOT IN list, because topic names are arbitrary text and do
    // not belong in a hand-built PostgREST filter.
    //
    // A row carrying a stance is never pruned: the user declared it, so it is
    // not the decay model's to retract. Such a row simply sits at score 0 until
    // they engage with the topic or clear the declaration.
    const { error: pruneErr } = await this.rls
      .from("user_topic_affinity")
      .delete()
      .eq("user_id", userId)
      .is("stance", null)
      .lt("updated_at", updatedAt);
    if (pruneErr) throw new Error(`replaceAffinity (prune): ${pruneErr.message}`);
  }

  // ---- declared stance ---------------------------------------------------
  async listStances(userId: string): Promise<TopicStanceRow[]> {
    const { data, error } = await this.rls
      .from("user_topic_affinity")
      .select("topic, kind, stance")
      .eq("user_id", userId)
      .not("stance", "is", null);
    if (error) throw new Error(`listStances: ${error.message}`);
    return (data ?? []) as TopicStanceRow[];
  }

  async setStance(
    userId: string,
    kind: TopicKind,
    topic: string,
    stance: TopicStance | null,
  ): Promise<void> {
    // Upsert, not update: following a topic you have never opened must create
    // the row. The learned columns keep their defaults (score 0) — a
    // declaration is not an interaction and is not scored as one.
    const { error } = await this.rls.from("user_topic_affinity").upsert(
      { user_id: userId, kind, topic, stance, updated_at: new Date().toISOString() },
      { onConflict: "user_id,kind,topic" },
    );
    if (error) throw new Error(`setStance: ${error.message}`);
  }

  // ---- projects ----------------------------------------------------------
  async listProjects(userId: string): Promise<Project[]> {
    const { data, error } = await this.rls
      .from("projects")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(`listProjects: ${error.message}`);
    return (data ?? []) as Project[];
  }

  async getProject(userId: string, id: string): Promise<Project | null> {
    const { data } = await this.rls
      .from("projects")
      .select("*")
      .eq("user_id", userId)
      .eq("id", id)
      .maybeSingle();
    return (data as Project) ?? null;
  }

  async createProject(
    userId: string,
    blueprint: ProjectBlueprint,
    source?: { id: string; title: string } | null,
  ): Promise<Project> {
    const { data, error } = await this.rls
      .from("projects")
      .insert({
        user_id: userId,
        title: blueprint.title,
        summary: blueprint.summary,
        difficulty: blueprint.difficulty,
        components: blueprint.components,
        skills: blueprint.skills,
        steps: blueprint.steps,
        estimated_cost: blueprint.estimated_cost,
        source_article_id: source?.id ?? null,
        source_article_title: source?.title ?? null,
      })
      .select("*")
      .single();
    if (error) throw new Error(`createProject: ${error.message}`);
    return data as Project;
  }

  async updateProject(userId: string, id: string, patch: Partial<Project>): Promise<Project | null> {
    const { data } = await this.rls
      .from("projects")
      .update(patch)
      .eq("user_id", userId)
      .eq("id", id)
      .select("*")
      .maybeSingle();
    return (data as Project) ?? null;
  }

  async deleteProject(userId: string, id: string): Promise<void> {
    await this.rls.from("projects").delete().eq("user_id", userId).eq("id", id);
  }

  // ---- AI conversations --------------------------------------------------
  async getOrCreateConversation(
    userId: string,
    articleId: string | null,
    title: string,
  ): Promise<AiConversation> {
    let query = this.rls.from("ai_conversations").select("*").eq("user_id", userId).limit(1);
    query = articleId ? query.eq("article_id", articleId) : query.is("article_id", null);
    const { data: existing } = await query.maybeSingle();
    if (existing) return existing as AiConversation;

    const { data, error } = await this.rls
      .from("ai_conversations")
      .insert({ user_id: userId, article_id: articleId, title })
      .select("*")
      .single();
    if (error) throw new Error(`getOrCreateConversation: ${error.message}`);
    return data as AiConversation;
  }

  async listMessages(conversationId: string, limit = 50): Promise<AiMessage[]> {
    const { data } = await this.rls
      .from("ai_messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(limit);
    return (data ?? []) as AiMessage[];
  }

  async addMessage(msg: Omit<AiMessage, "id" | "created_at">): Promise<AiMessage> {
    const { data, error } = await this.rls.from("ai_messages").insert(msg).select("*").single();
    if (error) throw new Error(`addMessage: ${error.message}`);
    return data as AiMessage;
  }

  async listConversations(userId: string, limit = 20): Promise<AiConversation[]> {
    const { data } = await this.rls
      .from("ai_conversations")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit);
    return (data ?? []) as AiConversation[];
  }

  // ---- AI cache ----------------------------------------------------------
  async getCache<T>(key: string): Promise<T | null> {
    const { data } = await this.rls
      .from("ai_cache")
      .select("payload, expires_at")
      .eq("key", key)
      .maybeSingle();
    if (!data) return null;
    const row = data as { payload: T; expires_at: string | null };
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return null;
    return row.payload;
  }

  async setCache<T>(key: string, kind: string, payload: T, ttlSeconds?: number): Promise<void> {
    if (!this.admin) return; // ai_cache is service-role write-only
    await this.admin.from("ai_cache").upsert(
      {
        key,
        kind,
        payload: payload as unknown as Record<string, unknown>,
        expires_at: ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000).toISOString() : null,
      },
      { onConflict: "key" },
    );
  }
}
