import { Newspaper } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/layout/page-header";
import { SourceRow } from "@/components/sources/source-row";
import { Chip, Panel, PanelHead, StatusDot, accentStyle } from "@/components/ui/primitives";
import { SourceBadge } from "@/components/ui/source-badge";
import { getStore } from "@/lib/db";
import { hasSupabaseAdmin, hasSupabase, hasX } from "@/lib/env";
import { getXProvider } from "@/lib/x";
import { formatClock, relativeAge } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sources" };

/**
 * SOURCE HEALTH MONITOR. Shows exactly what the ingestion engine sees: last
 * sync, article count, feed status and the verbatim error for anything failing.
 */
export default async function SourcesPage() {
  const store = await getStore();
  const all = await store.listSources();

  // X accounts get their own health section — different failure modes (quota,
  // suspension) and a different remedy than a dead RSS endpoint.
  const xAccounts = all.filter((s) => s.source_type === "X");
  const sources = all.filter((s) => s.source_type !== "X");
  const rateLimit = getXProvider().rateLimitState();

  const enabled = sources.filter((s) => s.enabled);
  const online = enabled.filter((s) => s.status === "ONLINE");
  const degraded = enabled.filter((s) => s.status === "DEGRADED");
  const offline = enabled.filter((s) => s.status === "OFFLINE");
  const idle = enabled.filter((s) => s.status === "IDLE");
  const disabled = sources.filter((s) => !s.enabled);

  const lastSync = sources
    .map((s) => s.last_synced)
    .filter((t): t is string => Boolean(t))
    .sort()
    .at(-1);

  const totalArticles = sources.reduce((sum, s) => sum + s.article_count, 0);

  // Failing feeds first — this page exists to surface problems.
  const ordered = [...sources].sort((a, b) => {
    const rank = (s: typeof a) =>
      !s.enabled ? 4 : s.status === "OFFLINE" ? 0 : s.status === "DEGRADED" ? 1 : s.status === "IDLE" ? 2 : 3;
    return rank(a) - rank(b) || a.name.localeCompare(b.name);
  });

  return (
    <>
      <PageHeader
        title="SOURCE STATUS"
        subtitle="RSS INGESTION HEALTH MONITOR"
        meta={
          <>
            <Chip accent="var(--color-neon)">{online.length} ONLINE</Chip>
            {degraded.length ? <Chip accent="var(--color-amber)">{degraded.length} DEGRADED</Chip> : null}
            {offline.length ? <Chip accent="var(--color-danger)">{offline.length} OFFLINE</Chip> : null}
            {idle.length ? <Chip accent="var(--color-text-dim)">{idle.length} NOT SYNCED</Chip> : null}
            {disabled.length ? <Chip accent="var(--color-text-dim)">{disabled.length} DISABLED</Chip> : null}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-px border-y border-[var(--color-line)] bg-[var(--color-line)] lg:grid-cols-4">
        <Stat label="TOTAL SOURCES" value={String(sources.length)} accent="var(--color-cyan)" />
        <Stat label="ARTICLES INGESTED" value={String(totalArticles)} accent="var(--color-neon)" />
        <Stat
          label="LAST SYNC"
          value={lastSync ? formatClock(lastSync) : "--:--"}
          detail={lastSync ? `${relativeAge(lastSync)} AGO` : "NEVER SYNCED"}
          accent="var(--color-amber)"
        />
        <Stat
          label="WRITE ACCESS"
          value={!hasSupabase ? "LOCAL" : hasSupabaseAdmin ? "FULL" : "READ ONLY"}
          detail={
            !hasSupabase
              ? "IN-PROCESS STORE"
              : hasSupabaseAdmin
                ? "SERVICE ROLE PRESENT"
                : "SET SUPABASE_SERVICE_ROLE_KEY"
          }
          accent="var(--color-violet)"
        />
      </div>

      <div className="p-3 sm:p-4">
        <Panel accent="var(--color-cyan)">
          <PanelHead
            title="FEED REGISTRY"
            icon={<Newspaper size={12} />}
            meta={`${sources.length} SOURCES`}
          />
          {ordered.map((source) => (
            <SourceRow key={source.id} source={source} />
          ))}
        </Panel>

        <Panel accent="var(--color-magenta)" className="mt-3">
          <PanelHead
            title="X//SOURCE HEALTH"
            meta={
              !hasX
                ? "○ NOT CONFIGURED"
                : rateLimit?.remaining != null
                  ? `${rateLimit.remaining} REQUESTS LEFT IN WINDOW`
                  : `${xAccounts.length} ACCOUNTS`
            }
            actions={
              <Link href="/x" className="tn-btn !py-0.5">
                WATCHLIST
              </Link>
            }
          />

          {!hasX ? (
            <p className="tn-meta px-3 py-4">
              X intelligence is not configured. Set{" "}
              <span className="text-[var(--color-text)]">X_BEARER_TOKEN</span> to monitor accounts.
              Feed ingestion above is unaffected.
            </p>
          ) : xAccounts.length === 0 ? (
            <p className="tn-meta px-3 py-4">
              No accounts on the watchlist yet. Add one from the X//WATCHLIST page.
            </p>
          ) : (
            xAccounts.map((account) => {
              const tone = !account.enabled
                ? "idle"
                : account.status === "ONLINE"
                  ? "online"
                  : account.status === "RATE_LIMITED" || account.status === "DEGRADED"
                    ? "degraded"
                    : account.status === "OFFLINE"
                      ? "offline"
                      : "idle";
              return (
                <div
                  key={account.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                  style={accentStyle(account.category)}
                >
                  <SourceBadge type="X" />
                  <StatusDot tone={tone} live={tone === "online"} />
                  <Link
                    href={`/x/${account.x_username}`}
                    className="min-w-0 flex-1 truncate text-[13px] text-[var(--color-text)] hover:text-[var(--color-magenta)]"
                  >
                    @{account.x_username}
                  </Link>
                  <span className="tn-label">
                    {account.enabled ? account.status.replace(/_/g, " ") : "DISABLED"}
                  </span>
                  <span className="tn-num text-[11px] text-[var(--color-text-dim)]">
                    {account.article_count} POSTS
                  </span>
                  <span className="tn-meta !text-[10px]">
                    {account.last_synced
                      ? `LAST SYNC ${relativeAge(account.last_synced)} AGO`
                      : "NEVER SYNCED"}
                  </span>
                  {account.last_error ? (
                    <span className="tn-meta w-full !text-[var(--color-danger)]">
                      {account.last_error}
                    </span>
                  ) : null}
                </div>
              );
            })
          )}
        </Panel>

        <Panel accent="var(--color-teal)" className="mt-3">
          <PanelHead title="HOW TO ADD A SOURCE" meta="DEVELOPER NOTE" />
          <div className="tn-prose p-3">
            <p>
              Sources are declared in <code>src/lib/sources.ts</code>. Add an entry with an{" "}
              <code>id</code>, <code>name</code>, <code>url</code>, <code>rss_url</code>,{" "}
              <code>category</code>, <code>logo</code> and <code>weight</code>, then restart. The
              seed registry is upserted on the next ingestion run without overwriting anything you
              have changed here.
            </p>
            <p>
              Run <code>npm run verify:feeds</code> to check every endpoint before committing.
              Feeds behind bot protection return 403 to non-browser clients; those are shipped
              disabled rather than deleted so they stay visible on this page.
            </p>
          </div>
        </Panel>
      </div>
    </>
  );
}

function Stat({
  label,
  value,
  detail,
  accent,
}: {
  label: string;
  value: string;
  detail?: string;
  accent: string;
}) {
  return (
    <div className="bg-[var(--color-abyss)] px-3 py-2.5" style={{ ["--accent" as string]: accent }}>
      <div className="flex items-center gap-2">
        <StatusDot tone="online" />
        <span className="tn-label">{label}</span>
      </div>
      <p className="tn-num mt-1.5 text-[19px] font-semibold leading-none" style={{ color: accent }}>
        {value}
      </p>
      {detail ? <p className="tn-meta mt-1 truncate !text-[10px]">{detail}</p> : null}
    </div>
  );
}
