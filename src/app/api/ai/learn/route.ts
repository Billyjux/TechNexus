import { z } from "zod";

import { getAIProvider, learningGuide } from "@/lib/ai";
import {
  enforceAiLimit,
  fail,
  handleError,
  idSchema,
  ok,
  parseBody,
  requireUser,
} from "@/lib/api";
import { getStore } from "@/lib/db";
import { recordInteraction } from "@/lib/intelligence/record";

/**
 * LEARNING MODE. The guide is memoized per article, so clicking LEARN THIS
 * twice costs one generation.
 */
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const schema = z.object({ article_id: idSchema });

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const { article_id } = await parseBody(request, schema);
    enforceAiLimit(user, "ai-learn");

    const store = await getStore();
    const article = await store.getArticle(article_id);
    if (!article) return fail("Article not found", 404);

    const guide = await learningGuide(store, article);
    await recordInteraction(store, user.id, {
      event: "learn",
      category: article.category,
      articleId: article.id,
    });

    return ok({ guide, live: getAIProvider().live });
  } catch (err) {
    return handleError(err, "ai/learn");
  }
}
