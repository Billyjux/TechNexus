import { tagKind } from "@/lib/ingest/classify";
import type {
  Article,
  CategoryId,
  TechEvent,
  TechnologySignal,
  TopicAffinity,
  TopicStance,
  TopicStanceRow,
  UserPreferences,
} from "@/lib/types";
import { clamp } from "@/lib/utils";

import { shareOfVoice } from "./signals";

/**
 * FOR YOU ranking.
 *
 * Blends the declared interest profile with learned affinity, and — as of the
 * personalization rebuild — with the intelligence the rest of the system
 * already derives: whether an item belongs to a corroborated event, whether it
 * concerns a technology gaining coverage, whether it is the first of its kind
 * in the corpus, and which organisations it names.
 *
 * Two properties hold this together:
 *
 *  1. Every term is bounded arithmetic exposed in `RankedArticle.factors`, and
 *     every one that fires produces a `RankingReason` naming what it saw. There
 *     is no opaque relevance number anywhere in this file.
 *
 *  2. Scoring does not decide the final order on its own. Diversity is a
 *     separate pass (`diversify`) applied afterwards, so "this ranked third"
 *     and "this was held back for variety" stay two answerable questions
 *     rather than one blended one.
 *
 * `rankArticles` is a pure function: everything it reads arrives in the
 * context. The store work lives in `intelligence/for-you.ts`.
 */

export interface RankingFactors {
  // --- the original six, unchanged ----------------------------------------
  signal: number;
  interest: number;
  affinity: number;
  recency: number;
  unread: number;
  /** Declared stance: positive when followed, negative when muted. */
  stance: number;

  // --- derived from existing intelligence ---------------------------------
  /** Belongs to a cross-source event; scaled by how well corroborated it is. */
  event: number;
  /** Concerns a technology currently gaining share of coverage. */
  momentum: number;
  /** Carries a tag that only recently entered the corpus. */
  novelty: number;
  /** Names an organisation this user demonstrably engages with. */
  organization: number;
}

/** One inspectable justification. The UI renders these as a list. */
export interface RankingReason {
  kind: keyof RankingFactors | "diversity";
  /** Human-readable, already specific — "Following robotics", not "stance". */
  label: string;
  /** Points contributed. Negative for penalties, 0 for informational notes. */
  value: number;
}

export interface RankedArticle {
  article: Article;
  /**
   * May be negative for a muted topic. Nothing renders it as a headline number;
   * clamping would flatten the ordering between muted items, which is the one
   * thing it still has to get right.
   */
  score: number;
  factors: RankingFactors;
  /** Every factor that fired, strongest first. */
  reasons: RankingReason[];
  /** Legacy one-line summary, kept so existing callers keep working. */
  reason: string;
}

export interface RankingContext {
  preferences: UserPreferences;
  /** Materialized learned interest — see intelligence/affinity.ts. */
  affinity: TopicAffinity[];
  /** Declared FOLLOW / NOT INTERESTED. Absent is treated as no declaration. */
  stances?: TopicStanceRow[];
  /**
   * Articles the user has saved.
   *
   * Saving is the strongest interest signal collected, and it already feeds
   * affinity through `reading_history`. It is deliberately NOT a ranking term:
   * an article you have already filed away does not need promoting back to the
   * top of your feed. Kept in the context because the UI renders save state
   * from the same object.
   */
  savedIds: Set<string>;
  readIds: Set<string>;

  /** Events by id, for the corroboration term. */
  events?: Map<string, TechEvent>;
  /** Materialized technology signals by tag, for the momentum term. */
  signals?: Map<string, TechnologySignal>;
  /** Tags that recently entered the corpus, for the novelty term. */
  emergingTags?: Set<string>;
}

// ---------------------------------------------------------------------------
// Stance constants — unchanged
// ---------------------------------------------------------------------------

/** A followed topic ranks as though it were a strong learned interest. */
export const FOLLOW_FLOOR = 75;
/** Muting withdraws the learned signal entirely rather than merely reducing it. */
export const MUTE_CEILING = 0;
/** Small edge for an explicit follow over a merely similar learned score. */
export const FOLLOW_BONUS = 8;
/**
 * Demotes below ordinary coverage without hiding it. "Not interested" is an
 * instruction to show less, not a filter.
 */
export const MUTE_PENALTY = -40;

// ---------------------------------------------------------------------------
// New factor ceilings
//
// Chosen to be individually smaller than any of the original six: these are
// corroborating evidence about an article, not statements about what the user
// wants, and none of them should be able to outrank a declared interest. Their
// combined ceiling (22) is below the editorial signal term alone (35).
// ---------------------------------------------------------------------------

/** An item in a CONFIRMED multi-source event. Halved for weaker corroboration. */
export const EVENT_MAX = 8;
/** A technology whose share of coverage is rising. */
export const MOMENTUM_MAX = 5;
/** A tag new to the corpus. */
export const NOVELTY_MAX = 5;
/** An organisation the user engages with. */
export const ORGANIZATION_MAX = 4;

/** Splits the flat affinity list into the two lookups the ranker needs. */
function affinityLookups(affinity: TopicAffinity[]) {
  const categories = new Map<string, number>();
  const tags = new Map<string, number>();
  for (const entry of affinity) {
    if (entry.kind === "category") categories.set(entry.topic, entry.score);
    else tags.set(entry.topic, entry.score);
  }
  return { categories, tags };
}

/** Splits declarations the same way. */
function stanceLookups(stances: TopicStanceRow[] = []) {
  const categories = new Map<string, TopicStance>();
  const tags = new Map<string, TopicStance>();
  for (const entry of stances) {
    if (entry.kind === "category") categories.set(entry.topic, entry.stance);
    else tags.set(entry.topic, entry.stance);
  }
  return { categories, tags };
}

/** Applies the declaration as a floor or a ceiling on an observed score. */
function applyStance(learned: number, stance: TopicStance | undefined): number {
  if (stance === "followed") return Math.max(learned, FOLLOW_FLOOR);
  if (stance === "muted") return Math.min(learned, MUTE_CEILING);
  return learned;
}

export function rankArticles(articles: Article[], context: RankingContext): RankedArticle[] {
  const { categories, tags } = affinityLookups(context.affinity);
  const declared = stanceLookups(context.stances);

  return articles
    .map((article) => {
      // ---- the original six, unchanged ---------------------------------
      // 1. Base editorial signal (0–35).
      const signal = (article.importance_score / 100) * 35;

      // 2. Declared interest in the category (0–25).
      const interestWeight = context.preferences.interests[article.category as CategoryId] ?? 3;
      const interest = (interestWeight / 10) * 25;

      // 3. Learned affinity (0–22), floored or capped by any declaration.
      const categoryStance = declared.categories.get(article.category);
      const categoryAffinity = applyStance(categories.get(article.category) ?? 0, categoryStance);
      const tagAffinity = article.tags.reduce(
        (best, tag) => Math.max(best, applyStance(tags.get(tag) ?? 0, declared.tags.get(tag))),
        0,
      );
      const affinityScore = clamp((categoryAffinity / 100) * 16 + (tagAffinity / 100) * 6, 0, 22);

      // 4. Recency (0–14), decaying over roughly three days.
      const ageHours = (Date.now() - new Date(article.published_at).getTime()) / 3600_000;
      const recency = 14 * Math.exp(-ageHours / 72);

      // 5. Unread bonus — the feed exists to show you what you have not seen.
      const unread = context.readIds.has(article.id) ? 0 : 6;

      // 6. The declaration itself. Muting wins over following.
      const mutedTag = article.tags.find((t) => declared.tags.get(t) === "muted");
      const followedTag = article.tags.find((t) => declared.tags.get(t) === "followed");
      const muted = categoryStance === "muted" || mutedTag !== undefined;
      const followed = categoryStance === "followed" || followedTag !== undefined;
      const stance = muted ? MUTE_PENALTY : followed ? FOLLOW_BONUS : 0;
      const stanceSubject = muted
        ? categoryStance === "muted"
          ? article.category
          : mutedTag!
        : followed
          ? categoryStance === "followed"
            ? article.category
            : followedTag!
          : null;

      // ---- derived from existing intelligence ---------------------------
      // 7. Event corroboration. A development several independent sources
      //    reported is more likely to matter than one outlet's item, and the
      //    verification ladder already grades exactly that.
      const event = article.event_id ? context.events?.get(article.event_id) : undefined;
      const eventScore = !event
        ? 0
        : event.verification === "CONFIRMED"
          ? EVENT_MAX
          : event.verification === "CORROBORATED"
            ? EVENT_MAX / 2
            : EVENT_MAX / 4;

      // 8. Momentum. Share of voice, not raw counts — the Phase 5 metric that
      //    survives a growing corpus. Only rising topics score.
      let momentum = 0;
      let momentumTag: string | null = null;
      for (const tag of article.tags) {
        const signalRow = context.signals?.get(tag);
        if (!signalRow) continue;
        const share = shareOfVoice(signalRow);
        if (!share || !share.rising) continue;
        // deltaPct is unbounded; 100% growth or more earns the full term.
        const value = clamp((share.deltaPct / 100) * MOMENTUM_MAX, 0, MOMENTUM_MAX);
        if (value > momentum) {
          momentum = value;
          momentumTag = tag;
        }
      }

      // 9. Novelty. A tag that only just entered the corpus is the closest
      //    thing available to "this is a new development" — and it is a
      //    statement about the corpus, which is what the UI says.
      const novelTag = article.tags.find((t) => context.emergingTags?.has(t));
      const novelty = novelTag ? NOVELTY_MAX : 0;

      // 10. Organisations. Scored from org-kind tags only, using the same
      //     learned affinity the tag term reads. Deliberately the smallest
      //     factor because it partially overlaps the tag half of `affinity`:
      //     an org you engage with can already lift `tagAffinity`. Kept small
      //     and separate so the overlap is visible rather than hidden inside
      //     one number.
      let organization = 0;
      let organizationTag: string | null = null;
      for (const tag of article.tags) {
        if (tagKind(tag) !== "organization") continue;
        const learned = applyStance(tags.get(tag) ?? 0, declared.tags.get(tag));
        const value = (learned / 100) * ORGANIZATION_MAX;
        if (value > organization) {
          organization = value;
          organizationTag = tag;
        }
      }

      const factors: RankingFactors = {
        signal: Math.round(signal),
        interest: Math.round(interest),
        affinity: Math.round(affinityScore),
        recency: Math.round(recency),
        unread,
        stance,
        event: Math.round(eventScore),
        momentum: Math.round(momentum),
        novelty: Math.round(novelty),
        organization: Math.round(organization),
      };

      const score =
        signal +
        interest +
        affinityScore +
        recency +
        unread +
        stance +
        eventScore +
        momentum +
        novelty +
        organization;

      const reasons = explainReasons(article, factors, {
        stanceSubject,
        event,
        momentumTag,
        novelTag: novelTag ?? null,
        organizationTag,
      });

      return {
        article,
        score: Math.round(score),
        factors,
        reasons,
        reason: reasons.length ? reasons[0].label : "General coverage",
      };
    })
    .sort((a, b) => b.score - a.score);
}

interface ExplainContext {
  stanceSubject: string | null;
  event: TechEvent | undefined;
  momentumTag: string | null;
  novelTag: string | null;
  organizationTag: string | null;
}

const humanize = (value: string) => value.replace(/_/g, " ").toLowerCase();

/**
 * Builds the reason list.
 *
 * One entry per factor that actually fired, each naming the specific thing it
 * saw. A reason is never emitted for a term worth nothing, so the list is a
 * record of what moved this article rather than a template.
 */
function explainReasons(
  article: Article,
  factors: RankingFactors,
  ctx: ExplainContext,
): RankingReason[] {
  const reasons: RankingReason[] = [];

  // A mute is the whole story — nothing else explains the position.
  if (factors.stance < 0) {
    return [
      {
        kind: "stance",
        label: `Not interested in ${humanize(ctx.stanceSubject ?? article.category)}`,
        value: factors.stance,
      },
    ];
  }

  if (factors.stance > 0) {
    reasons.push({
      kind: "stance",
      label: `Following ${humanize(ctx.stanceSubject ?? article.category)}`,
      value: factors.stance,
    });
  }
  if (factors.interest > 0) {
    reasons.push({
      kind: "interest",
      label: `${humanize(article.category)} is a declared interest`,
      value: factors.interest,
    });
  }
  if (factors.affinity > 0) {
    reasons.push({
      kind: "affinity",
      label: "Matches what you read and save",
      value: factors.affinity,
    });
  }
  if (factors.signal > 0) {
    reasons.push({
      kind: "signal",
      label: `High importance (${article.importance_score}/100)`,
      value: factors.signal,
    });
  }
  if (factors.event > 0 && ctx.event) {
    reasons.push({
      kind: "event",
      label: `${humanize(ctx.event.verification)} across ${ctx.event.member_count} sources`,
      value: factors.event,
    });
  }
  if (factors.momentum > 0 && ctx.momentumTag) {
    reasons.push({
      kind: "momentum",
      label: `${ctx.momentumTag} is gaining coverage`,
      value: factors.momentum,
    });
  }
  if (factors.novelty > 0 && ctx.novelTag) {
    reasons.push({
      kind: "novelty",
      label: `${ctx.novelTag} is new to your corpus`,
      value: factors.novelty,
    });
  }
  if (factors.organization > 0 && ctx.organizationTag) {
    reasons.push({
      kind: "organization",
      label: `About ${ctx.organizationTag}, which you follow closely`,
      value: factors.organization,
    });
  }
  if (factors.recency > 8) {
    reasons.push({ kind: "recency", label: "Published recently", value: factors.recency });
  }

  // A declaration leads regardless of its point value. If the user said what
  // they wanted, that is what the feed should say back to them — a follow
  // worth 8 points still explains the article better than a 20-point
  // importance term. Everything else ranks by contribution.
  const declaration = reasons.filter((r) => r.kind === "stance");
  const rest = reasons.filter((r) => r.kind !== "stance").sort((a, b) => b.value - a.value);
  return [...declaration, ...rest];
}

// ---------------------------------------------------------------------------
// Diversity
// ---------------------------------------------------------------------------

export interface DiversityOptions {
  /** Most items from one category before others are preferred. */
  maxPerCategory?: number;
  /** Most items from one source before others are preferred. */
  maxPerSource?: number;
  /** How many positions the rule applies over. */
  window?: number;
}

export interface DiversifiedArticle extends RankedArticle {
  /** Set when this item was moved down to make room for something different. */
  heldBack?: { label: string; afterPosition: number };
}

export const DEFAULT_DIVERSITY: Required<DiversityOptions> = {
  maxPerCategory: 3,
  maxPerSource: 2,
  window: 12,
};

/**
 * Re-orders a ranked list so one topic cannot own the whole feed.
 *
 * Kept deliberately outside `rankArticles`, and expressed as caps rather than
 * as weights, for two reasons. A cap is arguable — "at most three robotics
 * items in the top twelve" is a rule someone can disagree with and change —
 * whereas a diversity coefficient blended into a score is not inspectable at
 * all. And separating the two keeps "why did this rank here" and "why was this
 * held back" as distinct questions, each with its own answer.
 *
 * Nothing is removed. An item that hits a cap is deferred, annotated with the
 * reason, and appended after the diversified head, so the feed is a reordering
 * and never a hidden filter.
 *
 * Muted items are exempt: they are already demoted by score, and "held back for
 * variety" would be a misleading thing to say about them.
 */
export function diversify(
  ranked: RankedArticle[],
  opts: DiversityOptions = {},
): DiversifiedArticle[] {
  const { maxPerCategory, maxPerSource, window } = { ...DEFAULT_DIVERSITY, ...opts };

  const selected: DiversifiedArticle[] = [];
  const deferred: DiversifiedArticle[] = [];
  const categoryCount = new Map<string, number>();
  const sourceCount = new Map<string, number>();

  for (const item of ranked) {
    // Past the window the rule stops applying; the tail keeps score order.
    if (selected.length >= window) {
      selected.push(item);
      continue;
    }

    const cat = categoryCount.get(item.article.category) ?? 0;
    const src = sourceCount.get(item.article.source_id) ?? 0;
    const overCategory = cat >= maxPerCategory;
    const overSource = src >= maxPerSource;

    if ((overCategory || overSource) && item.factors.stance >= 0) {
      deferred.push({
        ...item,
        heldBack: {
          label: overCategory
            ? `${maxPerCategory} ${humanize(item.article.category)} items already shown`
            : `${maxPerSource} items from ${item.article.source_name} already shown`,
          afterPosition: selected.length + 1,
        },
        reasons: [
          ...item.reasons,
          {
            kind: "diversity",
            label: overCategory
              ? `Held back — ${maxPerCategory} ${humanize(item.article.category)} items already shown`
              : `Held back — ${maxPerSource} items from ${item.article.source_name} already shown`,
            value: 0,
          },
        ],
      });
      continue;
    }

    selected.push(item);
    categoryCount.set(item.article.category, cat + 1);
    sourceCount.set(item.article.source_id, src + 1);
  }

  return [...selected, ...deferred];
}

// ---------------------------------------------------------------------------
// Feed quality
// ---------------------------------------------------------------------------

export interface FeedQuality {
  /** Share of the head whose score is driven by a personal factor. */
  relevance: number;
  /** Share published in the last 24 hours. */
  freshness: number;
  /** Distinct categories over items shown, 0–100. */
  diversity: number;
  /** Mean editorial importance, 0–100. */
  importance: number;
  /** Share carrying an emerging tag or belonging to an event. */
  novelty: number;
  /** How many items the measurement covers. */
  sampleSize: number;
}

/**
 * Measures the head of the feed.
 *
 * Every number is a plain proportion of the items actually shown, so a low
 * score points at something the reader can see rather than at a hidden model.
 */
export function feedQuality(items: RankedArticle[], head = 12): FeedQuality {
  const slice = items.slice(0, head);
  if (!slice.length) {
    return {
      relevance: 0,
      freshness: 0,
      diversity: 0,
      importance: 0,
      novelty: 0,
      sampleSize: 0,
    };
  }

  const pct = (n: number) => Math.round((n / slice.length) * 100);
  const dayAgo = Date.now() - 86400_000;

  const personal = slice.filter(
    (r) => r.factors.affinity > 0 || r.factors.stance > 0 || r.factors.organization > 0,
  ).length;
  const fresh = slice.filter((r) => new Date(r.article.published_at).getTime() >= dayAgo).length;
  const distinctCategories = new Set(slice.map((r) => r.article.category)).size;
  const novel = slice.filter((r) => r.factors.novelty > 0 || r.factors.event > 0).length;

  return {
    relevance: pct(personal),
    freshness: pct(fresh),
    // Against the theoretical maximum for this many slots.
    diversity: Math.round((distinctCategories / Math.min(slice.length, 17)) * 100),
    importance: Math.round(
      slice.reduce((sum, r) => sum + r.article.importance_score, 0) / slice.length,
    ),
    novelty: pct(novel),
    sampleSize: slice.length,
  };
}

/** Declared interest bars, as set by hand in Settings. */
export function interestProfile(
  preferences: UserPreferences,
): Array<{ category: CategoryId; weight: number }> {
  return Object.entries(preferences.interests)
    .map(([category, weight]) => ({ category: category as CategoryId, weight: weight ?? 0 }))
    .filter((entry) => entry.weight > 0)
    .sort((a, b) => b.weight - a.weight);
}
