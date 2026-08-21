import type {
  Article,
  BriefingItem,
  LearningGuide,
  ProjectBlueprint,
  ResearchPaper,
  ThreadAnalysis,
  WeeklyReport,
  XSignificance,
} from "@/lib/types";

/** Minimal article shape the AI layer needs — keeps prompts small and cheap. */
export interface ArticleContext {
  id: string;
  title: string;
  source_name: string;
  category: string;
  tags: string[];
  published_at: string;
  /** Description + content, already truncated to the token budget. */
  body: string;
  url: string;
  /** Lets prompts adapt — an X post needs different framing than an article. */
  source_type: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface AiAnswer {
  content: string;
  /** Article ids the answer drew on. */
  citations: string[];
  tokens: number;
  /** False when produced by the heuristic fallback rather than a live model. */
  live: boolean;
}

export type PaperExplainMode = "summary" | "mathematics" | "beginner" | "engineering";

/** The report's content, without the identity/provenance fields added downstream. */
export type WeeklyReportBody = Omit<
  WeeklyReport,
  "id" | "week_of" | "generated_at" | "is_heuristic"
>;

/**
 * Provider contract.
 *
 * Every feature in the app talks to this interface, so switching from OpenAI to
 * Groq/Together/Ollama/Anthropic-via-proxy is a one-file change. The heuristic
 * implementation satisfies the same contract with no network access, which is
 * what keeps the app usable with no API key configured.
 */
export interface AIProvider {
  readonly name: string;
  readonly model: string;
  /** True for a real model; false for the deterministic local fallback. */
  readonly live: boolean;

  summarizeArticle(article: ArticleContext): Promise<string>;

  answerArticleQuestion(input: {
    article: ArticleContext;
    question: string;
    history: ChatTurn[];
  }): Promise<AiAnswer>;

  answerCorpusQuestion(input: {
    question: string;
    articles: ArticleContext[];
    history: ChatTurn[];
  }): Promise<AiAnswer>;

  generateLearningGuide(article: ArticleContext): Promise<LearningGuide>;

  generateProject(article: ArticleContext): Promise<ProjectBlueprint>;

  generateDailyBriefing(articles: ArticleContext[]): Promise<BriefingItem[]>;

  generateWeeklyReport(articles: ArticleContext[]): Promise<WeeklyReportBody>;

  explainPaper(paper: ResearchPaper, mode: PaperExplainMode): Promise<string>;

  /**
   * Re-ranks pre-filtered candidates by semantic fit. Implemented as LLM
   * re-ranking rather than a vector index — no embedding infrastructure needed,
   * and the candidate set is already small.
   */
  semanticSearch(
    query: string,
    candidates: ArticleContext[],
  ): Promise<Array<{ id: string; score: number; reason: string }>>;

  /**
   * DOES THIS MATTER? — significance of a single X post.
   *
   * Splits the post into fact / claim / opinion / speculation, because the
   * source is usually the vendor talking about its own product and the reader
   * needs to see which parts are actually established.
   */
  analyzeXPost(input: {
    post: ArticleContext;
    handle: string;
    metrics: { likes: number; reposts: number; replies: number; quotes: number };
  }): Promise<XSignificance>;

  /** ANALYZE THREAD — summary and claim extraction across a conversation. */
  analyzeThread(input: { handle: string; posts: string[] }): Promise<ThreadAnalysis>;
}

/** Trims an article into a prompt-sized context object. */
export function toContext(article: Article, maxChars: number): ArticleContext {
  const body = `${article.description ?? ""}\n\n${article.content ?? ""}`.trim();
  return {
    id: article.id,
    title: article.title,
    source_name: article.source_name,
    category: article.category,
    tags: article.tags,
    published_at: article.published_at,
    body: body.slice(0, maxChars),
    url: article.url,
    source_type: article.source_type,
  };
}

export function paperToContext(paper: ResearchPaper, maxChars: number): ArticleContext {
  return {
    id: paper.id,
    title: paper.title,
    source_name: "arXiv",
    category: paper.primary_category,
    tags: paper.topics,
    published_at: paper.published_at,
    body: paper.abstract.slice(0, maxChars),
    url: paper.url,
    source_type: "ARXIV",
  };
}
