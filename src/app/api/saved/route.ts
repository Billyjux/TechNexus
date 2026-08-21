import { z } from "zod";

import { handleError, idSchema, ok, parseBody, requireUser } from "@/lib/api";
import { getStore } from "@/lib/db";
import { recordInteraction } from "@/lib/intelligence/record";

export const dynamic = "force-dynamic";

const schema = z.object({
  article_id: idSchema,
  saved: z.boolean(),
  folder: z.string().trim().min(1).max(48).default("UNSORTED"),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(request, schema);
    const store = await getStore();

    if (body.saved) {
      const article = await store.getArticle(body.article_id);
      if (!article) return ok({ saved: false, error: "Article not found" }, { status: 404 });

      await store.saveArticle(user.id, body.article_id, body.folder.toUpperCase());
      // Saving is the strongest personalization signal we collect.
      await recordInteraction(store, user.id, {
      event: "save",
      category: article.category,
      articleId: body.article_id,
    });
    } else {
      await store.unsaveArticle(user.id, body.article_id);
    }

    return ok({ saved: body.saved });
  } catch (err) {
    return handleError(err, "saved");
  }
}
