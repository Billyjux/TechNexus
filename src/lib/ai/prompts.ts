import type { ArticleContext } from "./provider";

/**
 * Prompt library.
 *
 * The persona is fixed across every feature: TECH//NEXUS answers as an engineer
 * talking to an electrical engineering student who is teaching himself embedded
 * systems and aiming at robotics. That framing is what makes the answers useful
 * rather than generic.
 */
export const SYSTEM_PERSONA = `You are TECH//AI, the analysis engine inside TECH//NEXUS, a technology intelligence dashboard.

Your user is an electrical engineering student teaching himself embedded systems, working toward becoming a robotics engineer. He knows circuits, basic C, and is building up microcontroller, control and robotics knowledge.

How you answer:
- Lead with the engineering substance. No preamble, no "great question".
- Be concrete: name components, protocols, algorithms, units and trade-offs.
- When something is a standard technique, name it so he can search for it.
- Distinguish what the source actually says from your own inference. If the source does not say something, say so rather than inventing it.
- If a claim is vendor marketing, flag it as such.
- Prefer short paragraphs and tight lists over prose walls.
- Never fabricate specifications, benchmark numbers, prices or dates. If a number is not in the provided material, say it is not stated.
- Plain text and simple markdown only. No emoji.`;

export function articleContextBlock(article: ArticleContext): string {
  return [
    `TITLE: ${article.title}`,
    `SOURCE: ${article.source_name}`,
    `CATEGORY: ${article.category}`,
    `TAGS: ${article.tags.join(", ") || "none"}`,
    `PUBLISHED: ${article.published_at}`,
    `URL: ${article.url}`,
    "",
    "CONTENT:",
    article.body || "(The feed provided only a headline — no body text is available.)",
  ].join("\n");
}

export function corpusBlock(articles: ArticleContext[]): string {
  return articles
    .map((a, i) =>
      [
        `[${i + 1}] id=${a.id}`,
        `TITLE: ${a.title}`,
        `SOURCE: ${a.source_name} · ${a.category} · ${a.published_at.slice(0, 10)}`,
        `TAGS: ${a.tags.join(", ")}`,
        `EXCERPT: ${a.body.slice(0, 700)}`,
      ].join("\n"),
    )
    .join("\n\n---\n\n");
}

export const SUMMARIZE_ARTICLE = (article: ArticleContext) => `${articleContextBlock(article)}

Write a 2–3 sentence summary of what this article reports, for the dashboard feed.
State what happened and why it matters technically. No hedging, no filler, no restating the title.`;

/** Extra framing when the item is an X post rather than an article. */
export const X_POST_CAVEAT = `
This item is a post on X, not a published article. Treat it accordingly:
- A post from a company account is usually promotion. Say so when it is.
- Separate what is demonstrated from what is merely asserted.
- Engagement counts measure attention, not correctness or significance.
- Posts omit the specifications, methods and caveats an article would carry. Name what is missing rather than filling it in.`;

export const ARTICLE_QUESTION = (article: ArticleContext, isXPost = false) =>
  `You are answering questions about this specific ${isXPost ? "X post" : "article"}.

${articleContextBlock(article)}
${isXPost ? X_POST_CAVEAT : ""}

Answer using the material above as your primary source. You may add standard engineering background the student needs to make sense of it, but clearly separate "what the source says" from "background". If it lacks the detail needed, say exactly what is missing.`;

export const X_SIGNIFICANCE = (
  post: ArticleContext,
  handle: string,
  metrics: { likes: number; reposts: number; replies: number; quotes: number },
) => `${articleContextBlock(post)}

POSTED BY: @${handle}
ENGAGEMENT: ${metrics.likes} likes · ${metrics.reposts} reposts · ${metrics.replies} replies · ${metrics.quotes} quotes
${X_POST_CAVEAT}

Assess whether this post actually matters to an EE student heading into robotics.

Sort every substantive statement in the post into exactly one bucket:
- "facts": verifiable and specific — named parts, measured numbers, shipped artefacts, dated events
- "claims": asserted by the poster but not demonstrated here
- "opinions": value judgements
- "speculation": about the future, or about what something might enable

Return ONLY a JSON object with exactly these keys:
{
  "significance": 0-100,
  "why": "2-3 sentences on why this score",
  "technical_impact": "1-3 sentences on the engineering substance, or why there is none",
  "industry_impact": "1-3 sentences",
  "what_to_watch": "1-2 sentences on the concrete next signal that would confirm or kill this",
  "facts": [],
  "claims": [],
  "opinions": [],
  "speculation": [],
  "is_marketing": true|false
}
Empty arrays are correct when a bucket has nothing in it. Do not invent specifications. No text outside the JSON.`;

export const X_THREAD_ANALYSIS = (handle: string, posts: string[]) => `Thread by @${handle}, ${posts.length} posts in order:

${posts.map((text, i) => `[${i + 1}] ${text}`).join("\n\n")}
${X_POST_CAVEAT}

Analyze the thread as an engineer reading a technical claim.

Return ONLY a JSON object with exactly these keys:
{
  "summary": "3-5 sentences on what the thread argues or announces",
  "technical_claims": ["specific technical assertions made"],
  "technologies": ["named technologies, parts, protocols, frameworks"],
  "concepts": ["engineering concepts a student would need to follow this"],
  "unsupported_claims": ["assertions presented as fact with no evidence in the thread"],
  "learning_topics": ["4-6 things to study because of this"],
  "project_ideas": ["2-4 buildable projects this suggests"]
}
Leave "unsupported_claims" empty rather than manufacturing criticism. No text outside the JSON.`;

export const CORPUS_QUESTION = (articles: ArticleContext[]) => `You are answering a question across the user's collected technology feed.

Here are the most relevant articles currently in the database:

${corpusBlock(articles)}

Answer from these articles. Cite them inline as [1], [2] etc. matching the numbers above. If the corpus does not contain enough to answer, say so plainly and describe what is missing — do not fill the gap with general knowledge presented as news. Do not claim something happened unless one of these articles says it did.`;

export const LEARNING_GUIDE = (article: ArticleContext) => `${articleContextBlock(article)}

Produce a learning guide for an EE student who wants to genuinely understand this technology and eventually build something like it.

Return ONLY a JSON object with exactly these keys:
{
  "what_it_is": "2-3 sentences, plain and direct",
  "how_it_works": "3-5 sentences on the actual mechanism",
  "simple_explanation": "2-3 sentences a first-year student would follow",
  "key_concepts": ["6-9 named engineering concepts"],
  "prerequisites": ["4-6 things to understand first"],
  "components": ["4-8 concrete parts, with real part families where sensible"],
  "technologies": ["4-8 tools, protocols, frameworks"],
  "what_to_learn": ["5-8 ordered study steps, most fundamental first"],
  "project_ideas": ["3-5 buildable projects, increasing in difficulty"],
  "next_steps": ["3-5 concrete actions to take this week"]
}
No text outside the JSON.`;

export const PROJECT_BLUEPRINT = (article: ArticleContext) => `${articleContextBlock(article)}

Turn this article into a practical engineering project the student can actually build on a student budget. Scale the industrial version down to something achievable with hobbyist parts while keeping the core engineering idea intact.

Return ONLY a JSON object with exactly these keys:
{
  "title": "short imperative project name",
  "summary": "2-3 sentences on what gets built and what it demonstrates",
  "difficulty": "BEGINNER" | "INTERMEDIATE" | "ADVANCED",
  "components": ["6-12 specific parts, with concrete part families"],
  "skills": ["4-8 skills exercised"],
  "steps": ["6-10 ordered build steps, each one concrete and verifiable"],
  "estimated_cost": "a range in USD, e.g. \\"$60 - $120\\""
}
No text outside the JSON.`;

export const DAILY_BRIEFING = (articles: ArticleContext[]) => `Here are the highest-signal articles from the last 24 hours:

${corpusBlock(articles)}

Produce the DAILY TECH BRIEF: the 5 most important developments for this student, ordered by importance. Prefer coverage across robotics, embedded, AI, semiconductors and research over five stories about the same thing.

Return ONLY a JSON array of exactly 5 objects:
[{
  "article_id": "the id= value of the article you used",
  "headline": "short, factual, max 90 chars",
  "category": "one of ROBOTICS, EMBEDDED, ELECTRONICS, AI, PHYSICAL_AI, SEMICONDUCTORS, MICROCONTROLLERS, FPGA, CONTROL_SYSTEMS, AUTOMATION, COMPUTER_VISION, SENSORS, IOT, INDUSTRIAL, ENGINEERING, RESEARCH, OPEN_SOURCE",
  "what_happened": "1-2 sentences, strictly what the source reports",
  "why_it_matters": "1-2 sentences on the significance",
  "engineering_significance": "1-2 sentences on the technical substance",
  "what_to_learn": "one concrete thing to study because of this"
}]
No text outside the JSON.`;

export const WEEKLY_REPORT = (articles: ArticleContext[]) => `Here is the week's collected feed:

${corpusBlock(articles)}

Produce the WEEKLY INTELLIGENCE REPORT. Base every point on the articles above; do not introduce outside events.

Return ONLY a JSON object with exactly these keys, each an array of 3-6 short strings:
{
  "biggest_developments": [],
  "emerging_technologies": [],
  "companies_to_watch": [],
  "important_research": [],
  "gaining_momentum": [],
  "declining": [],
  "what_to_learn": [],
  "project_opportunities": []
}
If the corpus gives no evidence for a category (declining, in particular, is often unsupported), return an empty array rather than guessing.
No text outside the JSON.`;

export const PAPER_EXPLAIN: Record<string, (title: string, abstract: string) => string> = {
  summary: (title, abstract) =>
    `PAPER: ${title}\n\nABSTRACT:\n${abstract}\n\nSummarize what this paper does, what is new about it, and what result it claims. 4-6 sentences.`,
  mathematics: (title, abstract) =>
    `PAPER: ${title}\n\nABSTRACT:\n${abstract}\n\nExplain the mathematics this paper relies on: which formulations, what is being optimized, what the key equations represent conceptually. Name the techniques so they can be looked up. If the abstract does not reveal the formulation, say what it likely uses and mark that clearly as inference.`,
  beginner: (title, abstract) =>
    `PAPER: ${title}\n\nABSTRACT:\n${abstract}\n\nExplain this to a second-year EE student who has not read robotics papers before. Define the jargon as you go. Keep it accurate — simplify, do not distort.`,
  engineering: (title, abstract) =>
    `PAPER: ${title}\n\nABSTRACT:\n${abstract}\n\nWhat are the engineering implications? What would it take to implement this on real hardware, what would break in practice, and what compute/sensing does it assume? Be specific about the practical obstacles.`,
};

export const SEMANTIC_RERANK = (query: string, articles: ArticleContext[]) =>
  `QUERY: ${query}

CANDIDATES:
${articles.map((a, i) => `[${i + 1}] id=${a.id} | ${a.title} | ${a.tags.join(", ")} | ${a.body.slice(0, 220)}`).join("\n")}

Rank which candidates genuinely answer the query, including ones that match by meaning rather than wording. Drop irrelevant ones entirely.

Return ONLY a JSON array, most relevant first:
[{"id": "the id= value", "score": 0-100, "reason": "max 12 words"}]
No text outside the JSON.`;
