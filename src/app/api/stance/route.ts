import { z } from "zod";

import { handleError, ok, parseBody, requireUser } from "@/lib/api";
import { categoryFromSlug, isCategoryId } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { isKnownTag } from "@/lib/ingest/classify";
import type { TopicStance } from "@/lib/types";

/**
 * Declared topic stance: FOLLOW / NOT INTERESTED / clear.
 *
 * The topic is resolved against the known taxonomy server-side rather than
 * taken as given. It becomes a primary-key component in a per-user table, so an
 * unrecognised value is rejected instead of quietly creating a row nothing can
 * ever read back or clear.
 *
 * This records a declaration, not an interaction: no reading_history row is
 * written and no affinity refresh is triggered. Following something is a
 * statement about what you want, and counting it as evidence of what you
 * already engage with is exactly the conflation the two-column design avoids.
 */
export const dynamic = "force-dynamic";

const schema = z.object({
  kind: z.enum(["category", "tag"]),
  /** A category id, a category slug, or a known technology tag. */
  topic: z.string().trim().min(1).max(64),
  /** null clears the declaration and lets the learned score stand alone. */
  stance: z.enum(["followed", "muted"]).nullable(),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(request, schema);
    const store = await getStore();

    let topic: string | null = null;
    if (body.kind === "category") {
      // Accept either form; the tile links use slugs and the ranker keys on ids.
      const upper = body.topic.toUpperCase().replace(/-/g, "_");
      topic = isCategoryId(upper) ? upper : categoryFromSlug(body.topic);
    } else {
      const upper = body.topic.toUpperCase();
      topic = isKnownTag(upper) ? upper : null;
    }

    if (!topic) return ok({ applied: false, reason: "unknown topic" }, { status: 422 });

    await store.setStance(user.id, body.kind, topic, body.stance as TopicStance | null);
    return ok({ applied: true, kind: body.kind, topic, stance: body.stance });
  } catch (err) {
    return handleError(err, "stance");
  }
}
