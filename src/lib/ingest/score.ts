import { getCategory } from "@/lib/categories";
import type { CategoryId } from "@/lib/types";
import { clamp } from "@/lib/utils";

/**
 * Deterministic importance score, 0–100 — the SIGNAL value shown on every card.
 *
 * Runs at ingestion time with no AI call. The factors mirror how an engineer
 * triages a feed: is it fresh, is it from a primary source, does it describe a
 * real technical development, and does it matter for what I am building?
 */
export interface ScoreInputs {
  title: string;
  body: string;
  published_at: string;
  /** 0–1 credibility/primary-source weight from the source registry. */
  sourceWeight: number;
  category: CategoryId;
  tags: string[];
  /** Classifier confidence, 0–1. */
  confidence: number;
  /**
   * Optional 0–10 bonus for social engagement (X posts). Deliberately the
   * smallest term in the formula: popularity is evidence of attention, not of
   * engineering significance, and a post has to earn the rest of its score from
   * substance, source weight and category relevance like anything else.
   */
  engagementBoost?: number;
  /** Operator marked this source high-priority. */
  priority?: boolean;
}

/**
 * Converts X engagement counts into the 0–10 bonus accepted above.
 * Log-scaled: the step from 10 to 100 interactions matters more than 10k to 100k.
 */
export function engagementBoost(metrics: {
  likes: number;
  reposts: number;
  quotes: number;
  bookmarks: number;
}): number {
  // Reposts and quotes signal that other people thought it worth relaying.
  const weighted =
    metrics.likes + metrics.reposts * 2 + metrics.quotes * 3 + metrics.bookmarks * 2;
  if (weighted <= 0) return 0;
  return clamp(Math.log10(weighted + 1) * 2.6, 0, 10);
}

/** Phrases that indicate a concrete technical development rather than commentary. */
const SUBSTANCE_SIGNALS: Array<[RegExp, number]> = [
  [/\b(launch(es|ed)?|announce[sd]?|unveil(s|ed)?|introduc(e|es|ed))\b/i, 5],
  [/\b(open[- ]sourc(e|ed|ing)|releases? (the )?(source|code|design))\b/i, 6],
  [/\b(benchmark|measured|achieves?|demonstrat(e|es|ed))\b/i, 5],
  [/\b(\d+(\.\d+)?\s?(nm|ghz|mhz|khz|tops|flops|w|mw|kw|nm|µm|um|ms|µs|us|hz|kg|nm))\b/i, 6],
  [/\b(datasheet|reference design|dev(elopment)? (kit|board)|evaluation board)\b/i, 5],
  [/\b(paper|preprint|arxiv|published in)\b/i, 4],
  [/\b(acquisition|funding round|raises \$|series [a-e])\b/i, 2],
  [/\b(teardown|deep dive|how it works|architecture)\b/i, 4],
];

/** Patterns that usually mean low engineering value. */
const NOISE_SIGNALS: Array<[RegExp, number]> = [
  [/\b(deal|discount|sale|coupon|best (buy|price)|shop now)\b/i, -14],
  [/\b(webinar|sponsored|advertorial|press release distribution)\b/i, -8],
  [/\b(opinion|editorial|column|hot take)\b/i, -4],
  [/\b(top \d+|listicle|roundup|weekly digest)\b/i, -3],
  [/\b(hiring|job opening|career)\b/i, -10],
];

/** Tags that carry outsized weight for a robotics-bound EE student. */
const PRIORITY_TAGS = new Set([
  "HUMANOID", "PHYSICAL AI", "EDGE AI", "VLA", "ROS 2", "ACTUATORS",
  "MANIPULATION", "LOCOMOTION", "FOC", "BLDC", "MPC", "STM32", "SENSOR FUSION",
  "TACTILE", "SIM-TO-REAL", "OPEN HARDWARE", "RISC-V", "MOTOR DRIVE", "ENCODER",
]);

export function computeImportance(input: ScoreInputs): number {
  // 1. Recency — a decaying head start, not a cliff.
  const ageHours = Math.max(
    0,
    (Date.now() - new Date(input.published_at).getTime()) / 3600_000,
  );
  const recency = 26 * Math.exp(-ageHours / 48); // ~26 at publication, ~9 after 2 days

  // 2. Source authority.
  const authority = input.sourceWeight * 22;

  // 3. Engineering substance found in the text.
  const haystack = `${input.title} ${input.body.slice(0, 2500)}`;
  let substance = 0;
  for (const [re, weight] of SUBSTANCE_SIGNALS) {
    if (re.test(haystack)) substance += weight;
  }
  for (const [re, penalty] of NOISE_SIGNALS) {
    if (re.test(haystack)) substance += penalty;
  }
  substance = clamp(substance, -20, 24);

  // 4. Category priority for the target user (0–10 → 0–16).
  const categoryScore = (getCategory(input.category).priority / 10) * 16;

  // 5. Concrete technology entities present.
  const priorityHits = input.tags.filter((t) => PRIORITY_TAGS.has(t)).length;
  const tagScore = clamp(priorityHits * 3.5, 0, 12);

  // 6. Classifier confidence nudges the whole thing.
  const confidenceScore = input.confidence * 6;

  // 7. Very short items are usually stubs. X posts are short by construction,
  //    so the penalty only applies where length is genuinely informative.
  const isSocial = (input.engagementBoost ?? 0) > 0 || input.priority !== undefined;
  const lengthPenalty = !isSocial && input.body.length < 200 ? -6 : 0;

  // 8. Engagement and operator priority. Both are modest by design so an X post
  //    cannot outrank a substantive article on popularity alone.
  const social = input.engagementBoost ?? 0;
  const priorityBonus = input.priority ? 4 : 0;

  const raw =
    recency +
    authority +
    substance +
    categoryScore +
    tagScore +
    confidenceScore +
    lengthPenalty +
    social +
    priorityBonus;

  return Math.round(clamp(raw, 1, 100));
}

/** Human-readable label for a score, used in the UI legend. */
export function signalBand(score: number): "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" {
  if (score >= 85) return "CRITICAL";
  if (score >= 70) return "HIGH";
  if (score >= 50) return "MEDIUM";
  return "LOW";
}
