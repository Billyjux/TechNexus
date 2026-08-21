import "server-only";

import type { DataStore } from "@/lib/db/store";
import { tagFirstSeenToEmerging } from "@/lib/intelligence/technology";
import type { Article, TechEvent, TechnologySignal } from "@/lib/types";
import { isoDaysAgo } from "@/lib/utils";

import type { RankingContext } from "./ranking";

/**
 * Assembles the FOR YOU ranking context.
 *
 * Exists so the dashboard rail and the feed's FOR YOU mode rank against
 * identical inputs. Two call sites building this by hand is how the two
 * surfaces would silently start disagreeing about what a user's feed is.
 */

/** How far back FOR YOU considers. */
export const FOR_YOU_WINDOW_DAYS = 5;

/**
 * Hard ceiling on articles pulled into the ranker.
 *
 * The dashboard previously read the 21-day window capped at 400 and then
 * filtered it to 5 days. With 465 articles inside those 5 days, 65 of them
 * were structurally invisible to ranking — and being the oldest of the window,
 * they were dropped silently and consistently. The read is now scoped to the
 * window it actually ranks, with headroom, and `truncated` reports when even
 * this is not enough rather than letting the shortfall go unnoticed again.
 */
export const FOR_YOU_MAX_ARTICLES = 1500;

/** A tag counts as emerging if it first appeared inside this window. */
const EMERGING_WINDOW_DAYS = 10;

export interface ForYouInputs {
  articles: Article[];
  context: RankingContext;
  /** True if the corpus window exceeded the read cap. */
  truncated: boolean;
  /** Articles the ranker actually considered. */
  considered: number;
}

export async function buildForYouContext(
  store: DataStore,
  userId: string,
  opts: { windowDays?: number } = {},
): Promise<ForYouInputs> {
  const windowDays = opts.windowDays ?? FOR_YOU_WINDOW_DAYS;
  const since = isoDaysAgo(windowDays);

  const [articles, preferences, affinity, stances, savedIds, readIds, events, signals, firstSeen] =
    await Promise.all([
      store.recentArticles(since, FOR_YOU_MAX_ARTICLES),
      store.getPreferences(userId),
      store.listAffinity(userId, 200),
      store.listStances(userId),
      store.savedIds(userId),
      store.readIds(userId),
      // Small tables: every event, and the materialized signal snapshot. Both
      // are passed as plain data so `rankArticles` stays a pure function.
      store.listTechEvents({ limit: 200 }),
      store.listSignals(60),
      store.tagFirstSeen(),
    ]);

  const eventsById = new Map<string, TechEvent>(events.items.map((e) => [e.id, e]));
  const signalByTag = new Map<string, TechnologySignal>(signals.map((s) => [s.topic, s]));
  const emergingTags = tagFirstSeenToEmerging(firstSeen, isoDaysAgo(EMERGING_WINDOW_DAYS));

  return {
    articles,
    considered: articles.length,
    truncated: articles.length >= FOR_YOU_MAX_ARTICLES,
    context: {
      preferences,
      affinity,
      stances,
      savedIds,
      readIds,
      events: eventsById,
      signals: signalByTag,
      emergingTags,
    },
  };
}
