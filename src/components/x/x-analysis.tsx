"use client";

import { CheckCircle2, HelpCircle, Loader2, MessagesSquare, Scale } from "lucide-react";
import { useState } from "react";

import { Markdownish } from "@/components/article/markdownish";
import { Chip, Panel, PanelHead, SignalMeter } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import type { ThreadAnalysis, XSignificance } from "@/lib/types";

/**
 * DOES THIS MATTER? and ANALYZE THREAD.
 *
 * The four claim buckets are the point of this panel: a post from a vendor
 * account mixes measurable fact with positioning, and separating them is what
 * makes X usable as an engineering source rather than a hype feed. Everything
 * here is labelled AI ANALYSIS so it is never mistaken for verified reporting.
 */
export function XAnalysis({ articleId, aiLive }: { articleId: string; aiLive: boolean }) {
  const [mode, setMode] = useState<"none" | "significance" | "thread">("none");
  const [significance, setSignificance] = useState<XSignificance | null>(null);
  const [thread, setThread] = useState<ThreadAnalysis | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<"significance" | "thread" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(next: "significance" | "thread") {
    setMode(next);
    setError(null);
    setNote(null);
    if (next === "significance" && significance) return;
    if (next === "thread" && thread) return;

    setBusy(next);
    try {
      const res = await fetch("/api/ai/x-analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ article_id: articleId, mode: next }),
      });
      const json = (await res.json()) as {
        analysis?: XSignificance | ThreadAnalysis | null;
        note?: string | null;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);

      if (json.note) setNote(json.note);
      if (next === "significance") setSignificance((json.analysis as XSignificance) ?? null);
      else setThread((json.analysis as ThreadAnalysis) ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => run("significance")}
          disabled={busy !== null}
          data-active={mode === "significance"}
          className="tn-btn"
          style={{ ["--accent" as string]: "var(--color-magenta)" }}
        >
          {busy === "significance" ? (
            <Loader2 size={11} className="animate-spin" />
          ) : (
            <Scale size={11} />
          )}
          DOES THIS MATTER?
        </button>
        <button
          type="button"
          onClick={() => run("thread")}
          disabled={busy !== null}
          data-active={mode === "thread"}
          className="tn-btn"
          style={{ ["--accent" as string]: "var(--color-cyan)" }}
        >
          {busy === "thread" ? (
            <Loader2 size={11} className="animate-spin" />
          ) : (
            <MessagesSquare size={11} />
          )}
          ANALYZE THREAD
        </button>
        {!aiLive ? <Chip accent="var(--color-amber)">HEURISTIC MODE</Chip> : null}
      </div>

      {error ? (
        <ErrorState
          title="ANALYSIS FAILED"
          detail={error}
          onRetry={() => setError(null)}
          retryLabel="DISMISS"
        />
      ) : null}

      {mode === "significance" ? (
        <Panel accent="var(--color-magenta)">
          <PanelHead
            title="SIGNIFICANCE ASSESSMENT"
            icon={<Scale size={12} />}
            meta="AI ANALYSIS — NOT VERIFIED REPORTING"
            actions={
              significance ? <SignalMeter score={significance.significance} /> : undefined
            }
          />
          {busy === "significance" || !significance ? (
            <p className="tn-meta tn-caret px-3 py-6 !text-[var(--color-magenta)]">ASSESSING POST</p>
          ) : (
            <div className="flex flex-col">
              {significance.is_marketing ? (
                <p className="tn-hatch border-b border-[var(--color-line)] px-3 py-2 text-[12px] text-[var(--color-amber)]">
                  READS AS PROMOTION — the post is written to announce rather than to disclose
                  engineering detail. Weigh its claims accordingly.
                </p>
              ) : null}

              <Field label="WHY THIS SCORE" body={significance.why} />
              <Field label="TECHNICAL IMPACT" body={significance.technical_impact} />
              <Field label="INDUSTRY IMPACT" body={significance.industry_impact} />
              <Field label="WHAT TO WATCH NEXT" body={significance.what_to_watch} accent />

              <div className="grid gap-px border-t border-[var(--color-line)] bg-[var(--color-line)] sm:grid-cols-2">
                <Bucket
                  label="FACT"
                  hint="Specific and checkable"
                  items={significance.facts}
                  accent="var(--color-neon)"
                  icon={<CheckCircle2 size={10} />}
                />
                <Bucket
                  label="CLAIM"
                  hint="Asserted, not demonstrated here"
                  items={significance.claims}
                  accent="var(--color-cyan)"
                  icon={<HelpCircle size={10} />}
                />
                <Bucket
                  label="OPINION"
                  hint="Value judgement"
                  items={significance.opinions}
                  accent="var(--color-amber)"
                />
                <Bucket
                  label="SPECULATION"
                  hint="About the future or the possible"
                  items={significance.speculation}
                  accent="var(--color-violet)"
                />
              </div>
            </div>
          )}
        </Panel>
      ) : null}

      {mode === "thread" ? (
        <Panel accent="var(--color-cyan)">
          <PanelHead
            title="THREAD ANALYSIS"
            icon={<MessagesSquare size={12} />}
            meta={thread ? `${thread.post_count} POSTS` : "AI ANALYSIS"}
          />
          {busy === "thread" ? (
            <p className="tn-meta tn-caret px-3 py-6 !text-[var(--color-cyan)]">
              FETCHING AND ANALYZING THREAD
            </p>
          ) : note ? (
            <p className="tn-meta px-3 py-5">{note}</p>
          ) : !thread ? (
            <p className="tn-meta px-3 py-5">No thread analysis available.</p>
          ) : (
            <div className="flex flex-col">
              <div className="border-b border-[var(--color-line)] px-3 py-2.5">
                <p className="tn-label mb-1 !text-[var(--color-cyan)]">SUMMARY</p>
                <Markdownish text={thread.summary} />
              </div>
              <ListBlock label="TECHNICAL CLAIMS" items={thread.technical_claims} accent="var(--color-cyan)" />
              <ListBlock label="TECHNOLOGIES" items={thread.technologies} accent="var(--color-teal)" />
              <ListBlock label="CONCEPTS TO UNDERSTAND" items={thread.concepts} accent="var(--color-violet)" />
              <ListBlock
                label="UNSUPPORTED CLAIMS"
                items={thread.unsupported_claims}
                accent="var(--color-amber)"
                emptyNote="None identified — that is not the same as none present."
              />
              <ListBlock label="WHAT TO LEARN" items={thread.learning_topics} accent="var(--color-neon)" ordered />
              <ListBlock label="PROJECT IDEAS" items={thread.project_ideas} accent="var(--color-magenta)" />
            </div>
          )}
        </Panel>
      ) : null}
    </div>
  );
}

function Field({ label, body, accent }: { label: string; body: string; accent?: boolean }) {
  if (!body) return null;
  return (
    <div className="border-b border-[var(--color-line)] px-3 py-2.5">
      <p className={`tn-label mb-1 ${accent ? "!text-[var(--accent)]" : ""}`}>{label}</p>
      <p className="text-[12.5px] leading-relaxed text-[var(--color-text)]">{body}</p>
    </div>
  );
}

function Bucket({
  label,
  hint,
  items,
  accent,
  icon,
}: {
  label: string;
  hint: string;
  items: string[];
  accent: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="bg-[var(--color-abyss)] px-3 py-2.5" style={{ ["--accent" as string]: accent }}>
      <p className="tn-label mb-0.5 flex items-center gap-1.5 !text-[var(--accent)]">
        {icon}
        {label} · {items.length}
      </p>
      <p className="tn-label mb-1.5 !text-[9px] !normal-case !tracking-normal">{hint}</p>
      {items.length === 0 ? (
        <p className="tn-meta !text-[10px]">—</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((item, index) => (
            <li key={index} className="flex gap-1.5 text-[12px] leading-snug text-[var(--color-text-dim)]">
              <span className="shrink-0 text-[var(--accent)]">▸</span>
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ListBlock({
  label,
  items,
  accent,
  ordered = false,
  emptyNote,
}: {
  label: string;
  items: string[];
  accent: string;
  ordered?: boolean;
  emptyNote?: string;
}) {
  if (!items.length && !emptyNote) return null;
  return (
    <div
      className="border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
      style={{ ["--accent" as string]: accent }}
    >
      <p className="tn-label mb-1.5 !text-[var(--accent)]">{label}</p>
      {items.length === 0 ? (
        <p className="tn-meta !text-[11px]">{emptyNote}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((item, index) => (
            <li key={index} className="flex gap-2 text-[12.5px] leading-snug text-[var(--color-text-dim)]">
              <span className="tn-num shrink-0 text-[10px] text-[var(--accent)]">
                {ordered ? String(index + 1).padStart(2, "0") : "▸"}
              </span>
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
