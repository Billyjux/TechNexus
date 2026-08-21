import { AI_MAX_OUTPUT_TOKENS } from "@/lib/env";
import { isCategoryId } from "@/lib/categories";
import type {
  BriefingItem,
  CategoryId,
  LearningGuide,
  ProjectBlueprint,
  ProjectDifficulty,
  ResearchPaper,
  ThreadAnalysis,
  XSignificance,
} from "@/lib/types";

import {
  ARTICLE_QUESTION,
  CORPUS_QUESTION,
  DAILY_BRIEFING,
  LEARNING_GUIDE,
  PAPER_EXPLAIN,
  PROJECT_BLUEPRINT,
  SEMANTIC_RERANK,
  SUMMARIZE_ARTICLE,
  SYSTEM_PERSONA,
  WEEKLY_REPORT,
  X_SIGNIFICANCE,
  X_THREAD_ANALYSIS,
} from "./prompts";
import type {
  AiAnswer,
  AIProvider,
  ArticleContext,
  ChatTurn,
  PaperExplainMode,
  WeeklyReportBody,
} from "./provider";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export class AIRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AIRequestError";
  }
}

/**
 * Provider for any OpenAI-compatible /chat/completions endpoint.
 *
 * Verified shape works with OpenAI, Groq, Together, OpenRouter, DeepInfra,
 * Mistral, vLLM and Ollama's compatibility layer. Only the base URL, key and
 * model name change.
 */
export class OpenAICompatibleProvider implements AIProvider {
  readonly name: string;
  readonly live = true;

  constructor(
    readonly model: string,
    private readonly apiKey: string,
    private readonly baseUrl: string,
    providerName = "openai-compatible",
  ) {
    this.name = providerName;
  }

  private async chat(
    messages: ChatMessage[],
    opts: { json?: boolean; maxTokens?: number; temperature?: number } = {},
  ): Promise<{ content: string; tokens: number }> {
    const endpoint = `${this.baseUrl.replace(/\/+$/, "")}/chat/completions`;

    const body: Record<string, unknown> = {
      model: this.model,
      messages,
      temperature: opts.temperature ?? 0.3,
      max_tokens: opts.maxTokens ?? AI_MAX_OUTPUT_TOKENS,
    };
    if (opts.json) body.response_format = { type: "json_object" };

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
        cache: "no-store",
      });
    } catch (err) {
      const reason = (err as Error)?.name === "TimeoutError" ? "timed out" : "unreachable";
      throw new AIRequestError(`AI endpoint ${reason}`, 504);
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      // Never surface the raw upstream body — it can echo request headers.
      const hint =
        res.status === 401
          ? "AI_API_KEY rejected"
          : res.status === 429
            ? "Upstream rate limit reached"
            : res.status === 404
              ? `Model "${this.model}" not found at this endpoint`
              : `Upstream error ${res.status}`;
      console.error(`[ai] ${hint}: ${detail.slice(0, 300)}`);
      throw new AIRequestError(hint, res.status);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const content = json.choices?.[0]?.message?.content?.trim() ?? "";
    if (!content) throw new AIRequestError("AI returned an empty response", 502);

    return { content, tokens: json.usage?.total_tokens ?? 0 };
  }

  /**
   * Models sometimes wrap JSON in prose or fences despite instructions, so we
   * salvage the first balanced object/array rather than failing the request.
   */
  private parseJson<T>(raw: string, expect: "object" | "array"): T {
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```\s*$/i, "")
      .trim();

    try {
      return JSON.parse(cleaned) as T;
    } catch {
      // fall through to extraction
    }

    const open = expect === "array" ? "[" : "{";
    const close = expect === "array" ? "]" : "}";
    const start = cleaned.indexOf(open);
    const end = cleaned.lastIndexOf(close);
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        // fall through
      }
    }
    throw new AIRequestError("AI returned malformed JSON", 502);
  }

  private static strings(value: unknown, max = 12): string[] {
    if (!Array.isArray(value)) return [];
    return value
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim())
      .slice(0, max);
  }

  private static str(value: unknown, fallback = ""): string {
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
  }

  // -------------------------------------------------------------------------

  async summarizeArticle(article: ArticleContext): Promise<string> {
    const { content } = await this.chat(
      [
        { role: "system", content: SYSTEM_PERSONA },
        { role: "user", content: SUMMARIZE_ARTICLE(article) },
      ],
      { maxTokens: 220 },
    );
    return content;
  }

  async answerArticleQuestion(input: {
    article: ArticleContext;
    question: string;
    history: ChatTurn[];
  }): Promise<AiAnswer> {
    const isXPost = input.article.source_type === "X";
    const { content, tokens } = await this.chat([
      { role: "system", content: SYSTEM_PERSONA },
      { role: "system", content: ARTICLE_QUESTION(input.article, isXPost) },
      ...input.history.map((t) => ({ role: t.role, content: t.content }) as ChatMessage),
      { role: "user", content: input.question },
    ]);
    return { content, citations: [input.article.id], tokens, live: true };
  }

  async answerCorpusQuestion(input: {
    question: string;
    articles: ArticleContext[];
    history: ChatTurn[];
  }): Promise<AiAnswer> {
    const { content, tokens } = await this.chat([
      { role: "system", content: SYSTEM_PERSONA },
      { role: "system", content: CORPUS_QUESTION(input.articles) },
      ...input.history.map((t) => ({ role: t.role, content: t.content }) as ChatMessage),
      { role: "user", content: input.question },
    ]);

    // Map inline [n] markers back to article ids for the citation strip.
    const cited = new Set<string>();
    for (const match of content.matchAll(/\[(\d{1,2})\]/g)) {
      const article = input.articles[Number(match[1]) - 1];
      if (article) cited.add(article.id);
    }
    return {
      content,
      citations: cited.size ? [...cited] : input.articles.slice(0, 3).map((a) => a.id),
      tokens,
      live: true,
    };
  }

  async generateLearningGuide(article: ArticleContext): Promise<LearningGuide> {
    const { content } = await this.chat(
      [
        { role: "system", content: SYSTEM_PERSONA },
        { role: "user", content: LEARNING_GUIDE(article) },
      ],
      { json: true, maxTokens: 1400 },
    );
    const raw = this.parseJson<Record<string, unknown>>(content, "object");
    const S = OpenAICompatibleProvider.strings;
    const T = OpenAICompatibleProvider.str;
    return {
      what_it_is: T(raw.what_it_is, "Not provided."),
      how_it_works: T(raw.how_it_works, "Not provided."),
      simple_explanation: T(raw.simple_explanation, "Not provided."),
      key_concepts: S(raw.key_concepts),
      prerequisites: S(raw.prerequisites),
      components: S(raw.components),
      technologies: S(raw.technologies),
      what_to_learn: S(raw.what_to_learn),
      project_ideas: S(raw.project_ideas),
      next_steps: S(raw.next_steps),
    };
  }

  async generateProject(article: ArticleContext): Promise<ProjectBlueprint> {
    const { content } = await this.chat(
      [
        { role: "system", content: SYSTEM_PERSONA },
        { role: "user", content: PROJECT_BLUEPRINT(article) },
      ],
      { json: true, maxTokens: 1200, temperature: 0.5 },
    );
    const raw = this.parseJson<Record<string, unknown>>(content, "object");
    const S = OpenAICompatibleProvider.strings;
    const T = OpenAICompatibleProvider.str;

    const difficultyRaw = T(raw.difficulty, "INTERMEDIATE").toUpperCase();
    const difficulty: ProjectDifficulty = ["BEGINNER", "INTERMEDIATE", "ADVANCED"].includes(
      difficultyRaw,
    )
      ? (difficultyRaw as ProjectDifficulty)
      : "INTERMEDIATE";

    return {
      title: T(raw.title, `Project from: ${article.title.slice(0, 60)}`),
      summary: T(raw.summary, ""),
      difficulty,
      components: S(raw.components),
      skills: S(raw.skills),
      steps: S(raw.steps),
      estimated_cost: T(raw.estimated_cost, "Not estimated"),
    };
  }

  async generateDailyBriefing(articles: ArticleContext[]): Promise<BriefingItem[]> {
    const { content } = await this.chat(
      [
        { role: "system", content: SYSTEM_PERSONA },
        { role: "user", content: DAILY_BRIEFING(articles) },
      ],
      { json: true, maxTokens: 1800 },
    );

    // Some endpoints wrap arrays in an object when json_object mode is on.
    let parsed: unknown;
    try {
      parsed = this.parseJson<unknown>(content, "array");
    } catch {
      const wrapper = this.parseJson<Record<string, unknown>>(content, "object");
      parsed = Object.values(wrapper).find(Array.isArray) ?? [];
    }

    const known = new Set(articles.map((a) => a.id));
    const T = OpenAICompatibleProvider.str;

    return (Array.isArray(parsed) ? parsed : [])
      .slice(0, 5)
      .map((entry) => {
        const raw = entry as Record<string, unknown>;
        const categoryRaw = T(raw.category, "ENGINEERING").toUpperCase().replace(/ /g, "_");
        const articleId = T(raw.article_id);
        return {
          headline: T(raw.headline, "Untitled"),
          category: (isCategoryId(categoryRaw) ? categoryRaw : "ENGINEERING") as CategoryId,
          what_happened: T(raw.what_happened),
          why_it_matters: T(raw.why_it_matters),
          engineering_significance: T(raw.engineering_significance),
          what_to_learn: T(raw.what_to_learn),
          // Only keep ids that actually exist, so the UI never links to nothing.
          article_id: known.has(articleId) ? articleId : null,
        } satisfies BriefingItem;
      })
      .filter((item) => item.headline !== "Untitled");
  }

  async generateWeeklyReport(articles: ArticleContext[]): Promise<WeeklyReportBody> {
    const { content } = await this.chat(
      [
        { role: "system", content: SYSTEM_PERSONA },
        { role: "user", content: WEEKLY_REPORT(articles) },
      ],
      { json: true, maxTokens: 2000 },
    );
    const raw = this.parseJson<Record<string, unknown>>(content, "object");
    const S = OpenAICompatibleProvider.strings;
    return {
      biggest_developments: S(raw.biggest_developments, 6),
      emerging_technologies: S(raw.emerging_technologies, 6),
      companies_to_watch: S(raw.companies_to_watch, 6),
      important_research: S(raw.important_research, 6),
      gaining_momentum: S(raw.gaining_momentum, 6),
      declining: S(raw.declining, 6),
      what_to_learn: S(raw.what_to_learn, 6),
      project_opportunities: S(raw.project_opportunities, 6),
    };
  }

  async explainPaper(paper: ResearchPaper, mode: PaperExplainMode): Promise<string> {
    const build = PAPER_EXPLAIN[mode] ?? PAPER_EXPLAIN.summary;
    const { content } = await this.chat([
      { role: "system", content: SYSTEM_PERSONA },
      { role: "user", content: build(paper.title, paper.abstract) },
    ]);
    return content;
  }

  async semanticSearch(
    query: string,
    candidates: ArticleContext[],
  ): Promise<Array<{ id: string; score: number; reason: string }>> {
    if (!candidates.length) return [];
    const { content } = await this.chat(
      [
        { role: "system", content: SYSTEM_PERSONA },
        { role: "user", content: SEMANTIC_RERANK(query, candidates) },
      ],
      { json: true, maxTokens: 900, temperature: 0 },
    );

    let parsed: unknown;
    try {
      parsed = this.parseJson<unknown>(content, "array");
    } catch {
      const wrapper = this.parseJson<Record<string, unknown>>(content, "object");
      parsed = Object.values(wrapper).find(Array.isArray) ?? [];
    }

    const known = new Set(candidates.map((c) => c.id));
    return (Array.isArray(parsed) ? parsed : [])
      .map((entry) => {
        const raw = entry as Record<string, unknown>;
        return {
          id: OpenAICompatibleProvider.str(raw.id),
          score: Math.max(0, Math.min(100, Number(raw.score) || 0)),
          reason: OpenAICompatibleProvider.str(raw.reason),
        };
      })
      .filter((r) => known.has(r.id))
      .sort((a, b) => b.score - a.score);
  }

  async analyzeXPost(input: {
    post: ArticleContext;
    handle: string;
    metrics: { likes: number; reposts: number; replies: number; quotes: number };
  }): Promise<XSignificance> {
    const { content } = await this.chat(
      [
        { role: "system", content: SYSTEM_PERSONA },
        { role: "user", content: X_SIGNIFICANCE(input.post, input.handle, input.metrics) },
      ],
      { json: true, maxTokens: 1200 },
    );
    const raw = this.parseJson<Record<string, unknown>>(content, "object");
    const S = OpenAICompatibleProvider.strings;
    const T = OpenAICompatibleProvider.str;

    return {
      significance: Math.max(0, Math.min(100, Math.round(Number(raw.significance) || 0))),
      why: T(raw.why, "Not provided."),
      technical_impact: T(raw.technical_impact),
      industry_impact: T(raw.industry_impact),
      what_to_watch: T(raw.what_to_watch),
      facts: S(raw.facts, 8),
      claims: S(raw.claims, 8),
      opinions: S(raw.opinions, 6),
      speculation: S(raw.speculation, 6),
      is_marketing: raw.is_marketing === true,
    };
  }

  async analyzeThread(input: { handle: string; posts: string[] }): Promise<ThreadAnalysis> {
    const { content } = await this.chat(
      [
        { role: "system", content: SYSTEM_PERSONA },
        { role: "user", content: X_THREAD_ANALYSIS(input.handle, input.posts) },
      ],
      { json: true, maxTokens: 1600 },
    );
    const raw = this.parseJson<Record<string, unknown>>(content, "object");
    const S = OpenAICompatibleProvider.strings;

    return {
      summary: OpenAICompatibleProvider.str(raw.summary, "Not provided."),
      technical_claims: S(raw.technical_claims, 10),
      technologies: S(raw.technologies, 10),
      concepts: S(raw.concepts, 10),
      unsupported_claims: S(raw.unsupported_claims, 8),
      learning_topics: S(raw.learning_topics, 8),
      project_ideas: S(raw.project_ideas, 5),
      post_count: input.posts.length,
    };
  }
}
