"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

import { CommandPalette } from "@/components/command-palette";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Sidebar } from "@/components/layout/sidebar";
import { TopBar } from "@/components/layout/topbar";
import type { SystemStatus } from "@/lib/types";

/**
 * Client shell wrapping every app page.
 *
 * Owns exactly one piece of global state — whether the command palette is open
 * — so the palette can be triggered from the top bar or the CTRL+K binding
 * without a context provider.
 */
export function AppShell({
  status,
  children,
}: {
  status: SystemStatus;
  children: ReactNode;
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
      // "/" as a search shortcut, but never while the user is typing.
      if (e.key === "/" && !e.metaKey && !e.ctrlKey) {
        const target = e.target as HTMLElement | null;
        const typing =
          target?.tagName === "INPUT" ||
          target?.tagName === "TEXTAREA" ||
          target?.isContentEditable;
        if (!typing) {
          e.preventDefault();
          setPaletteOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="relative z-10 min-h-dvh lg:pl-[214px]">
      <Sidebar status={status} />
      <div className="flex min-h-dvh flex-col">
        <TopBar status={status} onOpenPalette={openPalette} />
        {/* Bottom padding clears the mobile nav bar. */}
        <main className="flex-1 pb-[72px] lg:pb-0">{children}</main>
      </div>
      <MobileNav />
      {/* Mounted only while open, so each launch starts from clean state. */}
      {paletteOpen ? <CommandPalette onClose={closePalette} /> : null}
    </div>
  );
}
