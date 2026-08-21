import { z } from "zod";

import { handleError, idSchema, ok, parseBody, requireUser } from "@/lib/api";
import { getStore } from "@/lib/db";

/**
 * Enable/disable a feed. Writing to the shared `sources` table needs the
 * service-role client, so on a read-only Supabase deployment this surfaces a
 * clear error instead of silently doing nothing.
 */
export const dynamic = "force-dynamic";

const schema = z.object({
  source_id: idSchema,
  enabled: z.boolean(),
});

export async function POST(request: Request) {
  try {
    await requireUser();
    const { source_id, enabled } = await parseBody(request, schema);

    const store = await getStore();
    const source = await store.getSource(source_id);
    if (!source) return ok({ error: "Source not found" }, { status: 404 });

    await store.setSourceEnabled(source_id, enabled);
    return ok({ source_id, enabled });
  } catch (err) {
    return handleError(err, "sources");
  }
}
