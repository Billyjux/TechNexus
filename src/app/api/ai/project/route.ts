import { z } from "zod";

import { getAIProvider, projectBlueprint } from "@/lib/ai";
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
 * TURN INTO PROJECT.
 *
 * `commit: false` previews the blueprint; `commit: true` writes it into
 * PROJECTS. Generation is memoized, so previewing and then committing costs a
 * single AI call.
 */
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const schema = z.object({
  article_id: idSchema,
  commit: z.boolean().default(false),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const { article_id, commit } = await parseBody(request, schema);
    enforceAiLimit(user, "ai-project");

    const store = await getStore();
    const article = await store.getArticle(article_id);
    if (!article) return fail("Article not found", 404);

    const blueprint = await projectBlueprint(store, article);

    if (!commit) {
      return ok({ blueprint, live: getAIProvider().live, project: null });
    }

    const project = await store.createProject(user.id, blueprint, {
      id: article.id,
      title: article.title,
    });
    await recordInteraction(store, user.id, {
      event: "project",
      category: article.category,
      articleId: article.id,
    });

    return ok({ blueprint, live: getAIProvider().live, project });
  } catch (err) {
    return handleError(err, "ai/project");
  }
}
