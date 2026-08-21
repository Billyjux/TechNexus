import { z } from "zod";

import { analyzeThread, getAIProvider, xSignificance } from "@/lib/ai";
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
import { getXProvider } from "@/lib/x";
import { xMeta } from "@/lib/x/normalize";
import { XApiError, XRateLimitError } from "@/lib/x/provider";

/**
 * DOES THIS MATTER? and ANALYZE THREAD.
 *
 * Both load the post server-side from its article id — the client never
 * supplies post text, so prompt context cannot be injected from the browser.
 */
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const schema = z.object({
  article_id: idSchema,
  mode: z.enum(["significance", "thread"]).default("significance"),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const { article_id, mode } = await parseBody(request, schema);
    enforceAiLimit(user, "ai-x");

    const store = await getStore();
    const article = await store.getArticle(article_id);
    if (!article) return fail("Post not found", 404);
    if (article.source_type !== "X") return fail("Not an X post", 400);

    const meta = xMeta(article);
    if (!meta) return fail("Post is missing its X payload", 422);

    if (mode === "significance") {
      const analysis = await xSignificance(store, article);
      await recordInteraction(store, user.id, {
      event: "ask",
      category: article.category,
      articleId: article.id,
    });
      return ok({ mode, analysis, live: getAIProvider().live });
    }

    // Thread mode needs the conversation, which only the X API can supply.
    const provider = getXProvider();
    if (!provider.live) {
      return fail(
        "Thread analysis needs the X API. Set X_BEARER_TOKEN to enable it.",
        503,
      );
    }

    let posts;
    try {
      posts = await provider.getThread(meta.conversation_id, { maxResults: 50 });
    } catch (err) {
      if (err instanceof XRateLimitError) return fail(err.message, 429);
      if (err instanceof XApiError) return fail(err.message, err.status);
      throw err;
    }

    if (posts.length <= 1) {
      return ok({
        mode,
        analysis: null,
        live: getAIProvider().live,
        // Recent search only covers ~7 days; say that rather than implying the
        // thread had no replies.
        note:
          "No further posts are retrievable for this conversation. Recent search only covers the last 7 days, so older threads may return nothing.",
      });
    }

    const analysis = await analyzeThread(
      store,
      meta.author_username,
      meta.conversation_id,
      posts.map((p) => p.text),
    );
    await recordInteraction(store, user.id, {
      event: "ask",
      category: article.category,
      articleId: article.id,
    });

    return ok({ mode, analysis, live: getAIProvider().live, note: null });
  } catch (err) {
    return handleError(err, "ai/x-analyze");
  }
}
