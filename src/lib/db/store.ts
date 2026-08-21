import type {
  Article,
  ArticleFilter,
  AiConversation,
  AiMessage,
  CategoryId,
  EntityProfile,
  EventIntelligenceRow,
  Paged,
  Project,
  ProjectBlueprint,
  ReadingEvent,
  ResearchPaper,
  SavedArticle,
  Source,
  SourceStatus,
  TechEvent,
  TagCooccurrence,
  TagFirstSeen,
  TechnologySignal,
  TopicAffinity,
  TopicKind,
  TopicNode,
  TopicStance,
  TopicStanceRow,
  TopicVelocityPoint,
  UserPreferences,
} from "@/lib/types";

export interface SavedEntry {
  saved: SavedArticle;
  article: Article | null;
}

export interface SourceSyncResult {
  status: SourceStatus;
  added: number;
  error: string | null;
}

/**
 * Persistence contract shared by the Supabase repository and the in-process
 * fallback. Route handlers and server components talk to this interface only,
 * so swapping the backing store never touches feature code.
 */
export interface DataStore {
  readonly kind: "supabase" | "memory";

  /** True if the backing store answered a trivial query. Drives DATABASE status. */
  healthy(): Promise<boolean>;

  // ---- sources -----------------------------------------------------------
  listSources(opts?: { enabledOnly?: boolean }): Promise<Source[]>;
  getSource(id: string): Promise<Source | null>;
  /** Inserts any seed sources missing from the store; never overwrites edits. */
  ensureSeedSources(): Promise<void>;
  /**
   * Repairs `source_type` on seeded sources and on the articles that
   * denormalize it.
   *
   * `seedSourceType()` is the single source of truth; this exists because the
   * column was previously omitted from the seed write, leaving every source —
   * arXiv feeds and first-party blogs included — at the database default of
   * 'RSS'. That silently disabled the event verification ladder, which reads
   * source types to decide whether a story is CONFIRMED.
   *
   * Idempotent: it compares against the registry and writes only differences,
   * so a second call reports zero. Sources that are not in the registry (an
   * operator-added X account, say) are left untouched.
   */
  reconcileSourceTypes(): Promise<{ sources: number; articles: number }>;
  recordSourceSync(id: string, result: SourceSyncResult): Promise<void>;
  setSourceEnabled(id: string, enabled: boolean): Promise<void>;

  // ---- X accounts --------------------------------------------------------
  // Monitored X accounts are `sources` rows with source_type = "X", so they
  // reuse the health monitor, enable/disable, sync bookkeeping and the
  // article → source foreign key rather than needing a parallel registry.
  listXAccounts(): Promise<Source[]>;
  /** Creates or replaces a source row. Used when adding a verified X account. */
  upsertSource(source: Source): Promise<Source>;
  updateSource(id: string, patch: Partial<Source>): Promise<Source | null>;
  removeSource(id: string): Promise<void>;

  // ---- tech events (story clusters) --------------------------------------
  // Named distinctly from the reading-history `listEvents` above, which tracks
  // user interactions and is a different concept entirely.
  listTechEvents(opts?: {
    limit?: number;
    offset?: number;
    since?: string | null;
  }): Promise<Paged<TechEvent>>;
  getTechEvent(id: string): Promise<TechEvent | null>;
  upsertTechEvents(events: TechEvent[]): Promise<void>;
  /**
   * Applies a clustering pass.
   *
   * `assignments` maps article id → event id. `consideredIds` is every article
   * the pass looked at: any of those NOT in `assignments` has its `event_id`
   * cleared, because re-clustering a shifted window can legitimately drop an
   * article from a cluster and a stale pointer would leave it showing up under
   * an event that no longer counts it as a member.
   *
   * Events left with no members afterwards are removed.
   */
  assignArticlesToEvents(
    assignments: Map<string, string>,
    consideredIds: string[],
  ): Promise<void>;
  /** Resolves outbound X links to items already in the corpus. */
  findArticlesByUrlHashes(hashes: string[]): Promise<Article[]>;
  /**
   * Member-derived aggregates for every event, in one round trip.
   *
   * Exists to keep the events index off an N+1: without it, counting distinct
   * feeds or detecting new arrivals means a query per event. Nothing here is
   * stored — it is all derived from the articles pointing at each event.
   */
  eventIntelligence(since?: string | null): Promise<EventIntelligenceRow[]>;
  /**
   * Re-derives each event's `source_types` and `verification` from its current
   * members.
   *
   * Both are computed at clustering time, so a correction to the underlying
   * article source types does not reach them until the next clustering pass.
   * That left every event stuck on the verdict produced by the wrong input.
   *
   * `verificationFor()` stays the only authority on what a set of source types
   * means; this passes the members through it rather than restating the rule.
   * Idempotent — a second call reports zero.
   */
  reconcileEventVerification(): Promise<number>;

  // ---- technology signals (materialized trending snapshot) ----------------
  // Computed once per ingestion run rather than on every dashboard request,
  // which is what keeps the dashboard off a 400-row scan per page view.
  listSignals(limit?: number): Promise<TechnologySignal[]>;
  replaceSignals(signals: TechnologySignal[]): Promise<void>;

  // ---- topics (projection of the curated knowledge graph) ----------------
  listTopics(): Promise<TopicNode[]>;
  upsertTopics(topics: TopicNode[]): Promise<void>;

  // ---- technology intelligence (derived, not stored) ---------------------
  // All three are aggregations over `articles` + `article_tags`. Nothing is
  // materialized: the corpus already carries the history, so a snapshot table
  // would be a second copy of the truth that could drift from it.
  //
  // On Supabase these run as SQL functions, because PostgREST cannot GROUP BY
  // and shipping a growing join table to the client per page view is not a
  // query plan. MemoryStore reproduces the same semantics in process.

  /** Per-bucket mention counts for the highest-volume tags in the period. */
  topicVelocity(opts?: {
    days?: number;
    bucket?: "day" | "week";
    limitTags?: number;
  }): Promise<TopicVelocityPoint[]>;

  /** Tag pairs that share articles — the relationship graph's edges. */
  tagCooccurrence(opts?: {
    since?: string | null;
    minCount?: number;
    limit?: number;
  }): Promise<TagCooccurrence[]>;

  /** First and last appearance of every tag, newest arrival first. */
  tagFirstSeen(): Promise<TagFirstSeen[]>;

  /**
   * Everything known about one tag, in one read.
   *
   * Returns null for a tag with no articles. Nothing here is stored: it is an
   * aggregation over article_tags, articles and tech_events, which is why
   * there is no entity table.
   */
  entityProfile(tag: string, opts?: {
    relatedLimit?: number;
    articleLimit?: number;
  }): Promise<EntityProfile | null>;

  /**
   * Events matching a free-text query.
   *
   * Both stores apply the same in-memory predicate (`matchesEventQuery`) over
   * the event list rather than pushing the query into a database filter: the
   * table is small, the rule stays identical across implementations, and no
   * arbitrary text reaches a hand-built PostgREST filter.
   */
  searchEvents(query: string, limit?: number): Promise<TechEvent[]>;

  // ---- articles ----------------------------------------------------------
  listArticles(filter: ArticleFilter): Promise<Paged<Article>>;
  getArticle(id: string): Promise<Article | null>;
  /**
   * Fetches many articles by id in one round trip.
   *
   * Returns them in the order requested, so a caller that already ranked the
   * ids keeps its ranking. Duplicate ids collapse to one result and ids with no
   * article are simply absent — a missing article is a normal consequence of a
   * source being removed, not an error.
   */
  getArticles(ids: string[]): Promise<Article[]>;
  /** Returns the number of genuinely new rows (existing url_hash values are skipped). */
  insertArticles(articles: Article[]): Promise<number>;
  searchArticles(query: string, limit?: number): Promise<Article[]>;
  /** Compact corpus slice used by signals, briefings and the AI retriever. */
  recentArticles(sinceIso: string, limit?: number): Promise<Article[]>;
  setArticleSummary(id: string, summary: string): Promise<void>;
  totalArticles(): Promise<number>;

  // ---- research ----------------------------------------------------------
  listPapers(opts: {
    topic?: string | null;
    query?: string | null;
    limit?: number;
    offset?: number;
  }): Promise<Paged<ResearchPaper>>;
  getPaper(id: string): Promise<ResearchPaper | null>;
  insertPapers(papers: ResearchPaper[]): Promise<number>;
  setPaperSummary(id: string, summary: string): Promise<void>;

  // ---- user state --------------------------------------------------------
  getPreferences(userId: string): Promise<UserPreferences>;
  savePreferences(userId: string, patch: Partial<UserPreferences>): Promise<UserPreferences>;

  listSaved(userId: string, folder?: string | null): Promise<SavedEntry[]>;
  savedIds(userId: string): Promise<Set<string>>;
  saveArticle(userId: string, articleId: string, folder: string): Promise<void>;
  unsaveArticle(userId: string, articleId: string): Promise<void>;
  listFolders(userId: string): Promise<string[]>;

  /**
   * Records one interaction. `articleId` is null for topic/search/paper events.
   * `subject` identifies the non-article thing interacted with — never raw
   * search text; see the note on ReadingEvent.
   */
  recordEvent(
    userId: string,
    articleId: string | null,
    category: CategoryId,
    event: ReadingEvent["event"],
    subject?: string | null,
  ): Promise<void>;
  listEvents(userId: string, limit?: number): Promise<ReadingEvent[]>;
  readIds(userId: string): Promise<Set<string>>;

  // ---- learned affinity --------------------------------------------------
  // Materialized so the profile renders without rescanning history. Recomputed
  // on write (see recordEvent), because a user's own history is small.
  listAffinity(userId: string, limit?: number): Promise<TopicAffinity[]>;
  /**
   * Replaces the learned half of the profile.
   *
   * Declared stance is NOT part of the replacement. Implementations must carry
   * existing stances across and must not prune a row that carries one, or
   * following a topic you have not read yet would be erased by the very next
   * interaction you record.
   */
  replaceAffinity(userId: string, rows: TopicAffinity[]): Promise<void>;

  // ---- declared stance ---------------------------------------------------
  /**
   * Every topic this user has declared something about. Returned unbounded and
   * separately from `listAffinity`, whose limit and score ordering would drop a
   * stance on a topic with no learned activity — precisely the case the feature
   * exists to serve.
   */
  listStances(userId: string): Promise<TopicStanceRow[]>;
  /** Sets or (with `null`) clears a declaration, creating the row if needed. */
  setStance(
    userId: string,
    kind: TopicKind,
    topic: string,
    stance: TopicStance | null,
  ): Promise<void>;

  // ---- projects ----------------------------------------------------------
  listProjects(userId: string): Promise<Project[]>;
  getProject(userId: string, id: string): Promise<Project | null>;
  createProject(
    userId: string,
    blueprint: ProjectBlueprint,
    source?: { id: string; title: string } | null,
  ): Promise<Project>;
  updateProject(userId: string, id: string, patch: Partial<Project>): Promise<Project | null>;
  deleteProject(userId: string, id: string): Promise<void>;

  // ---- AI conversations --------------------------------------------------
  getOrCreateConversation(
    userId: string,
    articleId: string | null,
    title: string,
  ): Promise<AiConversation>;
  listMessages(conversationId: string, limit?: number): Promise<AiMessage[]>;
  addMessage(msg: Omit<AiMessage, "id" | "created_at">): Promise<AiMessage>;
  listConversations(userId: string, limit?: number): Promise<AiConversation[]>;

  // ---- AI cache ----------------------------------------------------------
  getCache<T>(key: string): Promise<T | null>;
  setCache<T>(key: string, kind: string, payload: T, ttlSeconds?: number): Promise<void>;
}

export const DEMO_USER_ID = "local-operator";

/**
 * Composite lookup key for a topic row.
 *
 * `kind` is a closed set of two values that never contain a colon, so the text
 * before the first colon is always the kind and no topic name can be crafted to
 * collide with a different kind's entry.
 */
export function stanceKey(kind: TopicKind, topic: string): string {
  return `${kind}:${topic}`;
}
