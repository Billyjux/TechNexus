import { classify, extractTags } from "@/lib/ingest/classify";
import { computeImportance, engagementBoost } from "@/lib/ingest/score";
import type { Article, Source, XPostMeta } from "@/lib/types";
import { canonicalizeUrl, hashString, stableId, truncate } from "@/lib/utils";

import type { XPost } from "./provider";
import { xPostUrl } from "./watchlist";

/**
 * Turns an X post into an Article so it flows through the existing pipeline —
 * dedupe, classification, tagging, scoring, ranking, search, saving and the AI
 * panel all work on it unchanged. Nothing about X gets its own parallel path.
 */

/**
 * X posts have no title. Rather than truncating mid-word, take the first
 * sentence-ish span and fall back to a clean truncation, so feed rows read as
 * headlines instead of fragments.
 */
export function derivePostTitle(text: string): string {
  const cleaned = text
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "(media-only post)";

  const sentenceEnd = cleaned.search(/[.!?](\s|$)/);
  if (sentenceEnd > 24 && sentenceEnd < 150) {
    return cleaned.slice(0, sentenceEnd + 1).trim();
  }
  // A leading line break often separates a headline from the body.
  const firstLine = text.split("\n").map((l) => l.trim()).find((l) => l.length > 20);
  if (firstLine && firstLine.length <= 150) return truncate(firstLine.replace(/https?:\/\/\S+/g, "").trim(), 150);

  return truncate(cleaned, 140);
}

export interface NormalizedXPost {
  article: Article;
  /** Canonical outbound links, for relating the post to articles and papers. */
  outboundHashes: string[];
}

export function normalizeXPost(post: XPost, source: Source): NormalizedXPost | null {
  const username = post.author_username ?? source.x_username;
  if (!username) return null;

  // Reposts add no new text of their own; the original will be ingested from
  // its own account if that account is on the watchlist.
  if (post.is_repost) return null;

  const url = canonicalizeUrl(xPostUrl(username, post.id));
  const title = derivePostTitle(post.text);

  // Expanded links are appended so the classifier and search see the
  // destination domain, which is often the only topical signal in a short post.
  const body = [post.text, ...post.outbound_urls].join("\n").trim();

  const classification = classify(title, body, [], source);
  const tags = extractTags(title, body, classification);

  const boost = engagementBoost(post.metrics);
  const importance = computeImportance({
    title,
    body,
    published_at: post.created_at,
    sourceWeight: source.weight,
    category: classification.category,
    tags,
    confidence: classification.confidence,
    engagementBoost: boost,
    priority: source.priority,
  });

  const meta: XPostMeta = {
    post_id: post.id,
    author_username: username,
    author_name: post.author_name ?? source.x_display_name ?? username,
    author_verified: post.author_verified ?? source.x_verified ?? false,
    conversation_id: post.conversation_id,
    is_reply: post.is_reply,
    is_repost: post.is_repost,
    is_quote: post.is_quote,
    metrics: post.metrics,
    media: post.media,
    outbound_urls: post.outbound_urls,
    lang: post.lang,
  };

  const now = new Date().toISOString();
  const article: Article = {
    id: stableId("xp", url),
    title,
    url,
    source_id: source.id,
    source_name: `@${username}`,
    author: post.author_name ?? username,
    published_at: post.created_at,
    description: truncate(post.text.replace(/\s+/g, " ").trim(), 600) || null,
    content: body.slice(0, 4000) || null,
    image_url: post.media[0]?.url ?? null,
    category: classification.category,
    tags,
    importance_score: importance,
    ai_summary: null,
    url_hash: hashString(url),
    is_demo: false,
    source_type: "X",
    metadata: { x: meta },
    event_id: null,
    created_at: now,
    updated_at: now,
  };

  return {
    article,
    outboundHashes: post.outbound_urls.map((href) => hashString(canonicalizeUrl(href))),
  };
}

/** Reads the X payload off an article, or null if it is not an X post. */
export function xMeta(article: Article): XPostMeta | null {
  if (article.source_type !== "X") return null;
  const meta = article.metadata?.x;
  return meta && typeof meta === "object" ? (meta as XPostMeta) : null;
}

/** Compact engagement string for dense UI rows, e.g. "1.2K ♥ · 340 ⇄". */
export function formatMetric(value: number): string {
  if (value < 1000) return String(value);
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)}K`;
  return `${(value / 1_000_000).toFixed(1)}M`;
}
