import { Activity, BrainCircuit, Database, RefreshCw, X as XIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { StatusDot } from "@/components/ui/primitives";
import type { SystemStatus } from "@/lib/types";
import { cn, formatClock, relativeAge } from "@/lib/utils";

/**
 * Dashboard SYSTEM STATUS strip: NEWS STREAM / AI ENGINE / DATABASE / SYNC.
 * Each tile states the subsystem, its live state, and the number that matters,
 * so the whole row is readable in one pass.
 */
export function StatusTiles({ status }: { status: SystemStatus }) {
  const tiles: Array<{
    label: string;
    icon: LucideIcon;
    online: boolean;
    value: string;
    detail: string;
    accent: string;
  }> = [
    {
      label: "NEWS STREAM",
      icon: Activity,
      online: status.news_engine.online,
      value: `${status.sync.sources_online}/${status.sync.sources_total}`,
      detail: status.news_engine.detail,
      accent: "var(--color-cyan)",
    },
    {
      label: "AI ENGINE",
      icon: BrainCircuit,
      online: status.ai_engine.online,
      value: status.ai_engine.online ? "LIVE" : "LOCAL",
      detail: status.ai_engine.detail,
      accent: "var(--color-violet)",
    },
    {
      label: "DATABASE",
      icon: Database,
      online: status.database.online,
      value: status.database.online ? "OK" : "DOWN",
      detail: status.database.detail,
      accent: "var(--color-neon)",
    },
    {
      label: "X INTELLIGENCE",
      icon: XIcon,
      online: status.x_engine.configured && status.x_engine.online,
      // "○" is the not-configured marker from the spec — distinct from an outage.
      value: status.x_engine.configured
        ? status.x_engine.online
          ? String(status.x_engine.accounts)
          : "LIMIT"
        : "○",
      detail: status.x_engine.detail,
      accent: "var(--color-magenta)",
    },
    {
      label: "SYNC STATUS",
      icon: RefreshCw,
      online: Boolean(status.sync.last_sync),
      value: status.sync.last_sync ? formatClock(status.sync.last_sync) : "--:--",
      detail: status.sync.last_sync
        ? `LAST SYNC ${relativeAge(status.sync.last_sync)} AGO`
        : "NO SYNC YET · PRESS SYNC",
      accent: "var(--color-amber)",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-px border-y border-[var(--color-line)] bg-[var(--color-line)] lg:grid-cols-5">
      {tiles.map((tile) => {
        const Icon = tile.icon;
        return (
          <div
            key={tile.label}
            className="relative bg-[var(--color-abyss)] px-3 py-2.5"
            style={{ ["--accent" as string]: tile.accent }}
          >
            <div className="flex items-center gap-2">
              <Icon size={12} className="text-[var(--accent)]" />
              <span className="tn-label">{tile.label}</span>
              <StatusDot tone={tile.online ? "online" : "degraded"} live={tile.online} />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span
                className={cn("tn-num text-[19px] font-semibold leading-none")}
                style={{ color: tile.accent }}
              >
                {tile.value}
              </span>
            </div>
            <p className="tn-meta mt-1 truncate !text-[10px]" title={tile.detail}>
              {tile.detail}
            </p>
          </div>
        );
      })}
    </div>
  );
}
