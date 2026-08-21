/**
 * TECH//NEXUS — core domain model.
 *
 * Field names are snake_case to mirror the Postgres schema 1:1, which keeps the
 * Supabase repository free of a mapping layer. See `supabase/schema.sql`.
 */

export type CategoryId =
  | "ROBOTICS"
  | "EMBEDDED"
  | "ELECTRONICS"
  | "AI"
  | "PHYSICAL_AI"
  | "SEMICONDUCTORS"
  | "MICROCONTROLLERS"
  | "FPGA"
  | "CONTROL_SYSTEMS"
  | "AUTOMATION"
  | "COMPUTER_VISION"
  | "SENSORS"
  | "IOT"
  | "INDUSTRIAL"
  | "ENGINEERING"
  | "RESEARCH"
  | "OPEN_SOURCE";

export type SourceStatus =
  | "ONLINE"
  | "DEGRADED"
  | "OFFLINE"
  | "IDLE"
  | "RATE_LIMITED"
  | "NOT_CONFIGURED";

/**
 * How a source is fetched, and how its items are labelled in the feed.
 *
 *  RSS     third-party news feed        → [RSS]
 *  WEBSITE first-party company/lab blog → [COMPANY]
 *  ARXIV   preprint feed                → [ARXIV]
 *  X       monitored X account          → [X]
 *  API     reserved for future JSON APIs→ [API]
 */
export type SourceType = "RSS" | "WEBSITE" | "X" | "ARXIV" | "API";

export interface Source {
  id: string;
  name: string;
  /** Human-facing homepage, or the X profile URL for X accounts. */
  url: string;
  /** Feed endpoint. Null for source types that are not fetched over RSS. */
  rss_url: string | null;
  source_type: SourceType;
  category: CategoryId;
  /** Short mark rendered in the UI in place of a bitmap logo. */
  logo: string;
  enabled: boolean;
  last_synced: string | null;
  status: SourceStatus;
  last_error: string | null;
  article_count: number;
  /** 0–1 multiplier applied to the importance score of this source's articles. */
  weight: number;
  /** Operator-flagged accounts/feeds get a ranking boost. */
  priority: boolean;

  // --- X-specific columns, null for every other source type -----------------
  // `x_last_sync` and `x_enabled` from the spec map onto the existing
  // `last_synced` / `enabled` columns rather than duplicating them.
  x_user_id: string | null;
  x_username: string | null;
  x_display_name: string | null;
  x_profile_url: string | null;
  x_verified: boolean | null;
}

/** Engagement counts as reported by the X API. */
export interface XPostMetrics {
  likes: number;
  reposts: number;
  replies: number;
  quotes: number;
  bookmarks: number;
  impressions: number;
}

export interface XMediaItem {
  url: string;
  type: string;
  alt: string | null;
}

/**
 * X payload carried on an Article whose `source_type` is "X".
 * Stored in `articles.metadata` (jsonb) so X posts need no parallel table.
 */
export interface XPostMeta {
  post_id: string;
  author_username: string;
  author_name: string;
  author_verified: boolean;
  conversation_id: string;
  is_reply: boolean;
  is_repost: boolean;
  is_quote: boolean;
  metrics: XPostMetrics;
  media: XMediaItem[];
  /** Expanded outbound links, used to relate a post to articles and papers. */
  outbound_urls: string[];
  lang: string | null;
}

export interface ArticleMetadata {
  x?: XPostMeta;
  [key: string]: unknown;
}

export interface Article {
  id: string;
  title: string;
  url: string;
  source_id: string;
  source_name: string;
  author: string | null;
  published_at: string;
  description: string | null;
  content: string | null;
  image_url: string | null;
  category: CategoryId;
  tags: string[];
  importance_score: number;
  ai_summary: string | null;
  /** Hash of the canonical URL — the dedupe key. */
  url_hash: string;
  /** True for records created by the seed script rather than a live feed. */
  is_demo: boolean;
  /** Mirrors the parent source's type; denormalized so the feed can filter cheaply. */
  source_type: SourceType;
  /** Type-specific payload — currently the X post envelope. */
  metadata: ArticleMetadata;
  /** TECH//EVENT this item was clustered into, if any. */
  event_id: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * How much independent corroboration an event has.
 *
 * X is treated as an early-warning channel, never as verification: a cluster
 * made only of posts stays EARLY_SIGNAL no matter how many accounts posted it.
 */
export type EventVerification = "EARLY_SIGNAL" | "CORROBORATED" | "CONFIRMED";

/** A cross-source story cluster: the same development seen from several angles. */
export interface TechEvent {
  id: string;
  title: string;
  summary: string | null;
  category: CategoryId;
  tags: string[];
  first_seen_at: string;
  last_update_at: string;
  member_count: number;
  source_types: SourceType[];
  verification: EventVerification;
  importance_score: number;
  created_at: string;
  updated_at: string;
}

export interface ResearchPaper {
  id: string;
  arxiv_id: string;
  title: string;
  authors: string[];
  published_at: string;
  abstract: string;
  topics: string[];
  url: string;
  pdf_url: string | null;
  ai_summary: string | null;
  primary_category: string;
  is_demo: boolean;
  created_at: string;
}

export type SavedFolder = string;

export interface SavedArticle {
  id: string;
  user_id: string;
  article_id: string;
  folder: SavedFolder;
  note: string | null;
  created_at: string;
}

/**
 * Every interaction the personalization engine learns from.
 *
 * Article-scoped: read (opened), ask (queried the AI), save (archived),
 * learn (ran learning mode), project (generated a project).
 * Not article-scoped: topic (opened a category or map node), paper (opened a
 * research paper), search (ran a query).
 */
export type InteractionKind =
  | "read"
  | "ask"
  | "save"
  | "learn"
  | "project"
  | "topic"
  | "search"
  | "paper";

export interface ReadingEvent {
  id: string;
  user_id: string;
  /** Null for interactions with no article, and for articles since purged. */
  article_id: string | null;
  category: CategoryId;
  event: InteractionKind;
  /**
   * Identifier for non-article interactions: a topic id or a paper id.
   * Never raw search text — a query's matched categories are recorded instead,
   * which is all the affinity model needs.
   */
  subject: string | null;
  created_at: string;
}

/**
 * Learned interest in one technology, derived from ReadingEvents with time
 * decay. Models content interest only — never anything about the person.
 */
export type TopicKind = "category" | "tag";

/**
 * What the user declared about a topic, as opposed to what their behaviour
 * implies. `null` means they have said nothing and the learned score stands
 * on its own.
 */
export type TopicStance = "followed" | "muted";

export interface TopicAffinity {
  topic: string;
  /** "ROBOTICS" is a category; "STM32" is a technology tag. */
  kind: TopicKind;
  /** 0-100, normalized within its kind — the number the UI bars show. */
  score: number;
  /** Decayed sum before normalization. */
  weight: number;
  interactions: number;
  last_interaction_at: string | null;
  /**
   * Declared stance. Deliberately separate from `score`: following a topic is
   * a statement of intent, not an interaction, and inflating the learned score
   * to represent it would corrupt the one number that means "what you actually
   * engage with". The ranker combines them; the model keeps them apart.
   */
  stance?: TopicStance | null;
}

/** A declaration on its own, without the learned numbers around it. */
export interface TopicStanceRow {
  topic: string;
  kind: TopicKind;
  stance: TopicStance;
}

export type ProjectDifficulty = "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
export type ProjectStatus = "IDEA" | "PLANNED" | "BUILDING" | "DONE" | "PARKED";

export interface Project {
  id: string;
  user_id: string;
  title: string;
  summary: string;
  difficulty: ProjectDifficulty;
  status: ProjectStatus;
  components: string[];
  skills: string[];
  steps: string[];
  estimated_cost: string | null;
  source_article_id: string | null;
  source_article_title: string | null;
  created_at: string;
  updated_at: string;
}

export interface AiConversation {
  id: string;
  user_id: string;
  /** null for the global TECH//AI research assistant */
  article_id: string | null;
  title: string;
  created_at: string;
}

export interface AiMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  /** Article ids the assistant cited for this message. */
  citations: string[];
  tokens: number;
  created_at: string;
}

export interface TechnologySignal {
  topic: string;
  /** Article mentions in the trailing window. */
  count: number;
  /**
   * Percentage change vs. the preceding window, clamped for display.
   * Meaningless when `prior_count` is 0 — read the two together.
   */
  momentum: number;
  /**
   * Mentions in the preceding window. 0 means the topic is new to the corpus
   * and its momentum is unmeasurable rather than infinite, which is what the
   * UI renders as NEW instead of a percentage.
   */
  prior_count: number;
  category: CategoryId;
  sample_article_ids: string[];
  /** When this snapshot was computed. Null for on-the-fly results. */
  computed_at?: string | null;
  /**
   * Total articles published in the trailing window, across every topic.
   *
   * Present so share of voice is derivable: `count` on its own cannot say
   * whether a topic grew or whether the whole corpus did. Optional because
   * snapshots written before this column existed have no value for it, and a
   * missing denominator must read as "unmeasurable" rather than as zero.
   */
  window_total?: number | null;
  /** The same total for the preceding window. */
  prior_window_total?: number | null;
}

/**
 * One bucket of a topic's mention history.
 *
 * `bucket_total` is every article published in that bucket, not just those
 * carrying the tag, so share of voice is computable per point without a second
 * query. Derived from `articles.published_at` + `article_tags` — there is no
 * snapshot table, because the corpus already carries its own history.
 */
export interface TopicVelocityPoint {
  bucket_start: string;
  tag: string;
  mentions: number;
  bucket_total: number;
}

/**
 * Member-derived aggregates for one event.
 *
 * Everything here is computed from the articles pointing at the event; nothing
 * is stored on `tech_events`. `ingestion_generations` is the honesty control:
 * 1 means every member arrived in a single ingestion run, so no change can be
 * evidenced from this data whatever cutoff the caller supplies.
 */
export interface EventIntelligenceRow {
  event_id: string;
  member_count: number;
  distinct_sources: number;
  distinct_source_types: number;
  source_types: SourceType[];
  first_published_at: string;
  last_published_at: string;
  first_ingested_at: string;
  last_ingested_at: string;
  new_members_since: number;
  ingestion_generations: number;
  top_article_id: string | null;
  top_article_score: number;
}

/** A tag co-occurring with the entity, with the articles supporting it. */
export interface EntityRelated {
  tag: string;
  count: number;
}

/** Compact event reference carried on an entity profile. */
export interface EntityEventRef {
  id: string;
  title: string;
  verification: EventVerification;
  member_count: number;
  importance_score: number;
  last_update_at: string;
}

/**
 * Everything already known about one tag, gathered in a single read.
 *
 * Derived from `article_tags` + `articles` + `tech_events`; there is no entity
 * table. `related` is returned unclassified — `tagKind()` is the authority on
 * whether a tag names an organisation, and the database never duplicates it.
 */
export interface EntityProfile {
  tag: string;
  article_count: number;
  first_seen_at: string | null;
  last_seen_at: string | null;
  articles_7d: number;
  articles_prior_7d: number;
  categories: CategoryId[];
  related: EntityRelated[];
  events: EntityEventRef[];
  top_article_ids: string[];
}

/** An edge in the technology relationship graph: two tags sharing articles. */
export interface TagCooccurrence {
  tag_a: string;
  tag_b: string;
  pair_count: number;
  /** The articles that produced this edge, strongest first. */
  sample_article_ids: string[];
}

/**
 * When a tag entered and last appeared in the corpus.
 *
 * "First seen" means first seen *here*, which is a weaker claim than first
 * appearance in the world and is the only one this data supports.
 */
export interface TagFirstSeen {
  tag: string;
  first_seen_at: string;
  last_seen_at: string;
  total_mentions: number;
  sample_article_ids: string[];
}

/**
 * Database projection of a node in the curated knowledge graph
 * (`src/lib/knowledge/graph.ts`), which remains the source of truth. Stored so
 * topics are queryable and joinable alongside the rest of the corpus.
 */
export interface TopicNode {
  id: string;
  label: string;
  category: CategoryId;
  parent_id: string | null;
  description: string | null;
  keywords: string[];
}

export interface UserPreferences {
  user_id: string;
  /** CategoryId -> 0..10 interest weight. */
  interests: Partial<Record<CategoryId, number>>;
  notification_categories: string[];
  daily_brief_enabled: boolean;
  weekly_report_enabled: boolean;
  display_name: string | null;
  updated_at: string;
}

export interface LearningGuide {
  what_it_is: string;
  how_it_works: string;
  simple_explanation: string;
  key_concepts: string[];
  prerequisites: string[];
  components: string[];
  technologies: string[];
  what_to_learn: string[];
  project_ideas: string[];
  next_steps: string[];
}

export interface ProjectBlueprint {
  title: string;
  summary: string;
  difficulty: ProjectDifficulty;
  components: string[];
  skills: string[];
  steps: string[];
  estimated_cost: string;
}

export interface BriefingItem {
  headline: string;
  category: CategoryId;
  what_happened: string;
  why_it_matters: string;
  engineering_significance: string;
  what_to_learn: string;
  article_id: string | null;
}

export interface DailyBriefing {
  id: string;
  date: string;
  items: BriefingItem[];
  generated_at: string;
  /** True when produced by the deterministic fallback instead of the AI provider. */
  is_heuristic: boolean;
}

export interface WeeklyReport {
  id: string;
  week_of: string;
  biggest_developments: string[];
  emerging_technologies: string[];
  companies_to_watch: string[];
  important_research: string[];
  gaining_momentum: string[];
  declining: string[];
  what_to_learn: string[];
  project_opportunities: string[];
  generated_at: string;
  is_heuristic: boolean;
}

export interface ArticleFilter {
  category?: CategoryId | null;
  source_id?: string | null;
  query?: string | null;
  tag?: string | null;
  since?: string | null;
  /** Restrict to one or more origins, e.g. ["X"] or ["RSS", "WEBSITE"]. */
  source_types?: SourceType[] | null;
  event_id?: string | null;
  limit?: number;
  offset?: number;
  /** Order by blended importance instead of recency. */
  rank?: "recent" | "signal";
}

export interface Paged<T> {
  items: T[];
  total: number;
  has_more: boolean;
}

export interface SystemStatus {
  news_engine: { online: boolean; detail: string };
  ai_engine: { online: boolean; detail: string };
  database: { online: boolean; detail: string };
  /** `configured: false` means no X credentials — reported, never faked. */
  x_engine: { configured: boolean; online: boolean; detail: string; accounts: number };
  sync: { last_sync: string | null; sources_online: number; sources_total: number };
}

/**
 * Output of DOES THIS MATTER?.
 *
 * The four claim buckets exist so the reader can see what the post actually
 * establishes versus what it merely asserts — the distinction that matters most
 * when the source is a company's own account.
 */
export interface XSignificance {
  significance: number;
  why: string;
  technical_impact: string;
  industry_impact: string;
  what_to_watch: string;
  facts: string[];
  claims: string[];
  opinions: string[];
  speculation: string[];
  /** True when the post reads as promotion rather than an engineering disclosure. */
  is_marketing: boolean;
}

export interface ThreadAnalysis {
  summary: string;
  technical_claims: string[];
  technologies: string[];
  concepts: string[];
  unsupported_claims: string[];
  learning_topics: string[];
  project_ideas: string[];
  post_count: number;
}
