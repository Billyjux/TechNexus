import { z } from "zod";

import { askCorpus } from "@/lib/ai";
import {
  enforceAiLimit,
  handleError,
  historySchema,
  ok,
  parseBody,
  questionSchema,
  requireUser,
} from "@/lib/api";
import { dominantCategory } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { recordInteraction } from "@/lib/intelligence/record";

/**
 * TECH//AI general intelligence mode — questions across the whole corpus.
 * Retrieval happens server-side, so the answer is grounded in articles the
 * database actually holds.
 */
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const schema = z.object({
  question: questionSchema,
  history: historySchema,
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(request, schema);
    enforceAiLimit(user, "ai-chat");

    const store = await getStore();
    const { answer, sources } = await askCorpus(store, body.question, body.history);

    const conversation = await store.getOrCreateConversation(user.id, null, "TECH//AI");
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

    // One interaction per successful answer — never per message and never per
    // streamed token. Recorded only after `askCorpus` returned, so a failed or
    // rate-limited request cannot manufacture a learning signal.
    //
    // The category comes from the articles retrieval actually grounded the
    // answer in, which is a measurement of what the question was about rather
    // than a guess from its wording. The question text itself is never passed
    // to the interaction: `reading_history` deliberately stores no query
    // strings, and that rule does not change here.
    const category = dominantCategory(sources);
    if (category) {
      await recordInteraction(store, user.id, { event: "ask", category });
    }

    return ok({
      content: answer.content,
      live: answer.live,
      sources: sources.map((a) => ({
        id: a.id,
        title: a.title,
        source_name: a.source_name,
        category: a.category,
        published_at: a.published_at,
        cited: answer.citations.includes(a.id),
      })),
    });
  } catch (err) {
    return handleError(err, "ai/chat");
  }
}
