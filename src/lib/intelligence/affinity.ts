import { isCategoryId } from "@/lib/categories";
import type { Article, InteractionKind, ReadingEvent, TopicAffinity } from "@/lib/types";

/**
 * Personal technology affinity.
 *
 * Learns which technologies you actually engage with, from what you open, save,
 * ask about, study and build. Deliberately narrow: it models interest in
 * *technologies and content categories* and nothing else. There is no profile
 * of the person, no demographic inference, and no retention of what you typed —
 * a search contributes through the categories it matched, never the query text.
 *
 * Two properties matter for it to stay honest:
 *
 *  1. Time decay. Interest moves on. A 3-week-old interaction counts half as
 *     much as today's, so the profile tracks what you care about now rather
 *     than accumulating everything you ever clicked.
 *
 *  2. Category signal survives the article. `ReadingEvent.category` is recorded
 *     at interaction time, so affinity is computable even after the article is
 *     purged from the corpus. Only tag-level detail needs the article, and its
 *     absence degrades the profile rather than erasing it.
 */

/**
 * How much each kind of interaction says about genuine interest.
 *
 * Opening something is weak evidence — it might be a headline that misled you.
 * Saving, studying or building says considerably more, so those dominate.
 */
export const INTERACTION_WEIGHTS: Record<InteractionKind, number> = {
  read: 1,
  // Deliberate navigation to a whole category or map node.
  topic: 2,
  // A typed query is intent, even when nothing is opened afterwards.
  search: 2,
  ask: 3,
  // Opening a paper is a heavier commitment than opening a news item.
  paper: 3,
  save: 4,
  learn: 4,
  // Turning something into a project is the strongest signal available.
  project: 5,
};

/**
 * Days for an interaction's weight to halve.
 *
 * Three weeks: long enough that a fortnight away does not wipe the profile,
 * short enough that a burst of interest in something fades if not sustained.
 */
export const HALF_LIFE_DAYS = 21;

/** Interactions older than this contribute nothing and are not scanned. */
export const AFFINITY_WINDOW_DAYS = 180;

export interface AffinityInput {
  events: ReadingEvent[];
  /**
   * Articles available for tag extraction, by id. Optional and best-effort:
   * category affinity is computed without it.
   */
  articles?: Map<string, Article>;
  /** Injectable for deterministic tests. */
  now?: number;
}

export interface AffinityResult {
  categories: TopicAffinity[];
  tags: TopicAffinity[];
  /** Interactions actually counted, after the window filter. */
  considered: number;
}

interface Bucket {
  weight: number;
  interactions: number;
  last: string | null;
}

function decayFactor(ageDays: number): number {
  if (ageDays <= 0) return 1;
  return Math.pow(2, -ageDays / HALF_LIFE_DAYS);
}

function bump(map: Map<string, Bucket>, key: string, weight: number, at: string) {
  const bucket = map.get(key) ?? { weight: 0, interactions: 0, last: null };
  bucket.weight += weight;
  bucket.interactions += 1;
  if (!bucket.last || at > bucket.last) bucket.last = at;
  map.set(key, bucket);
}

/**
 * Normalizes a bucket set to 0–100 within its own kind.
 *
 * Scores are relative to the strongest interest, not absolute: "ROBOTICS 92"
 * means "92% as strong as your top category", which is the only reading that
 * stays meaningful as total activity grows.
 */
function toEntries(
  buckets: Map<string, Bucket>,
  kind: TopicAffinity["kind"],
): TopicAffinity[] {
  const max = Math.max(0, ...[...buckets.values()].map((b) => b.weight));
  if (max <= 0) return [];

  return [...buckets.entries()]
    .map(([topic, bucket]) => ({
      topic,
      kind,
      score: Math.round((bucket.weight / max) * 100),
      weight: Number(bucket.weight.toFixed(4)),
      interactions: bucket.interactions,
      last_interaction_at: bucket.last,
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.interactions - a.interactions);
}

export function computeAffinity(input: AffinityInput): AffinityResult {
  const now = input.now ?? Date.now();
  const cutoff = now - AFFINITY_WINDOW_DAYS * 86400_000;

  const categoryBuckets = new Map<string, Bucket>();
  const tagBuckets = new Map<string, Bucket>();
  let considered = 0;

  for (const event of input.events) {
    const at = new Date(event.created_at).getTime();
    if (Number.isNaN(at) || at < cutoff) continue;

    const weight = (INTERACTION_WEIGHTS[event.event] ?? 1) * decayFactor((now - at) / 86400_000);
    if (weight <= 0) continue;
    considered++;

    // Recorded at interaction time, so this works even if the article is gone.
    if (isCategoryId(event.category)) {
      bump(categoryBuckets, event.category, weight, event.created_at);
    }

    // Tag-level detail needs the article; its absence just costs resolution.
    const article = event.article_id ? input.articles?.get(event.article_id) : undefined;
    if (article) {
      for (const tag of article.tags) {
        bump(tagBuckets, tag, weight, event.created_at);
      }
    }
  }

  return {
    categories: toEntries(categoryBuckets, "category"),
    tags: toEntries(tagBuckets, "tag"),
    considered,
  };
}

/** Flattened for storage: categories and tags in one list. */
export function affinityRows(result: AffinityResult, tagLimit = 40): TopicAffinity[] {
  return [...result.categories, ...result.tags.slice(0, tagLimit)];
}
