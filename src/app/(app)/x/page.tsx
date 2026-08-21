import { Radio } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { Chip, DataRow, Panel, PanelHead } from "@/components/ui/primitives";
import { WatchlistManager } from "@/components/x/watchlist-manager";
import { getSessionUser } from "@/lib/auth";
import { getStore } from "@/lib/db";
import {
  X_ACCOUNTS_PER_RUN,
  X_MAX_POSTS_PER_ACCOUNT,
  X_SYNC_COOLDOWN_MINUTES,
  hasX,
} from "@/lib/env";
import { getXProvider } from "@/lib/x";
import { X_WATCHLIST_CANDIDATES } from "@/lib/x/watchlist";
import { relativeAge } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "X Watchlist" };

/** X//WATCHLIST — account management and quota state. */
export default async function XWatchlistPage() {
  await getSessionUser();
  const store = await getStore();

  const accounts = await store.listXAccounts();
  const provider = getXProvider();
  const rateLimit = provider.rateLimitState();

  const enabled = accounts.filter((a) => a.enabled);
  const totalPosts = accounts.reduce((sum, a) => sum + a.article_count, 0);

  return (
    <>
      <PageHeader
        title={
          <>
            X<span className="text-[var(--color-magenta)]">{"//"}</span>WATCHLIST
          </>
        }
        subtitle="MONITORED X ACCOUNTS // EARLY SIGNAL CHANNEL"
        meta={
          <>
            <Chip accent={hasX ? "var(--color-neon)" : "var(--color-amber)"}>
              {hasX ? "X API CONFIGURED" : "○ NOT CONFIGURED"}
            </Chip>
            <Chip accent="var(--color-magenta)">{enabled.length} ACTIVE ACCOUNTS</Chip>
            <Chip accent="var(--color-cyan)">{totalPosts} POSTS INGESTED</Chip>
          </>
        }
      />

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <WatchlistManager
          accounts={accounts}
          candidates={X_WATCHLIST_CANDIDATES}
          configured={hasX}
        />

        <div className="flex flex-col gap-3">
          <Panel accent="var(--color-cyan)">
            <PanelHead title="API QUOTA" icon={<Radio size={12} />} meta="APP-ONLY BEARER" />
            <DataRow label="PROVIDER">{provider.name}</DataRow>
            <DataRow label="STATE">{hasX ? "CONFIGURED" : "NOT CONFIGURED"}</DataRow>
            <DataRow label="WINDOW LIMIT">{rateLimit?.limit ?? "—"}</DataRow>
            <DataRow label="REMAINING">{rateLimit?.remaining ?? "—"}</DataRow>
            <DataRow label="RESETS">
              {rateLimit?.reset_at ? `IN ${relativeAge(rateLimit.reset_at)}` : "—"}
            </DataRow>
            <DataRow label="RATE LIMITED">{rateLimit?.limited ? "YES" : "NO"}</DataRow>
          </Panel>

          <Panel accent="var(--color-amber)">
            <PanelHead title="SYNC POLICY" meta="QUOTA PROTECTION" />
            <DataRow label="COOLDOWN">{X_SYNC_COOLDOWN_MINUTES} MIN / ACCOUNT</DataRow>
            <DataRow label="POSTS PER SYNC">{X_MAX_POSTS_PER_ACCOUNT}</DataRow>
            <DataRow label="ACCOUNTS PER RUN">{X_ACCOUNTS_PER_RUN}</DataRow>
            <DataRow label="INCREMENTAL">SINCE_ID CURSOR</DataRow>
            <DataRow label="REPOSTS">EXCLUDED</DataRow>
            <DataRow label="REPLIES">EXCLUDED</DataRow>
            <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
              Accounts rotate oldest-synced-first, so a large watchlist spreads across runs instead
              of exhausting the quota in one pass. Nothing is polled continuously.
            </p>
          </Panel>

          <Panel accent="var(--color-violet)">
            <PanelHead title="HOW X IS TREATED" />
            <div className="tn-prose p-3">
              <p>
                X is an <strong>early-warning channel</strong>, not a source of record. A post is
                marked EARLY SIGNAL and stays that way until the same development appears from a
                company blog, a news outlet or a preprint — at which point TECH//EVENT clusters
                them and raises the verification state.
              </p>
              <p>
                Posts flow through exactly the same pipeline as RSS: normalization, dedupe,
                classification, tagging, scoring and personalized ranking. There is no separate X
                feed to check.
              </p>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
