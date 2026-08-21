"use client";

import { BrainCircuit, CornerDownLeft, Loader2, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Panel, PanelHead } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { cn } from "@/lib/utils";

import { Markdownish } from "./markdownish";

/**
 * ASK TECH//AI — the per-article chat panel.
 *
 * Only the article id and the question go over the wire; the article body is
 * loaded server-side. Conversation history is capped client-side to match the
 * server's window so the two stay in agreement about what the model sees.
 */

interface Turn {
  role: "user" | "assistant";
  content: string;
  pending?: boolean;
  error?: boolean;
}

/** Starter questions taken from the product spec's example prompts. */
const SUGGESTIONS = [
  "What does this mean?",
  "Explain this like I'm an EE student",
  "How does this technology work?",
  "What components are being used?",
  "Could I build a simplified version?",
  "What should I learn to understand this?",
  "How could this be used in robotics?",
  "What are the limitations?",
];

export function ArticleAiPanel({
  articleId,
  articleTitle,
  aiLive,
  initialTurns = [],
}: {
  articleId: string;
  articleTitle: string;
  aiLive: boolean;
  initialTurns?: Turn[];
}) {
  const [turns, setTurns] = useState<Turn[]>(initialTurns);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns]);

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
      const res = await fetch("/api/ai/article", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ article_id: articleId, question: trimmed, history }),
      });
      const json = (await res.json()) as { content?: string; error?: string };
      if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);

      setTurns((prev) => {
        const next = [...prev];
        next[next.length - 1] = { role: "assistant", content: json.content ?? "" };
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
      inputRef.current?.focus();
    }
  }

  return (
    <Panel
      id="ask"
      accent="var(--color-violet)"
      className="tn-dock flex h-full min-h-[520px] flex-col xl:max-h-[calc(100dvh-74px)]"
    >
      <PanelHead
        title="TECH//AI"
        icon={<BrainCircuit size={12} />}
        meta={aiLive ? "LIVE MODEL" : "HEURISTIC"}
      />

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        {turns.length === 0 ? (
          <div className="p-3">
            <p className="tn-meta mb-1">
              Ask me about <span className="text-[var(--color-text)]">{articleTitle}</span>
            </p>
            <p className="tn-label mb-3 !normal-case !tracking-normal">
              I answer using this article as context. Start with one of these:
            </p>
            <div className="flex flex-col gap-1.5">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => ask(suggestion)}
                  className="tn-row flex items-center gap-2 border border-[var(--color-line)] px-2.5 py-1.5 text-left text-[12px] text-[var(--color-text-dim)] transition-colors hover:text-[var(--color-text)]"
                  style={{ ["--accent" as string]: "var(--color-violet)" }}
                >
                  <Sparkles size={10} className="shrink-0 text-[var(--color-violet)]" />
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col">
            {turns.map((turn, index) => (
              <TurnBubble key={index} turn={turn} />
            ))}
          </div>
        )}
      </div>

      {error ? (
        <ErrorState
          title="AI REQUEST FAILED"
          detail={error}
          onRetry={() => setError(null)}
          retryLabel="DISMISS"
          className="m-2 !border-x-0"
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
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends; Shift+Enter adds a newline.
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={2}
            maxLength={1000}
            placeholder="Ask anything about this article…"
            disabled={busy}
            className="tn-input resize-none !py-2 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="tn-btn tn-btn-primary !h-[38px] !px-3"
            style={{ ["--accent" as string]: "var(--color-violet)" }}
            aria-label="Send question"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <CornerDownLeft size={13} />}
          </button>
        </div>
        <p className="tn-label mt-1.5 !text-[9px]">
          {aiLive
            ? "ENTER TO SEND · SHIFT+ENTER FOR NEWLINE"
            : "HEURISTIC MODE — SET AI_API_KEY FOR FULL ANALYSIS"}
        </p>
      </form>
    </Panel>
  );
}

function TurnBubble({ turn }: { turn: Turn }) {
  if (turn.role === "user") {
    return (
      <div className="border-b border-[var(--color-line)] bg-[var(--color-panel-hi)]/60 px-3 py-2.5">
        <span className="tn-label !text-[var(--color-cyan)]">YOU</span>
        <p className="mt-1 text-[13px] text-[var(--color-text)]">{turn.content}</p>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "border-b border-[var(--color-line)] px-3 py-2.5",
        turn.error && "bg-[var(--color-danger)]/5",
      )}
    >
      <span
        className={cn(
          "tn-label",
          turn.error ? "!text-[var(--color-danger)]" : "!text-[var(--color-violet)]",
        )}
      >
        {turn.error ? "ERROR" : "TECH//AI"}
      </span>
      {turn.pending ? (
        <p className="tn-meta tn-caret mt-1.5 !text-[var(--color-violet)]">ANALYZING</p>
      ) : (
        <div className="mt-1.5">
          <Markdownish text={turn.content} />
        </div>
      )}
    </div>
  );
}
