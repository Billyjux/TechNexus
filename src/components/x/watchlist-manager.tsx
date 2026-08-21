"use client";

import {
  AlertTriangle,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Star,
  Trash2,
  UserSearch,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Chip, Panel, PanelHead, StatusDot, accentStyle } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { CATEGORIES, getCategory } from "@/lib/categories";
import type { CategoryId, Source } from "@/lib/types";
import { cn, formatClock, relativeAge } from "@/lib/utils";
import type { XAccountCandidate } from "@/lib/x/watchlist";

/**
 * X//WATCHLIST management.
 *
 * Every mutation goes through /api/x/accounts, which resolves the handle
 * against the X API before storing it — so a typo or a dead handle fails here
 * with a clear message rather than becoming a silently broken source.
 */
export function WatchlistManager({
  accounts,
  candidates,
  configured,
}: {
  accounts: Source[];
  candidates: XAccountCandidate[];
  configured: boolean;
}) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [category, setCategory] = useState<CategoryId>("ROBOTICS");
  const [priority, setPriority] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const existing = new Set(accounts.map((a) => (a.x_username ?? "").toLowerCase()));
  const unadded = candidates.filter((c) => !existing.has(c.username.toLowerCase()));

  async function call(method: string, body: unknown, key: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/x/accounts", {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: string; account?: Source };
      if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
      if (method === "POST" && json.account) {
        setNotice(`Added ${json.account.name} — verified through the X API.`);
      }
      router.refresh();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function add(handle: string, cat: CategoryId, prio: boolean) {
    const ok = await call("POST", { username: handle, category: cat, priority: prio }, `add:${handle}`);
    if (ok) setUsername("");
  }

  async function syncAll() {
    setBusy("sync");
    setError(null);
    try {
      const res = await fetch("/api/ingest?type=X", { method: "POST" });
      const json = (await res.json()) as { error?: string; x_posts_added?: number };
      if (!res.ok) throw new Error(json.error ?? `Sync failed (${res.status})`);
      setNotice(`Sync complete — ${json.x_posts_added ?? 0} new posts ingested.`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {!configured ? <NotConfiguredPanel /> : null}

      <Panel accent="var(--color-magenta)">
        <PanelHead
          title="ADD ACCOUNT"
          icon={<UserSearch size={12} />}
          meta={configured ? "VERIFIED VIA X API" : "REQUIRES X_BEARER_TOKEN"}
          actions={
            <button
              type="button"
              onClick={syncAll}
              disabled={!configured || busy !== null || accounts.length === 0}
              className="tn-btn !py-0.5"
            >
              {busy === "sync" ? (
                <Loader2 size={10} className="animate-spin" />
              ) : (
                <RefreshCw size={10} />
              )}
              SYNC WATCHLIST
            </button>
          }
        />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add(username, category, priority);
          }}
          className="flex flex-wrap items-end gap-2 p-3"
        >
          <label className="flex min-w-[180px] flex-1 flex-col gap-1.5">
            <span className="tn-label">X USERNAME OR PROFILE URL</span>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="@NVIDIARobotics"
              disabled={!configured}
              className="tn-input disabled:opacity-50"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="tn-label">CATEGORY</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as CategoryId)}
              disabled={!configured}
              className="tn-input cursor-pointer !w-auto disabled:opacity-50"
            >
              {CATEGORIES.map((meta) => (
                <option key={meta.id} value={meta.id}>
                  {meta.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => setPriority(!priority)}
            data-active={priority}
            disabled={!configured}
            className="tn-btn !h-[35px]"
            style={{ ["--accent" as string]: "var(--color-amber)" }}
            title="High-priority accounts rank higher in the feed"
          >
            <Star size={11} />
            HIGH PRIORITY
          </button>

          <button
            type="submit"
            disabled={!configured || !username.trim() || busy !== null}
            className="tn-btn tn-btn-primary !h-[35px]"
            style={{ ["--accent" as string]: "var(--color-magenta)" }}
          >
            {busy?.startsWith("add:") ? (
              <Loader2 size={11} className="animate-spin" />
            ) : (
              <Plus size={11} />
            )}
            ADD
          </button>
        </form>

        {notice ? (
          <p className="tn-meta border-t border-[var(--color-line)] px-3 py-2 !text-[var(--color-neon)]">
            {notice}
          </p>
        ) : null}
      </Panel>

      {error ? (
        <ErrorState
          title="WATCHLIST OPERATION FAILED"
          detail={error}
          onRetry={() => setError(null)}
          retryLabel="DISMISS"
        />
      ) : null}

      <Panel accent="var(--color-cyan)">
        <PanelHead title="MONITORED ACCOUNTS" meta={`${accounts.length} ON WATCHLIST`} />
        {accounts.length === 0 ? (
          <p className="tn-meta px-3 py-6 text-center">
            No accounts monitored yet. Add one above, or pick from the suggestions below.
          </p>
        ) : (
          accounts.map((account) => (
            <AccountRow
              key={account.id}
              account={account}
              busy={busy}
              onToggle={(enabled) =>
                call("PATCH", { source_id: account.id, enabled }, `t:${account.id}`)
              }
              onPriority={(value) =>
                call("PATCH", { source_id: account.id, priority: value }, `p:${account.id}`)
              }
              onRemove={() => call("DELETE", { source_id: account.id }, `d:${account.id}`)}
            />
          ))
        )}
      </Panel>

      {unadded.length ? (
        <Panel accent="var(--color-teal)">
          <PanelHead title="SUGGESTED ACCOUNTS" meta={`${unadded.length} AVAILABLE`} />
          <p className="tn-label border-b border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
            Candidates only. Each is looked up through the X API when you add it — nothing is
            assumed to exist or still be active.
          </p>
          {unadded.map((candidate) => (
            <div
              key={candidate.username}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
              style={accentStyle(candidate.category)}
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="text-[13px] font-medium text-[var(--color-text)]">
                    @{candidate.username}
                  </span>
                  {candidate.priority ? (
                    <Star size={10} className="text-[var(--color-amber)]" />
                  ) : null}
                </span>
                <span className="tn-meta block truncate !text-[10px]">{candidate.note}</span>
              </span>
              <Chip category={candidate.category}>{getCategory(candidate.category).label}</Chip>
              <button
                type="button"
                onClick={() => add(candidate.username, candidate.category, candidate.priority)}
                disabled={!configured || busy !== null}
                className="tn-btn"
              >
                {busy === `add:${candidate.username}` ? (
                  <Loader2 size={10} className="animate-spin" />
                ) : (
                  <Plus size={10} />
                )}
                ADD
              </button>
            </div>
          ))}
        </Panel>
      ) : null}
    </div>
  );
}

function AccountRow({
  account,
  busy,
  onToggle,
  onPriority,
  onRemove,
}: {
  account: Source;
  busy: string | null;
  onToggle: (enabled: boolean) => void;
  onPriority: (value: boolean) => void;
  onRemove: () => void;
}) {
  const [confirming, setConfirming] = useState(false);

  const tone =
    !account.enabled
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
      className={cn(
        "border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0",
        !account.enabled && "opacity-55",
      )}
      style={accentStyle(account.category)}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2">
            <StatusDot tone={tone} live={tone === "online"} />
            <Link
              href={`/x/${account.x_username}`}
              className="truncate text-[13px] font-medium text-[var(--color-text)] transition-colors hover:text-[var(--color-magenta)]"
            >
              @{account.x_username}
            </Link>
            {account.x_verified ? (
              <span className="tn-label !text-[9px] !text-[var(--color-cyan)]">✓</span>
            ) : null}
            {account.priority ? <Star size={10} className="text-[var(--color-amber)]" /> : null}
            <span
              className={cn(
                "tn-label",
                account.status === "ONLINE" && "!text-[var(--color-neon)]",
                account.status === "RATE_LIMITED" && "!text-[var(--color-amber)]",
                account.status === "OFFLINE" && "!text-[var(--color-danger)]",
              )}
            >
              {account.enabled ? account.status.replace(/_/g, " ") : "DISABLED"}
            </span>
          </span>
          <span className="tn-meta truncate !text-[10px]">
            {account.x_display_name ?? ""}
            {account.x_user_id ? ` · id ${account.x_user_id}` : ""}
          </span>
        </span>

        <span className="flex shrink-0 flex-col items-end">
          <span className="tn-num text-[13px] font-semibold text-[var(--color-text-dim)]">
            {account.article_count}
          </span>
          <span className="tn-label !text-[9px]">POSTS</span>
        </span>

        <span className="flex shrink-0 flex-col items-end">
          <span className="tn-meta !text-[11px]">
            {account.last_synced ? formatClock(account.last_synced) : "--:--"}
          </span>
          <span className="tn-label !text-[9px]">
            {account.last_synced ? `${relativeAge(account.last_synced)} AGO` : "NEVER"}
          </span>
        </span>

        <Chip category={account.category}>{account.category.replace(/_/g, " ")}</Chip>

        <span className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPriority(!account.priority)}
            disabled={busy !== null}
            data-active={account.priority}
            className="tn-btn !px-1.5"
            style={{ ["--accent" as string]: "var(--color-amber)" }}
            title="Toggle high priority"
          >
            <Star size={11} />
          </button>
          <button
            type="button"
            onClick={() => onToggle(!account.enabled)}
            disabled={busy !== null}
            data-active={account.enabled}
            className="tn-btn !px-1.5"
            title={account.enabled ? "Disable this account" : "Enable this account"}
          >
            {busy === `t:${account.id}` ? (
              <Loader2 size={11} className="animate-spin" />
            ) : (
              <Power size={11} />
            )}
          </button>
          {confirming ? (
            <>
              <button
                type="button"
                onClick={onRemove}
                disabled={busy !== null}
                className="tn-btn !text-[var(--color-danger)]"
              >
                {busy === `d:${account.id}` ? (
                  <Loader2 size={10} className="animate-spin" />
                ) : null}
                CONFIRM
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="tn-btn">
                CANCEL
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={busy !== null}
              className="tn-btn !px-1.5"
              title="Remove from watchlist"
            >
              <Trash2 size={11} />
            </button>
          )}
        </span>
      </div>

      {account.last_error && account.enabled ? (
        <p className="tn-meta mt-1.5 border-l-2 border-[var(--color-danger)] pl-2 !text-[var(--color-danger)]">
          {account.last_error}
        </p>
      ) : null}
    </div>
  );
}

/** The NOT CONFIGURED state the spec calls for — honest, actionable, non-fatal. */
export function NotConfiguredPanel() {
  return (
    <Panel accent="var(--color-amber)">
      <PanelHead title="X INTELLIGENCE" meta="○ NOT CONFIGURED" icon={<AlertTriangle size={12} />} />
      <div className="tn-prose p-4">
        <p>
          No X API credentials are set, so the watchlist is read-only and no posts are being
          ingested. Everything else in TECH//NEXUS is unaffected.
        </p>
        <p>
          <strong>To activate</strong>
          Create a project and app at <code>developer.x.com</code>, generate an app-only Bearer
          Token, and set <code>X_BEARER_TOKEN</code> in your environment. That single credential is
          all the read-only monitoring needs.
        </p>
        <p>
          Note that X moved to pay-per-usage pricing in February 2026 and there is no free read
          tier for new developers — see the README for current limits.
        </p>
      </div>
      <div className="border-t border-[var(--color-line)] px-4 py-3">
        <Link href="/settings" className="tn-btn tn-btn-primary" style={{ ["--accent" as string]: "var(--color-amber)" }}>
          CONFIGURE
        </Link>
      </div>
    </Panel>
  );
}
