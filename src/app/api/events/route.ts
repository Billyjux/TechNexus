import { z } from "zod";

import { handleError, idSchema, ok, parseBody, requireUser } from "@/lib/api";
import {
  CATEGORY_IDS,
  categoryFromArxiv,
  categoryFromSlug,
  dominantCategory,
  inferCategories,
  isCategoryId,
} from "@/lib/categories";
import { getStore } from "@/lib/db";
import { recordInteraction } from "@/lib/intelligence/record";
import { resolveEntity } from "@/lib/search";
import type { DataStore } from "@/lib/db/store";
import type { CategoryId } from "@/lib/types";

/**
 * Interaction sink for the personalization engine.
 *
 * Four shapes, because the interest signals worth learning from are not all
 * article-scoped. In every case the *category* is resolved server-side from
 * data the server already holds — never taken from the request — so a client
 * cannot inflate its own profile in a category it never engaged with.
 *
 * Search deliberately does NOT store the query. The categories a query matched
 * are the only part the affinity model needs; retaining the text itself would
 * be personal profiling the feature does not require.
 */
export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("event", [
  z.object({
    event: z.enum(["read", "ask", "save", "learn", "project"]),
    article_id: idSchema,
  }),
  z.object({
    event: z.literal("topic"),
    /**
     * A category slug ("physical-ai"), a knowledge-graph node id, a known
     * technology or organisation tag ("NVIDIA"), or an event id.
     *
     * All four are deliberate navigations to a subject, which is exactly what
     * `topic` has always meant. Widening what the identifier may name avoids a
     * new enum value — and therefore a migration — for a signal the existing
     * vocabulary already expresses.
     */
    topic: z.string().trim().min(1).max(64),
    category: z.enum(CATEGORY_IDS as [CategoryId, ...CategoryId[]]).optional(),
  }),
  z.object({
    event: z.literal("paper"),
    paper_id: idSchema,
  }),
  z.object({
    event: z.literal("search"),
    /** Used only to derive categories; never stored. */
    query: z.string().trim().min(2).max(200),
  }),
]);

/**
 * Resolves the category behind a topic identifier.
 *
 * Four shapes reach this, in increasing cost order:
 *
 *   1. a category slug        — the taxonomy answers directly
 *   2. an explicit category   — accepted only if it is a real category id
 *   3. an event id            — the event carries its own category
 *   4. a known tag            — the category its articles mostly fall into
 *
 * The tag case is the reason this exists: entity pages are the discovery
 * surface added in Phase 8, and until now visiting one taught the
 * personalization model nothing. A tag has no intrinsic category, so the
 * corpus is asked which category it predominantly appears in — a measurement,
 * not a guess. An unrecognised identifier is a no-op.
 */
async function resolveTopicCategory(
  store: DataStore,
  topic: string,
  declared?: string,
): Promise<CategoryId | null> {
  const fromSlug = categoryFromSlug(topic);
  if (fromSlug) return fromSlug;

  if (declared && isCategoryId(declared)) return declared;

  if (topic.startsWith("evt_")) {
    const event = await store.getTechEvent(topic);
    return event ? event.category : null;
  }

  const entity = resolveEntity(topic);
  if (!entity) return null;

  const tagged = await store.listArticles({ tag: entity.tag, limit: 25, rank: "signal" });
  return dominantCategory(tagged.items);
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(request, schema);
    const store = await getStore();

    switch (body.event) {
      case "topic": {
        // The category is always resolved server-side from data the server
        // already holds — never taken from the request — so a client cannot
        // inflate its profile in a category it never engaged with.
        const category = await resolveTopicCategory(store, body.topic, body.category);
        if (!category) return ok({ recorded: false, reason: "unknown topic" });

        await recordInteraction(store, user.id, {
          event: "topic",
          category,
          subject: body.topic,
        });
        return ok({ recorded: true, category });
      }

      case "paper": {
        const paper = await store.getPaper(body.paper_id);
        if (!paper) return ok({ recorded: false, reason: "unknown paper" });

        await recordInteraction(store, user.id, {
          event: "paper",
          category: categoryFromArxiv(paper.primary_category),
          subject: paper.id,
        });
        return ok({ recorded: true });
      }

      case "search": {
        const categories = inferCategories(body.query, 2);
        if (!categories.length) return ok({ recorded: false, reason: "no category matched" });

        // One event per matched category. The query text is discarded here and
        // never reaches the store.
        for (const category of categories) {
          await recordInteraction(store, user.id, { event: "search", category });
        }
        return ok({ recorded: true, categories });
      }

      default: {
        const article = await store.getArticle(body.article_id);
        if (!article) return ok({ recorded: false, reason: "unknown article" });

        await recordInteraction(store, user.id, {
          event: body.event,
          category: article.category,
          articleId: article.id,
        });
        return ok({ recorded: true });
      }
    }
  } catch (err) {
    return handleError(err, "events");
  }
}
