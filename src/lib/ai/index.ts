import type { DataStore } from "@/lib/db/store";
import {
  AI_API_KEY,
  AI_BASE_URL,
  AI_MAX_CONTEXT_CHARS,
  AI_MODEL,
  AI_PROVIDER,
  hasAI,
} from "@/lib/env";
import type {
  Article,
  BriefingItem,
  DailyBriefing,
  LearningGuide,
  ProjectBlueprint,
  ResearchPaper,
  ThreadAnalysis,
  WeeklyReport,
  XSignificance,
} from "@/lib/types";
import { xMeta } from "@/lib/x/normalize";
import { hashString, isoDaysAgo, tokenize } from "@/lib/utils";

import { HeuristicProvider } from "./heuristic";
import { OpenAICompatibleProvider } from "./openai-compatible";
import {
  toContext,
  paperToContext,
  type AIProvider,
  type AiAnswer,
  type ChatTurn,
  type PaperExplainMode,
} from "./provider";

export { AIRequestError } from "./openai-compatible";
export { RateLimitError, checkRateLimit } from "./rate-limit";
export type { AiAnswer, AIProvider, ArticleContext, ChatTurn, PaperExplainMode } from "./provider";

let cachedProvider: AIProvider | null = null;

/**
 * Resolves the configured provider.
 *
 * AI_PROVIDER exists so additional implementations can be registered here
 * without touching call sites; every branch must satisfy AIProvider.
 */
export function getAIProvider(): AIProvider {
  if (cachedProvider) return cachedProvider;

  if (!hasAI) {
    cachedProvider = new HeuristicProvider();
    return cachedProvider;
  }

  switch (AI_PROVIDER) {
    case "openai":
    case "openai-compatible":
    case "groq":
    case "together":
    case "openrouter":
    case "ollama":
    default:
      cachedProvider = new OpenAICompatibleProvider(AI_MODEL, AI_API_KEY, AI_BASE_URL, AI_PROVIDER);
  }
  return cachedProvider;
}

/** Cache keys embed the model so switching models does not serve stale output. */
function cacheKey(kind: string, subject: string): string {
  return `${kind}:${hashString(`${getAIProvider().model}|${subject}`)}`;
}

const DAY = 86400;

/**
 * Memoized generation. Summaries, guides, projects and briefings are expensive
 * and stable, so they are computed once and stored. Chat answers are not cached
 * — the same question in a different conversation deserves a fresh answer.
 */
async function memoize<T>(
  store: DataStore,
  kind: string,
  subject: string,
  ttlSeconds: number,
  produce: () => Promise<T>,
): Promise<T> {
  const key = cacheKey(kind, subject);
  const hit = await store.getCache<T>(key);
  if (hit) return hit;
  const value = await produce();
  await store.setCache(key, kind, value, ttlSeconds);
  return value;
}

// ---------------------------------------------------------------------------
// Article-level operations
// ---------------------------------------------------------------------------

/**
 * Summary for an article, written back to the article row so the feed can show
 * it without ever re-generating.
 */
export async function summarizeArticle(store: DataStore, article: Article): Promise<string> {
  if (article.ai_summary) return article.ai_summary;

  const provider = getAIProvider();
  const summary = await memoize(store, "summary", article.id, 30 * DAY, () =>
    provider.summarizeArticle(toContext(article, AI_MAX_CONTEXT_CHARS)),
  );
  await store.setArticleSummary(article.id, summary);
  return summary;
}

export async function askAboutArticle(
  article: Article,
  question: string,
  history: ChatTurn[],
): Promise<AiAnswer> {
  return getAIProvider().answerArticleQuestion({
    article: toContext(article, AI_MAX_CONTEXT_CHARS),
    question,
    // Bounded history keeps token cost flat no matter how long the thread runs.
    history: history.slice(-6),
  });
}

export async function learningGuide(store: DataStore, article: Article): Promise<LearningGuide> {
  return memoize(store, "guide", article.id, 30 * DAY, () =>
    getAIProvider().generateLearningGuide(toContext(article, AI_MAX_CONTEXT_CHARS)),
  );
}

export async function projectBlueprint(
  store: DataStore,
  article: Article,
): Promise<ProjectBlueprint> {
  return memoize(store, "project", article.id, 30 * DAY, () =>
    getAIProvider().generateProject(toContext(article, AI_MAX_CONTEXT_CHARS)),
  );
}

export async function explainPaper(
  store: DataStore,
  paper: ResearchPaper,
  mode: PaperExplainMode,
): Promise<string> {
  return memoize(store, `paper-${mode}`, paper.id, 30 * DAY, () =>
    getAIProvider().explainPaper(paper, mode),
  );
}

// ---------------------------------------------------------------------------
// X analysis
// ---------------------------------------------------------------------------

/**
 * DOES THIS MATTER? for an X post. Cached per post — the answer does not change
 * once the post is published, so it is generated at most once.
 */
export async function xSignificance(
  store: DataStore,
  article: Article,
): Promise<XSignificance> {
  const meta = xMeta(article);
  const handle = meta?.author_username ?? article.source_name.replace(/^@/, "");
  const metrics = meta?.metrics ?? { likes: 0, reposts: 0, replies: 0, quotes: 0 };

  return memoize(store, "x-significance", article.id, 30 * DAY, () =>
    getAIProvider().analyzeXPost({
      post: toContext(article, AI_MAX_CONTEXT_CHARS),
      handle,
      metrics: {
        likes: metrics.likes,
        reposts: metrics.reposts,
        replies: metrics.replies,
        quotes: metrics.quotes,
      },
    }),
  );
}

/**
 * ANALYZE THREAD. Keyed on the conversation id and the post count, so a thread
 * that grows is re-analyzed while a static one is served from cache.
 */
export async function analyzeThread(
  store: DataStore,
  handle: string,
  conversationId: string,
  posts: string[],
): Promise<ThreadAnalysis> {
  return memoize(
    store,
    "x-thread",
    `${conversationId}:${posts.length}`,
    7 * DAY,
    () => getAIProvider().analyzeThread({ handle, posts }),
  );
}

// ---------------------------------------------------------------------------
// Corpus-level operations
// ---------------------------------------------------------------------------

/** Context budget for corpus questions — caps cost per request. */
const CORPUS_ARTICLES = 12;
const CORPUS_EXCERPT_CHARS = 900;

/**
 * Two-stage retrieval: cheap lexical shortlist from the store, then provider
 * re-ranking over that shortlist. Avoids an embedding index while still
 * finding matches that do not share wording with the query.
 */
export async function retrieveForQuestion(
  store: DataStore,
  question: string,
  limit = CORPUS_ARTICLES,
): Promise<Article[]> {
  const terms = tokenize(question);

  const lexical = await store.searchArticles(question, 40);
  // Individual salient terms catch cases where the full phrase matches nothing.
  const extra = await Promise.all(
    terms.slice(0, 3).map((term) => store.searchArticles(term, 15)),
  );

  const pool = new Map<string, Article>();
  for (const article of [...lexical, ...extra.flat()]) pool.set(article.id, article);

  // Always mix in recent high-signal items so "what happened this week" works
  // even when the question shares no vocabulary with any headline.
  if (pool.size < limit) {
    const recent = await store.listArticles({
      since: isoDaysAgo(7),
      limit: 30,
      rank: "signal",
    });
    for (const article of recent.items) pool.set(article.id, article);
  }

  const candidates = [...pool.values()];
  if (candidates.length <= limit) return candidates;

  const contexts = candidates.map((a) => toContext(a, CORPUS_EXCERPT_CHARS));
  const ranked = await getAIProvider().semanticSearch(question, contexts);
  const byId = new Map(candidates.map((a) => [a.id, a]));

  const ordered = ranked
    .map((r) => byId.get(r.id))
    .filter((a): a is Article => Boolean(a))
    .slice(0, limit);

  // Re-ranker returned nothing usable — fall back to the lexical order.
  return ordered.length ? ordered : candidates.slice(0, limit);
}

export async function askCorpus(
  store: DataStore,
  question: string,
  history: ChatTurn[],
): Promise<{ answer: AiAnswer; sources: Article[] }> {
  const sources = await retrieveForQuestion(store, question);
  const answer = await getAIProvider().answerCorpusQuestion({
    question,
    articles: sources.map((a) => toContext(a, CORPUS_EXCERPT_CHARS)),
    history: history.slice(-6),
  });
  return { answer, sources };
}

/** Semantic search used by the global search page. */
export async function semanticSearch(
  store: DataStore,
  query: string,
  limit = 25,
): Promise<Array<{ article: Article; score: number; reason: string }>> {
  const lexical = await store.searchArticles(query, 60);
  const pool =
    lexical.length >= 8
      ? lexical
      : [
          ...lexical,
          ...(await store.listArticles({ since: isoDaysAgo(14), limit: 60, rank: "signal" })).items,
        ];

  const unique = new Map(pool.map((a) => [a.id, a]));
  const candidates = [...unique.values()];
  if (!candidates.length) return [];

  const ranked = await getAIProvider().semanticSearch(
    query,
    candidates.map((a) => toContext(a, 600)),
  );
  const byId = new Map(candidates.map((a) => [a.id, a]));

  return ranked
    .map((r) => {
      const article = byId.get(r.id);
      return article ? { article, score: r.score, reason: r.reason } : null;
    })
    .filter((r): r is { article: Article; score: number; reason: string } => r !== null)
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// Briefings
// ---------------------------------------------------------------------------

/** One brief per calendar day, cached so it is generated at most once. */
export async function dailyBriefing(store: DataStore): Promise<DailyBriefing> {
  const provider = getAIProvider();
  const date = new Date().toISOString().slice(0, 10);

  const items = await memoize<BriefingItem[]>(store, "briefing", date, 2 * DAY, async () => {
    const recent = await store.listArticles({
      since: isoDaysAgo(1),
      limit: 24,
      rank: "signal",
    });
    // Widen the window if the last day was quiet, rather than returning nothing.
    const pool = recent.items.length >= 5
      ? recent.items
      : (await store.listArticles({ since: isoDaysAgo(3), limit: 24, rank: "signal" })).items;

    if (!pool.length) return [];
    return provider.generateDailyBriefing(pool.map((a) => toContext(a, 1200)));
  });

  return {
    id: `brief_${date}`,
    date,
    items,
    generated_at: new Date().toISOString(),
    is_heuristic: !provider.live,
  };
}

export async function weeklyReport(store: DataStore): Promise<WeeklyReport> {
  const provider = getAIProvider();
  // Cache key is the ISO week start (Monday), so it regenerates once per week.
  const now = new Date();
  const monday = new Date(now);
  monday.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7));
  const weekOf = monday.toISOString().slice(0, 10);

  const body = await memoize(store, "weekly", weekOf, 8 * DAY, async () => {
    const recent = await store.listArticles({
      since: isoDaysAgo(7),
      limit: 60,
      rank: "signal",
    });
    return provider.generateWeeklyReport(recent.items.map((a) => toContext(a, 700)));
  });

  return {
    id: `week_${weekOf}`,
    week_of: weekOf,
    ...body,
    generated_at: new Date().toISOString(),
    is_heuristic: !provider.live,
  };
}

export { toContext, paperToContext };
