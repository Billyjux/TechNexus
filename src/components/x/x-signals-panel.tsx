import { AlertTriangle, Radio } from "lucide-react";
import Link from "next/link";

import { XPostCard } from "@/components/x/x-post-card";
import { Panel, PanelHead } from "@/components/ui/primitives";
import type { Article, SystemStatus } from "@/lib/types";

/**
 * X//LIVE SIGNALS dashboard widget.
 *
 * Three states, all honest:
 *  - not configured → what to set, and a link to do it
 *  - configured but empty → add accounts / run a sync
 *  - live → the highest-signal recent posts
 */
export function XSignalsPanel({
  posts,
  status,
  savedIds,
  readIds,
  className,
}: {
  posts: Article[];
  status: SystemStatus["x_engine"];
  savedIds: Set<string>;
  readIds: Set<string>;
  className?: string;
}) {
  return (
    <Panel accent="var(--color-magenta)" className={className}>
      <PanelHead
        title="X//LIVE SIGNALS"
        icon={<Radio size={12} />}
        meta={status.configured ? status.detail : "○ NOT CONFIGURED"}
        actions={
          <Link href="/x" className="tn-btn !py-0.5">
            WATCHLIST
          </Link>
        }
      />

      {!status.configured ? (
        <div className="px-3 py-5">
          <p className="tn-label mb-2 flex items-center gap-1.5 !text-[var(--color-amber)]">
            <AlertTriangle size={11} />
            X INTELLIGENCE NOT CONFIGURED
          </p>
          <p className="tn-meta mb-3">
            Set <span className="text-[var(--color-text)]">X_BEARER_TOKEN</span> to monitor accounts
            on X. Everything else keeps working without it.
          </p>
          <Link href="/x" className="tn-btn">
            CONFIGURE
          </Link>
        </div>
      ) : posts.length === 0 ? (
        <div className="px-3 py-5">
          <p className="tn-meta mb-3">
            {status.accounts === 0
              ? "No accounts on the watchlist yet."
              : "No posts ingested yet from the monitored accounts."}
          </p>
          <Link href="/x" className="tn-btn">
            {status.accounts === 0 ? "ADD ACCOUNTS" : "OPEN WATCHLIST"}
          </Link>
        </div>
      ) : (
        posts.map((post) => (
          <XPostCard
            key={post.id}
            article={post}
            compact
            saved={savedIds.has(post.id)}
            read={readIds.has(post.id)}
          />
        ))
      )}
    </Panel>
  );
}
