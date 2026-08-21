"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { StatusDot } from "@/components/ui/primitives";
import { NAV_ITEMS, isActivePath } from "@/lib/nav";
import type { SystemStatus } from "@/lib/types";
import { cn, formatClock, relativeAge } from "@/lib/utils";

/**
 * Primary navigation rail.
 *
 * Fixed width, always visible from `lg` up. The system-status block is pinned
 * to the bottom so the operator can see subsystem health without navigating.
 */
export function Sidebar({ status }: { status: SystemStatus }) {
  const pathname = usePathname();
  const primary = NAV_ITEMS.filter((item) => !item.secondary);
  const secondary = NAV_ITEMS.filter((item) => item.secondary);

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[214px] flex-col border-r border-[var(--color-line)] bg-[var(--color-abyss)]/92 backdrop-blur-sm lg:flex">
      <Link
        href="/"
        className="flex h-[46px] shrink-0 items-center border-b border-[var(--color-line)] px-4 transition-colors hover:bg-[var(--color-panel)]"
      >
        <span className="tn-wordmark text-[14px] text-[var(--color-text)]">
          TECH<span className="sep">{"//"}</span>NEXUS
        </span>
      </Link>

      <nav className="flex-1 overflow-y-auto py-2">
        <p className="tn-label px-4 pb-1.5 pt-1">NAVIGATION</p>
        <ul>
          {primary.map((item) => (
            <NavRow key={item.href} item={item} active={isActivePath(pathname, item.href)} />
          ))}
        </ul>

        <p className="tn-label px-4 pb-1.5 pt-4">SYSTEM</p>
        <ul>
          {secondary.map((item) => (
            <NavRow key={item.href} item={item} active={isActivePath(pathname, item.href)} />
          ))}
        </ul>
      </nav>

      <SystemStatusBlock status={status} />
    </aside>
  );
}

function NavRow({ item, active }: { item: (typeof NAV_ITEMS)[number]; active: boolean }) {
  const Icon = item.icon;
  return (
    <li>
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        title={item.description}
        className={cn(
          "tn-row group flex items-center gap-2.5 px-4 py-[7px]",
          active && "bg-[var(--color-panel-hi)]",
        )}
        style={{ ["--accent" as string]: "var(--color-cyan)" }}
      >
        <span
          className={cn(
            "text-[9px] leading-none transition-colors",
            active ? "text-[var(--color-cyan)]" : "text-[var(--color-text-mute)]",
          )}
        >
          ◈
        </span>
        <Icon
          size={13}
          strokeWidth={1.6}
          className={cn(
            "shrink-0 transition-colors",
            active
              ? "text-[var(--color-cyan)]"
              : "text-[var(--color-text-mute)] group-hover:text-[var(--color-text-dim)]",
          )}
        />
        <span
          className={cn(
            "tn-label flex-1 truncate transition-colors",
            active
              ? "!text-[var(--color-cyan)]"
              : "group-hover:!text-[var(--color-text-dim)]",
          )}
        >
          {item.label}
        </span>
        {active ? <ChevronRight size={11} className="text-[var(--color-cyan)]" /> : null}
      </Link>
    </li>
  );
}

function SystemStatusBlock({ status }: { status: SystemStatus }) {
  const rows = [
    {
      label: "NEWS ENGINE",
      online: status.news_engine.online,
      detail: status.news_engine.detail,
    },
    { label: "AI ENGINE", online: status.ai_engine.online, detail: status.ai_engine.detail },
    { label: "DATABASE", online: status.database.online, detail: status.database.detail },
  ];

  return (
    <div className="shrink-0 border-t border-[var(--color-line)] bg-[var(--color-void)]/60 px-4 py-3">
      <p className="tn-label pb-2">SYSTEM STATUS</p>
      <ul className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <li key={row.label} className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2">
              <StatusDot tone={row.online ? "online" : "degraded"} live={row.online} />
              <span
                className={cn(
                  "tn-label",
                  row.online ? "!text-[var(--color-neon)]" : "!text-[var(--color-amber)]",
                )}
              >
                {row.label} {row.online ? "ONLINE" : "LIMITED"}
              </span>
            </span>
            <span className="tn-meta truncate pl-4 !text-[10px]" title={row.detail}>
              {row.detail}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex items-center justify-between border-t border-[var(--color-line)] pt-2">
        <span className="tn-label">SYNC</span>
        <span className="tn-meta">
          {status.sync.last_sync
            ? `${formatClock(status.sync.last_sync)} · ${relativeAge(status.sync.last_sync)} AGO`
            : "NEVER"}
        </span>
      </div>
    </div>
  );
}
