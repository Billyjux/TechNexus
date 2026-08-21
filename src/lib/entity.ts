import "server-only";

import type { DataStore } from "@/lib/db/store";
import type {
  Article,
  EntityProfile,
  TechnologySignal,
  TopicVelocityPoint,
} from "@/lib/types";

/**
 * Loads everything an entity page renders, in one place.
 *
 * Shared by `/technology/[tag]` and `/organization/[tag]` so the two cannot
 * drift into showing different numbers for the same tag.
 */
export const ENTITY_WINDOW_DAYS = 14;

export interface EntityPageData {
  profile: EntityProfile;
  articles: Article[];
  velocity: TopicVelocityPoint[];
  signal: TechnologySignal | null;
}

export async function loadEntity(
  store: DataStore,
  tag: string,
): Promise<EntityPageData | null> {
  const profile = await store.entityProfile(tag, { relatedLimit: 10, articleLimit: 8 });
  if (!profile) return null;

  const [velocity, signals] = await Promise.all([
    // limitTags is generous because the series must include this tag even when
    // it is not among the corpus's most-covered topics.
    store.topicVelocity({ days: ENTITY_WINDOW_DAYS, bucket: "day", limitTags: 60 }),
    store.listSignals(60),
  ]);

  // Articles are resolved from the ids the profile already ranked, so the page
  // and the profile cannot disagree about which are the important ones. One
  // batched read rather than one query per id — the ordering the profile chose
  // is preserved by `getArticles`.
  const articles = await store.getArticles(profile.top_article_ids);

  return {
    profile,
    articles,
    velocity,
    signal: signals.find((s) => s.topic === tag) ?? null,
  };
}
