"use client";

import { Command, Menu, RefreshCw, Search, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { StatusDot } from "@/components/ui/primitives";
import { NAV_ITEMS, isActivePath } from "@/lib/nav";
import type { SystemStatus } from "@/lib/types";
import { cn, formatDateStamp } from "@/lib/utils";

/**
 * Top bar: identity, live clock, search entry, sync trigger and the mobile
 * drawer toggle. Kept to 46px so it costs almost nothing of the viewport on a
 * phone while still carrying the command-palette affordance.
 */
export function TopBar({
  status,
  onOpenPalette,
}: {
  status: SystemStatus;
  onOpenPalette: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  // The drawer records the route it was opened on, so any navigation — a link,
  // or the browser back button — closes it without needing an effect.
  const [drawer, setDrawer] = useState({ open: false, path: pathname });
  const drawerOpen = drawer.open && drawer.path === pathname;
  const [clock, setClock] = useState<string>("--:--:--");
  const [syncing, startSync] = useTransition();
  const [syncError, setSyncError] = useState<string | null>(null);

  // Rendered client-side only: a server-rendered clock would hydrate mismatched.
  // The first tick runs on the next animation frame rather than synchronously in
  // the effect body, so it does not cascade a render before first paint.
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClock(
        [now.getHours(), now.getMinutes(), now.getSeconds()]
          .map((n) => String(n).padStart(2, "0"))
          .join(":"),
      );
    };
    const frame = requestAnimationFrame(tick);
    const id = setInterval(tick, 1000);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(id);
    };
  }, []);

  async function runSync() {
    setSyncError(null);
    try {
      const res = await fetch("/api/ingest", { method: "POST" });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `Sync failed (${res.status})`);
      startSync(() => router.refresh());
    } catch (err) {
      setSyncError((err as Error).message);
    }
  }

  return (
    <>
      <header className="sticky top-0 z-30 flex h-[46px] shrink-0 items-center gap-2 border-b border-[var(--color-line)] bg-[var(--color-abyss)]/94 px-3 backdrop-blur-sm lg:pl-4">
        <button
          type="button"
          onClick={() => setDrawer({ open: true, path: pathname })}
          className="tn-btn !border-transparent !px-1.5 lg:hidden"
          aria-label="Open navigation"
        >
          <Menu size={16} />
        </button>

        <Link href="/" className="tn-wordmark shrink-0 text-[13px] lg:hidden">
          TECH<span className="sep">{"//"}</span>NEXUS
        </Link>

        <div className="hidden items-center gap-2 lg:flex">
          <StatusDot tone={status.news_engine.online ? "online" : "degraded"} live />
          <span className="tn-label !text-[var(--color-text-dim)]">
            {formatDateStamp(new Date())}
          </span>
          <span className="tn-num text-[11px] text-[var(--color-cyan)]">{clock}</span>
        </div>

        <div className="flex-1" />

        {syncError ? (
          <span className="tn-meta hidden max-w-[220px] truncate !text-[var(--color-danger)] md:inline">
            {syncError}
          </span>
        ) : null}

        <button
          type="button"
          onClick={onOpenPalette}
          className="tn-btn gap-2 !px-2.5"
          aria-label="Open command palette"
        >
          <Search size={12} />
          <span className="hidden sm:inline">SEARCH</span>
          <kbd className="hidden items-center gap-0.5 border border-[var(--color-line-hi)] px-1 text-[9px] text-[var(--color-text-mute)] sm:flex">
            <Command size={8} />K
          </kbd>
        </button>

        <button
          type="button"
          onClick={runSync}
          disabled={syncing}
          className="tn-btn !px-2"
          title="Fetch all enabled feeds now"
        >
          <RefreshCw size={12} className={cn(syncing && "animate-spin text-[var(--color-cyan)]")} />
          <span className="hidden md:inline">{syncing ? "SYNCING" : "SYNC"}</span>
        </button>
      </header>

      {drawerOpen ? (
        <MobileDrawer
          status={status}
          pathname={pathname}
          onClose={() => setDrawer({ open: false, path: pathname })}
        />
      ) : null}
    </>
  );
}

function MobileDrawer({
  status,
  pathname,
  onClose,
}: {
  status: SystemStatus;
  pathname: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <button
        type="button"
        className="absolute inset-0 bg-black/70 backdrop-blur-[2px]"
        onClick={onClose}
        aria-label="Close navigation"
      />
      <div className="tn-enter absolute inset-y-0 left-0 flex w-[248px] flex-col border-r border-[var(--color-line)] bg-[var(--color-abyss)]">
        <div className="flex h-[46px] items-center justify-between border-b border-[var(--color-line)] px-4">
          <span className="tn-wordmark text-[13px]">
            TECH<span className="sep">{"//"}</span>NEXUS
          </span>
          <button type="button" onClick={onClose} className="tn-btn !border-transparent !px-1">
            <X size={15} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-2">
          {NAV_ITEMS.map((item) => {
            const active = isActivePath(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={cn(
                  "tn-row flex items-center gap-3 px-4 py-2.5",
                  active && "bg-[var(--color-panel-hi)]",
                )}
                style={{ ["--accent" as string]: "var(--color-cyan)" }}
              >
                <Icon
                  size={14}
                  className={active ? "text-[var(--color-cyan)]" : "text-[var(--color-text-mute)]"}
                />
                <span className={cn("tn-label", active && "!text-[var(--color-cyan)]")}>
                  {item.label}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[var(--color-line)] px-4 py-3">
          <p className="tn-label pb-2">SYSTEM STATUS</p>
          {[
            ["NEWS ENGINE", status.news_engine.online],
            ["AI ENGINE", status.ai_engine.online],
            ["DATABASE", status.database.online],
          ].map(([label, online]) => (
            <span key={String(label)} className="mb-1 flex items-center gap-2">
              <StatusDot tone={online ? "online" : "degraded"} live={Boolean(online)} />
              <span
                className={cn(
                  "tn-label",
                  online ? "!text-[var(--color-neon)]" : "!text-[var(--color-amber)]",
                )}
              >
                {label} {online ? "ONLINE" : "LIMITED"}
              </span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
