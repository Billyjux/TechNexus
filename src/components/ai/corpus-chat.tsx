"use client";

import { BrainCircuit, CornerDownLeft, FileText, Loader2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Markdownish } from "@/components/article/markdownish";
import { Chip, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import type { CategoryId } from "@/lib/types";
import { relativeAge } from "@/lib/utils";

interface SourceRef {
  id: string;
  title: string;
  source_name: string;
  category: CategoryId;
  published_at: string;
  cited: boolean;
}

interface Turn {
  role: "user" | "assistant";
  content: string;
  sources?: SourceRef[];
  pending?: boolean;
  error?: boolean;
}

/** Example questions straight from the spec. */
const PROMPTS = [
  "What happened in robotics this week?",
  "What are the newest humanoid robot developments?",
  "Which companies are currently developing humanoid robots?",
  "What are the biggest developments in embedded AI?",
  "Which STM32 news appeared recently?",
  "What should I learn to build a humanoid robot?",
  "Compare NVIDIA Isaac with ROS 2",
  "Find recent developments in edge AI",
  "Summarize the most important semiconductor news this week",
];

/**
 * TECH//AI general intelligence mode.
 *
 * Answers are grounded in retrieved articles, and every answer shows the
 * articles it drew on — a research assistant you cannot audit is not useful.
 */
export function CorpusChat({ aiLive, initialQuery }: { aiLive: boolean; initialQuery?: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const autoRan = useRef(false);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns]);

  // A ?q= param (from the command palette) is asked automatically, once.
  useEffect(() => {
    if (initialQuery && !autoRan.current) {
      autoRan.current = true;
      void ask(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  async function ask(question: string) {
    const trimmed = question.trim();
    if (!trimmed || busy) return;

    setError(null);
    setInput("");
    setBusy(true);

    const history = turns
      .filter((t) => !t.error && !t.pending)
      .slice(-6)
      .map((t) => ({ role: t.role, content: t.content }));

    setTurns((prev) => [
      ...prev,
      { role: "user", content: trimmed },
      { role: "assistant", content: "", pending: true },
    ]);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: trimmed, history }),
      });
      const json = (await res.json()) as {
        content?: string;
        sources?: SourceRef[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);

      setTurns((prev) => {
        const next = [...prev];
        next[next.length - 1] = {
          role: "assistant",
          content: json.content ?? "",
          sources: json.sources ?? [],
        };
        return next;
      });
    } catch (err) {
      const message = (err as Error).message;
      setError(message);
      setTurns((prev) => {
        const next = [...prev];
        next[next.length - 1] = { role: "assistant", content: message, error: true };
        return next;
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      accent="var(--color-violet)"
      className="flex h-[calc(100dvh-190px)] min-h-[480px] flex-col"
    >
      <PanelHead
        title="TECH//AI — RESEARCH ASSISTANT"
        icon={<BrainCircuit size={12} />}
        meta={aiLive ? "GROUNDED IN YOUR CORPUS" : "HEURISTIC MODE"}
      />

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        {turns.length === 0 ? (
          <div className="p-4">
            <p className="tn-title mb-1 text-[15px]">
              Ask across everything the news engine has collected.
            </p>
            <p className="tn-meta mb-4 max-w-lg">
              Questions are answered from articles actually in the database. If the corpus does not
              cover something, the answer will say so rather than filling the gap.
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => ask(prompt)}
                  className="tn-row flex items-center gap-2 border border-[var(--color-line)] px-2.5 py-2 text-left text-[12.5px] text-[var(--color-text-dim)] transition-colors hover:text-[var(--color-text)]"
                  style={{ ["--accent" as string]: "var(--color-violet)" }}
                >
                  <Sparkles size={11} className="shrink-0 text-[var(--color-violet)]" />
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn, index) => <ChatTurn key={index} turn={turn} />)
        )}
      </div>

      {error ? (
        <ErrorState
          title="AI REQUEST FAILED"
          detail={error}
          onRetry={() => setError(null)}
          retryLabel="DISMISS"
          className="m-2"
        />
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="shrink-0 border-t border-[var(--color-line)] p-2"
      >
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={2}
            maxLength={1000}
            disabled={busy}
            placeholder="Ask about robotics, embedded, AI, semiconductors…"
            className="tn-input resize-none !py-2 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="tn-btn tn-btn-primary !h-[38px] !px-3"
            style={{ ["--accent" as string]: "var(--color-violet)" }}
            aria-label="Send"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <CornerDownLeft size={13} />}
          </button>
        </div>
      </form>
    </Panel>
  );
}

function ChatTurn({ turn }: { turn: Turn }) {
  if (turn.role === "user") {
    return (
      <div className="border-b border-[var(--color-line)] bg-[var(--color-panel-hi)]/60 px-4 py-3">
        <span className="tn-label !text-[var(--color-cyan)]">YOU</span>
        <p className="mt-1 text-[13.5px] text-[var(--color-text)]">{turn.content}</p>
      </div>
    );
  }

  return (
    <div className="border-b border-[var(--color-line)] px-4 py-3">
      <span
        className={`tn-label ${turn.error ? "!text-[var(--color-danger)]" : "!text-[var(--color-violet)]"}`}
      >
        {turn.error ? "ERROR" : "TECH//AI"}
      </span>

      {turn.pending ? (
        <p className="tn-meta tn-caret mt-2 !text-[var(--color-violet)]">
          RETRIEVING AND ANALYZING CORPUS
        </p>
      ) : (
        <>
          <div className="mt-2">
            <Markdownish text={turn.content} />
          </div>

          {turn.sources?.length ? (
            <div className="mt-3 border-t border-[var(--color-line)] pt-2">
              <p className="tn-label mb-1.5">
                RETRIEVED CONTEXT — {turn.sources.filter((s) => s.cited).length} CITED /{" "}
                {turn.sources.length} CONSIDERED
              </p>
              <ul className="flex flex-col gap-1">
                {turn.sources.map((source, index) => (
                  <li key={source.id} style={accentStyle(source.category)}>
                    <Link
                      href={`/article/${source.id}`}
                      className="flex items-start gap-2 py-0.5 text-[12px] text-[var(--color-text-dim)] transition-colors hover:text-[var(--color-text)]"
                    >
                      <span className="tn-num shrink-0 text-[10px] text-[var(--accent)]">
                        [{index + 1}]
                      </span>
                      <FileText size={10} className="mt-0.5 shrink-0 text-[var(--color-text-mute)]" />
                      <span className="min-w-0 flex-1 truncate">{source.title}</span>
                      {source.cited ? (
                        <Chip accent="var(--color-neon)" className="!text-[8px]">
                          CITED
                        </Chip>
                      ) : null}
                      <span className="tn-meta shrink-0 !text-[10px]">
                        {relativeAge(source.published_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
