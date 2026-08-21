import { NextResponse } from "next/server";

import { fail, handleError, ok, requireUser } from "@/lib/api";
import { getBackgroundStore, getStore } from "@/lib/db";
import { INGEST_SECRET } from "@/lib/env";
import { runIngestion } from "@/lib/ingest";
import type { SourceType } from "@/lib/types";

/**
 * Feed ingestion endpoint.
 *
 * Two callers:
 *  - The SYNC button in the top bar (authenticated user session).
 *  - A scheduler (Vercel Cron / GitHub Action) presenting INGEST_SECRET as a
 *    bearer token, which bypasses the session requirement.
 *
 * Ingestion touches the network for ~35 origins, so it runs on the Node runtime
 * with an extended budget rather than the edge.
 */
export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

/** Serializes runs so a double-click cannot start two concurrent passes. */
const globalRef = globalThis as unknown as { __technexus_ingesting?: Promise<unknown> | null };

function isScheduler(request: Request): boolean {
  if (!INGEST_SECRET) return false;
  const header = request.headers.get("authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "");
  // Constant-time-ish comparison; secrets here are short and low-risk.
  return token.length === INGEST_SECRET.length && token === INGEST_SECRET;
}

export async function POST(request: Request) {
  try {
    const scheduled = isScheduler(request);
    if (!scheduled) await requireUser();

    if (globalRef.__technexus_ingesting) {
      return fail("A sync is already running", 409);
    }

    const url = new URL(request.url);
    const sourceParam = url.searchParams.get("source");
    const sourceIds = sourceParam
      ? sourceParam.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 40)
      : undefined;

    // ?type=X syncs only the watchlist; ?type=RSS,WEBSITE only the feeds.
    const typeParam = url.searchParams.get("type");
    const types = typeParam
      ? (typeParam
          .split(",")
          .map((t) => t.trim().toUpperCase())
          .filter((t): t is SourceType =>
            (["RSS", "WEBSITE", "X", "ARXIV", "API"] as const).includes(t as SourceType),
          ))
      : undefined;

    const store = scheduled ? getBackgroundStore() : await getStore();

    const run = runIngestion(store, {
      ...(sourceIds ? { sourceIds } : {}),
      ...(types?.length ? { types } : {}),
    });
    globalRef.__technexus_ingesting = run;
    try {
      const report = await run;
      return ok(report);
    } finally {
      globalRef.__technexus_ingesting = null;
    }
  } catch (err) {
    return handleError(err, "ingest");
  }
}

/** GET is accepted so cron providers that only issue GET still work. */
export async function GET(request: Request) {
  if (!isScheduler(request)) {
    return NextResponse.json(
      { error: "Use POST, or present INGEST_SECRET as a bearer token" },
      { status: 405 },
    );
  }
  return POST(request);
}
