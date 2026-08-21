"use client";

import { Calculator, GraduationCap, Loader2, ScrollText, Wrench } from "lucide-react";
import { useState } from "react";

import { Markdownish } from "@/components/article/markdownish";
import { Chip, Panel, PanelHead } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";

type Mode = "summary" | "mathematics" | "beginner" | "engineering";

const MODES: Array<{ id: Mode; label: string; icon: typeof ScrollText }> = [
  { id: "summary", label: "EXPLAIN THIS PAPER", icon: ScrollText },
  { id: "mathematics", label: "EXPLAIN THE MATHEMATICS", icon: Calculator },
  { id: "beginner", label: "BEGINNER EXPLANATION", icon: GraduationCap },
  { id: "engineering", label: "ENGINEERING IMPLICATIONS", icon: Wrench },
];

/**
 * Four explanation modes over one paper. Each result is cached per (paper,
 * mode) on the server, so switching back and forth is free after the first run.
 */
export function PaperExplainer({ paperId, aiLive }: { paperId: string; aiLive: boolean }) {
  const [active, setActive] = useState<Mode | null>(null);
  const [results, setResults] = useState<Partial<Record<Mode, string>>>({});
  const [busy, setBusy] = useState<Mode | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(mode: Mode) {
    setActive(mode);
    setError(null);
    if (results[mode]) return;

    setBusy(mode);
    try {
      const res = await fetch("/api/ai/paper", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paper_id: paperId, mode }),
      });
      const json = (await res.json()) as { content?: string; error?: string };
      if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
      setResults((prev) => ({ ...prev, [mode]: json.content ?? "" }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel accent="var(--color-violet)">
      <PanelHead
        title="AI ANALYSIS"
        meta={aiLive ? "LIVE MODEL" : "HEURISTIC"}
        actions={
          !aiLive ? <Chip accent="var(--color-amber)">NO AI_API_KEY</Chip> : null
        }
      />

      <div className="flex flex-wrap gap-1.5 border-b border-[var(--color-line)] p-2.5">
        {MODES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => run(id)}
            disabled={busy !== null}
            data-active={active === id}
            className="tn-btn"
            style={{ ["--accent" as string]: "var(--color-violet)" }}
          >
            {busy === id ? <Loader2 size={11} className="animate-spin" /> : <Icon size={11} />}
            {label}
          </button>
        ))}
      </div>

      {error ? (
        <ErrorState
          title="ANALYSIS FAILED"
          detail={error}
          onRetry={() => setError(null)}
          retryLabel="DISMISS"
          className="m-2"
        />
      ) : null}

      {active === null ? (
        <p className="tn-meta px-3 py-6 text-center">
          Choose an analysis mode above. Each one is generated once and cached.
        </p>
      ) : busy === active ? (
        <p className="tn-meta tn-caret px-3 py-6 !text-[var(--color-violet)]">ANALYZING PAPER</p>
      ) : (
        <div className="p-3">
          <Markdownish text={results[active] ?? ""} />
        </div>
      )}
    </Panel>
  );
}
