import "server-only";

import { getAIProvider } from "@/lib/ai";
import type { DataStore } from "@/lib/db/store";
import { hasSupabase, hasSupabaseAdmin, hasX } from "@/lib/env";
import type { SystemStatus } from "@/lib/types";
import { getXProvider } from "@/lib/x";

/**
 * Builds the SYSTEM STATUS readout.
 *
 * This reports what is actually configured and reachable rather than showing
 * three green lights unconditionally — a status panel that always says ONLINE
 * is worse than no status panel.
 */
export async function getSystemStatus(store: DataStore): Promise<SystemStatus> {
  const [sources, total, dbHealthy] = await Promise.all([
    store.listSources().catch(() => []),
    store.totalArticles().catch(() => 0),
    store.healthy().catch(() => false),
  ]);

  const feeds = sources.filter((s) => s.source_type !== "X");
  const xAccounts = sources.filter((s) => s.source_type === "X");
  const enabled = feeds.filter((s) => s.enabled);
  const online = enabled.filter((s) => s.status === "ONLINE");
  const synced = sources
    .map((s) => s.last_synced)
    .filter((t): t is string => Boolean(t))
    .sort();
  const lastSync = synced.length ? synced[synced.length - 1] : null;

  const provider = getAIProvider();

  return {
    news_engine: {
      // Never synced yet is a valid, non-failed state — say so precisely.
      online: enabled.length > 0 && (lastSync === null || online.length > 0),
      detail: lastSync
        ? `${online.length}/${enabled.length} FEEDS · ${total} ARTICLES`
        : `${enabled.length} FEEDS · AWAITING FIRST SYNC`,
    },
    ai_engine: {
      online: provider.live,
      detail: provider.live ? provider.model.toUpperCase() : "HEURISTIC MODE",
    },
    x_engine: xEngineStatus(xAccounts),
    database: {
      online: dbHealthy,
      detail: !hasSupabase
        ? "LOCAL STORE"
        : dbHealthy
          ? hasSupabaseAdmin
            ? "SUPABASE RW"
            : "SUPABASE RO"
          : "UNREACHABLE",
    },
    sync: {
      last_sync: lastSync,
      sources_online: online.length,
      sources_total: enabled.length,
    },
  };
}

/**
 * X subsystem state. `configured: false` is a distinct, honest state — not an
 * outage — and the UI renders it as NOT CONFIGURED with a link to set it up.
 */
function xEngineStatus(accounts: Awaited<ReturnType<DataStore["listSources"]>>) {
  if (!hasX) {
    return {
      configured: false,
      online: false,
      detail: "NO X_BEARER_TOKEN",
      accounts: accounts.length,
    };
  }

  const enabled = accounts.filter((a) => a.enabled);
  const limited = enabled.filter((a) => a.status === "RATE_LIMITED");
  const failing = enabled.filter((a) => a.status === "OFFLINE");
  const rateLimit = getXProvider().rateLimitState();

  if (!enabled.length) {
    return {
      configured: true,
      online: true,
      detail: "NO ACCOUNTS ON WATCHLIST",
      accounts: 0,
    };
  }
  if (limited.length) {
    return {
      configured: true,
      online: false,
      detail: `RATE LIMITED · ${limited.length}/${enabled.length} ACCOUNTS`,
      accounts: enabled.length,
    };
  }

  const remaining = rateLimit?.remaining;
  return {
    configured: true,
    online: failing.length < enabled.length,
    detail:
      typeof remaining === "number"
        ? `${enabled.length} ACCOUNTS · ${remaining} REQ LEFT`
        : `${enabled.length} ACCOUNTS MONITORED`,
    accounts: enabled.length,
  };
}
