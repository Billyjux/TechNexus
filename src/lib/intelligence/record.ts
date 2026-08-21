import "server-only";

import type { DataStore } from "@/lib/db/store";
import type { CategoryId, InteractionKind } from "@/lib/types";
import { isoDaysAgo } from "@/lib/utils";

import { AFFINITY_WINDOW_DAYS, affinityRows, computeAffinity } from "./affinity";

/**
 * Records an interaction and refreshes the learned affinity profile.
 *
 * Recomputed on write rather than on read. One user's history is small
 * (hundreds of rows), so this costs little here, and it keeps every page render
 * free of a history scan. The alternative — recomputing per request — is what
 * the dashboard used to do, and it capped affinity at whatever articles were
 * inside the corpus window.
 *
 * Affinity refresh is best-effort: if it fails, the interaction is still
 * recorded and the next one will pick the profile back up. Losing a profile
 * refresh must never cost the user the action they actually took.
 */
export async function recordInteraction(
  store: DataStore,
  userId: string,
  input: {
    event: InteractionKind;
    category: CategoryId;
    articleId?: string | null;
    subject?: string | null;
  },
): Promise<void> {
  await store.recordEvent(
    userId,
    input.articleId ?? null,
    input.category,
    input.event,
    input.subject ?? null,
  );

  try {
    await refreshAffinity(store, userId);
  } catch (err) {
    console.error("[affinity] refresh failed", err);
  }
}

/**
 * Recomputes and stores the affinity profile from interaction history.
 *
 * Articles are loaded only to resolve tag-level detail. Category affinity comes
 * from `reading_history.category`, which is recorded at interaction time and
 * therefore survives the article being purged from the corpus.
 */
export async function refreshAffinity(store: DataStore, userId: string): Promise<void> {
  const events = await store.listEvents(userId, 1000);
  if (!events.length) {
    await store.replaceAffinity(userId, []);
    return;
  }

  // Best-effort tag resolution over the window affinity actually counts.
  const recent = await store
    .recentArticles(isoDaysAgo(AFFINITY_WINDOW_DAYS), 1000)
    .catch(() => []);
  const articles = new Map(recent.map((article) => [article.id, article]));

  const result = computeAffinity({ events, articles });
  await store.replaceAffinity(userId, affinityRows(result));
}
