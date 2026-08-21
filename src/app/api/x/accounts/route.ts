import { z } from "zod";

import { fail, handleError, idSchema, ok, parseBody, requireUser } from "@/lib/api";
import { CATEGORY_IDS } from "@/lib/categories";
import { getStore } from "@/lib/db";
import type { CategoryId, Source } from "@/lib/types";
import { getXProvider } from "@/lib/x";
import { XApiError, XNotConfiguredError, XRateLimitError } from "@/lib/x/provider";
import { isValidUsername, normalizeUsername, xSourceId } from "@/lib/x/watchlist";

/**
 * X//WATCHLIST management.
 *
 * Adding an account always resolves the handle through the X API first. A
 * username in a config file proves nothing — handles get renamed, released and
 * re-registered — so the numeric `x_user_id` returned by the API is what gets
 * stored and what the timeline sync uses.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const addSchema = z.object({
  username: z.string().trim().min(1).max(80),
  category: z.enum(CATEGORY_IDS as [CategoryId, ...CategoryId[]]).default("ROBOTICS"),
  priority: z.boolean().default(false),
});

const patchSchema = z.object({
  source_id: idSchema,
  enabled: z.boolean().optional(),
  priority: z.boolean().optional(),
  category: z.enum(CATEGORY_IDS as [CategoryId, ...CategoryId[]]).optional(),
});

const deleteSchema = z.object({ source_id: idSchema });

function xError(err: unknown) {
  if (err instanceof XNotConfiguredError) return fail(err.message, 503);
  if (err instanceof XRateLimitError) return fail(err.message, 429);
  if (err instanceof XApiError) return fail(err.message, err.status);
  return null;
}

export async function GET() {
  try {
    await requireUser();
    const store = await getStore();
    const accounts = await store.listXAccounts();
    const provider = getXProvider();
    return ok({
      accounts,
      configured: provider.live,
      rate_limit: provider.rateLimitState(),
    });
  } catch (err) {
    return handleError(err, "x/accounts:get");
  }
}

export async function POST(request: Request) {
  try {
    await requireUser();
    const body = await parseBody(request, addSchema);

    const username = normalizeUsername(body.username);
    if (!isValidUsername(username)) {
      return fail("Not a valid X username (letters, numbers and underscore, max 15)", 422);
    }

    const provider = getXProvider();
    const store = await getStore();

    const id = xSourceId(username);
    if (await store.getSource(id)) {
      return fail(`@${username} is already on the watchlist`, 409);
    }

    let user;
    try {
      user = await provider.getUser(username);
    } catch (err) {
      const mapped = xError(err);
      if (mapped) return mapped;
      throw err;
    }

    if (!user) {
      return fail(
        `@${username} was not found on X. The account may not exist, or may be suspended.`,
        404,
      );
    }

    const source: Source = {
      id,
      name: `@${user.username}`,
      url: user.profile_url,
      rss_url: null,
      source_type: "X",
      category: body.category,
      // Short mark for the dense source rows; the UI shows the handle in full.
      logo: user.username.slice(0, 4).toUpperCase(),
      enabled: true,
      last_synced: null,
      status: "IDLE",
      last_error: null,
      article_count: 0,
      // Verified accounts get a mild credibility weight; priority is explicit.
      weight: user.verified ? 0.82 : 0.72,
      priority: body.priority,
      x_user_id: user.id,
      x_username: user.username,
      x_display_name: user.name,
      x_profile_url: user.profile_url,
      x_verified: user.verified,
    };

    const created = await store.upsertSource(source);
    return ok({ account: created, resolved: user });
  } catch (err) {
    return handleError(err, "x/accounts:post");
  }
}

export async function PATCH(request: Request) {
  try {
    await requireUser();
    const { source_id, ...patch } = await parseBody(request, patchSchema);

    const store = await getStore();
    const source = await store.getSource(source_id);
    if (!source) return fail("Account not found", 404);
    if (source.source_type !== "X") return fail("Not an X account", 400);

    const updated = await store.updateSource(source_id, patch);
    return ok({ account: updated });
  } catch (err) {
    return handleError(err, "x/accounts:patch");
  }
}

export async function DELETE(request: Request) {
  try {
    await requireUser();
    const { source_id } = await parseBody(request, deleteSchema);

    const store = await getStore();
    const source = await store.getSource(source_id);
    if (!source) return fail("Account not found", 404);
    if (source.source_type !== "X") return fail("Not an X account", 400);

    await store.removeSource(source_id);
    return ok({ removed: source_id });
  } catch (err) {
    return handleError(err, "x/accounts:delete");
  }
}
