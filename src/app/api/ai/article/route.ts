import { z } from "zod";

import { askAboutArticle } from "@/lib/ai";
import {
  enforceAiLimit,
  fail,
  handleError,
  historySchema,
  idSchema,
  ok,
  parseBody,
  questionSchema,
  requireUser,
} from "@/lib/api";
import { getStore } from "@/lib/db";
import { recordInteraction } from "@/lib/intelligence/record";

/**
 * ASK TECH//AI about one article.
 *
 * The article body is loaded server-side and used as the context — the client
 * sends only an id and a question, so it can never inject its own "article
 * content" into the prompt.
 */
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const schema = z.object({
  article_id: idSchema,
  question: questionSchema,
  history: historySchema,
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(request, schema);
    enforceAiLimit(user, "ai-article");

    const store = await getStore();
    const article = await store.getArticle(body.article_id);
    if (!article) return fail("Article not found", 404);

    const answer = await askAboutArticle(article, body.question, body.history);

    // Persist the exchange so the thread survives a reload.
    const conversation = await store.getOrCreateConversation(
      user.id,
      article.id,
      article.title.slice(0, 120),
    );
    await store.addMessage({
      conversation_id: conversation.id,
      role: "user",
      content: body.question,
      citations: [],
      tokens: 0,
    });
    await store.addMessage({
      conversation_id: conversation.id,
      role: "assistant",
      content: answer.content,
      citations: answer.citations,
      tokens: answer.tokens,
    });
    await recordInteraction(store, user.id, {
      event: "ask",
      category: article.category,
      articleId: article.id,
    });

    return ok({
      content: answer.content,
      citations: answer.citations,
      live: answer.live,
    });
  } catch (err) {
    return handleError(err, "ai/article");
  }
}
