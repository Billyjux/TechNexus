import { z } from "zod";

import { handleError, ok, parseBody, requireUser } from "@/lib/api";
import { CATEGORY_IDS } from "@/lib/categories";
import { getStore } from "@/lib/db";
import type { CategoryId } from "@/lib/types";

export const dynamic = "force-dynamic";

const schema = z.object({
  // A partial map is expected, so keys are validated as free strings here and
  // filtered against the category registry below — an enum-keyed z.record()
  // would demand every category be present.
  interests: z.record(z.string().max(40), z.number().min(0).max(10)).optional(),
  notification_categories: z.array(z.string().max(40)).max(20).optional(),
  daily_brief_enabled: z.boolean().optional(),
  weekly_report_enabled: z.boolean().optional(),
  display_name: z.string().trim().max(60).nullable().optional(),
});

const KNOWN_CATEGORIES = new Set<string>(CATEGORY_IDS);

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(request, schema);

    // Drop unknown keys rather than rejecting the request — a stale client
    // sending a retired category should not fail the whole save.
    const patch = { ...body } as Record<string, unknown>;
    if (body.interests) {
      const interests: Partial<Record<CategoryId, number>> = {};
      for (const [key, value] of Object.entries(body.interests)) {
        if (KNOWN_CATEGORIES.has(key)) interests[key as CategoryId] = Math.round(value);
      }
      patch.interests = interests;
    }
    if (body.notification_categories) {
      patch.notification_categories = body.notification_categories.filter((c) =>
        KNOWN_CATEGORIES.has(c),
      );
    }

    const store = await getStore();
    const preferences = await store.savePreferences(user.id, patch);
    return ok({ preferences });
  } catch (err) {
    return handleError(err, "preferences");
  }
}
