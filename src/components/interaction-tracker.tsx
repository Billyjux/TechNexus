"use client";

import { useEffect } from "react";

/**
 * Records a non-article interaction for the personalization engine.
 *
 * Fire-and-forget: a lost signal is not worth interrupting the page over. The
 * short delay filters out bounces — landing on a topic and immediately leaving
 * is not evidence of interest, and counting it would make the profile noisier
 * the more you browse.
 *
 * The payload carries an identifier, never free text. For a search, only the
 * query is sent so the server can derive categories from it; the server records
 * those categories and discards the text.
 */
type Payload =
  | { event: "topic"; topic: string }
  | { event: "paper"; paper_id: string }
  | { event: "search"; query: string };

export function InteractionTracker({
  payload,
  delayMs = 2500,
}: {
  payload: Payload;
  delayMs?: number;
}) {
  // Serialized so the effect re-runs when the subject changes, not on every
  // render of an object literal with the same contents.
  const key = JSON.stringify(payload);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: key,
        signal: controller.signal,
        keepalive: true,
      }).catch(() => {});
    }, delayMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, delayMs]);

  return null;
}
