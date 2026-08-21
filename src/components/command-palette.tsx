"use client";

import {
  ArrowRight,
  BrainCircuit,
  CornerDownLeft,
  FileText,
  Hammer,
  Loader2,
  Search,
  Tag,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SourceBadge } from "@/components/ui/source-badge";
import { CATEGORIES, categorySlug } from "@/lib/categories";
import { NAV_ITEMS } from "@/lib/nav";
import type { Suggestion } from "@/lib/search";
import type { CategoryId, SourceType } from "@/lib/types";
import { cn, relativeAge } from "@/lib/utils";

/**
 * CTRL/CMD+K command palette.
 *
 * Three result tiers, in priority order: navigation and actions (instant, local),
 * technology categories (instant, local), then live article search (debounced
 * network call). Local results appear immediately so the palette never feels
 * like it is waiting on the network.
 */

interface ArticleHit {
  id: string;
  title: string;
  category: CategoryId;
  source_name: string;
  published_at: string;
  source_type: SourceType;
}

type Row =
  | { kind: "nav"; id: string; label: string; sub: string; href: string }
  | { kind: "action"; id: string; label: string; sub: string; run: () => void }
  | { kind: "category"; id: string; label: string; sub: string; href: string }
  | {
      kind: "article";
      id: string;
      label: string;
      sub: string;
      href: string;
      /** Origin tag shown in place of the generic kind label. */
      sourceType: SourceType;
    };

/**
 * Mounted only while open (see AppShell), so there is no "reset state when the
 * dialog opens" effect — a fresh mount is the reset.
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ArticleHit[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const trimmed = query.trim();
  const searching = trimmed.length >= 2;

  useEffect(() => {
    // Focus after paint so the caret lands reliably on mobile too.
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  // Debounced article search; aborts in-flight requests when the query moves on.
  useEffect(() => {
    if (!searching) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}&limit=6`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("search failed");
        const json = (await res.json()) as {
          articles?: ArticleHit[];
          suggestions?: Suggestion[];
        };
        setHits(json.articles ?? []);
        setSuggestions(json.suggestions ?? []);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setHits([]);
          setSuggestions([]);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 220);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [trimmed, searching]);

  const go = useCallback(
    (href: string) => {
      onClose();
      router.push(href);
    },
    [onClose, router],
  );

  const rows = useMemo<Row[]>(() => {
    const q = trimmed.toLowerCase();
    const out: Row[] = [];
    // Stale hits from a previous query are dropped here rather than by clearing
    // state in an effect.
    const visibleHits = searching ? hits : [];

    for (const item of NAV_ITEMS) {
      if (!q || item.label.toLowerCase().includes(q) || item.short.toLowerCase().includes(q)) {
        out.push({
          kind: "nav",
          id: `nav:${item.href}`,
          label: item.label,
          sub: item.description,
          href: item.href,
        });
      }
    }

    // Entity suggestions lead: typing "nvidia" should offer NVIDIA itself
    // before offering to search for the word. Server-filtered from the
    // existing registries, so this list is deterministic.
    if (searching) {
      for (const suggestion of suggestions) {
        out.push({
          kind: "category",
          id: `sug:${suggestion.kind}:${suggestion.label}`,
          label: suggestion.label,
          sub: suggestion.detail ?? suggestion.kind.toUpperCase(),
          href: suggestion.href,
        });
      }
    }

    if (q.length >= 2) {
      out.push({
        kind: "action",
        id: "action:ask",
        label: `ASK TECH//AI — "${trimmed}"`,
        sub: "Query the AI across every collected article",
        run: () => go(`/ai?q=${encodeURIComponent(trimmed)}`),
      });
      out.push({
        kind: "action",
        id: "action:search",
        label: `SEARCH ALL — "${trimmed}"`,
        sub: "Full search across articles, sources and research",
        run: () => go(`/search?q=${encodeURIComponent(trimmed)}`),
      });
    }

    out.push({
      kind: "action",
      id: "action:new-project",
      label: "CREATE PROJECT",
      sub: "Open the projects workspace",
      run: () => go("/projects"),
    });

    for (const category of CATEGORIES) {
      if (q && !category.label.toLowerCase().includes(q)) continue;
      out.push({
        kind: "category",
        id: `cat:${category.id}`,
        label: `OPEN ${category.label}`,
        sub: category.description,
        href: `/topics/${categorySlug(category.id)}`,
      });
    }

    for (const hit of visibleHits) {
      out.push({
        kind: "article",
        id: `art:${hit.id}`,
        label: hit.title,
        sub: `${hit.source_name} · ${hit.category.replace(/_/g, " ")} · ${relativeAge(hit.published_at)} AGO`,
        href: `/article/${hit.id}`,
        sourceType: hit.source_type ?? "RSS",
      });
    }

    return out.slice(0, 40);
  }, [trimmed, searching, hits, suggestions, go]);

  // Clamped at render instead of reset in an effect, so the highlight can never
  // point past the end of a shrinking result list.
  const activeIndex = Math.min(cursor, Math.max(0, rows.length - 1));

  const activate = useCallback(
    (row: Row | undefined) => {
      if (!row) return;
      if (row.kind === "action") {
        onClose();
        row.run();
      } else {
        go(row.href);
      }
    },
    [go, onClose],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setCursor((c) => Math.min(c + 1, rows.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setCursor((c) => Math.max(c - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        activate(rows[activeIndex]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rows, activeIndex, activate, onClose]);

  // Keep the highlighted row inside the scroll viewport.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({
      block: "nearest",
    });
  }, [activeIndex]);

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center p-4 pt-[12vh]">
      <button
        type="button"
        className="absolute inset-0 bg-black/78 backdrop-blur-[3px]"
        onClick={onClose}
        aria-label="Close command palette"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="tn-panel tn-enter relative flex max-h-[70vh] w-full max-w-[620px] flex-col overflow-hidden"
        style={{ ["--accent" as string]: "var(--color-cyan)" }}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--color-line)] px-3 py-2.5">
          <Search size={14} className="shrink-0 text-[var(--color-cyan)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search articles, technologies, commands…"
            className="flex-1 bg-transparent font-[family-name:var(--font-mono)] text-[13px] text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-mute)]"
          />
          {loading ? (
            <Loader2 size={13} className="animate-spin text-[var(--color-cyan)]" />
          ) : (
            <kbd className="tn-label border border-[var(--color-line-hi)] px-1 py-0.5">ESC</kbd>
          )}
        </div>

        <div ref={listRef} className="flex-1 overflow-y-auto">
          {rows.length === 0 ? (
            <p className="tn-meta px-4 py-8 text-center">
              No matches. Try a technology, a company, or a page name.
            </p>
          ) : (
            rows.map((row, index) => (
              <PaletteRow
                key={row.id}
                row={row}
                index={index}
                active={index === activeIndex}
                onHover={() => setCursor(index)}
                onSelect={() => activate(row)}
              />
            ))
          )}
        </div>

        <footer className="flex items-center gap-4 border-t border-[var(--color-line)] px-3 py-1.5">
          <span className="tn-label flex items-center gap-1">
            <CornerDownLeft size={9} /> OPEN
          </span>
          <span className="tn-label">↑↓ NAVIGATE</span>
          <span className="tn-label">ESC CLOSE</span>
          <span className="tn-label ml-auto !text-[var(--color-text-mute)]">
            {rows.length} RESULTS
          </span>
        </footer>
      </div>
    </div>
  );
}

const ROW_ICON = {
  nav: ArrowRight,
  action: BrainCircuit,
  category: Tag,
  article: FileText,
} as const;

const ROW_KIND_LABEL = {
  nav: "GOTO",
  action: "RUN",
  category: "TOPIC",
  article: "ARTICLE",
} as const;

function PaletteRow({
  row,
  index,
  active,
  onHover,
  onSelect,
}: {
  row: Row;
  index: number;
  active: boolean;
  onHover: () => void;
  onSelect: () => void;
}) {
  const Icon = row.kind === "action" && row.id.includes("project") ? Hammer : ROW_ICON[row.kind];
  return (
    <button
      type="button"
      data-index={index}
      onMouseEnter={onHover}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-3 border-b border-[var(--color-line)]/50 px-3 py-2 text-left transition-colors",
        active ? "bg-[var(--color-panel-hi)]" : "hover:bg-[var(--color-panel)]",
      )}
    >
      <Icon
        size={13}
        className={cn(
          "shrink-0",
          active ? "text-[var(--color-cyan)]" : "text-[var(--color-text-mute)]",
        )}
      />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-[13px]",
            active ? "text-[var(--color-text)]" : "text-[var(--color-text-dim)]",
          )}
        >
          {row.label}
        </span>
        <span className="tn-meta block truncate !text-[10px]">{row.sub}</span>
      </span>
      {row.kind === "article" ? (
        <SourceBadge type={row.sourceType} className="shrink-0" />
      ) : (
        <span className="tn-label shrink-0">{ROW_KIND_LABEL[row.kind]}</span>
      )}
    </button>
  );
}
