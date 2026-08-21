"use client";

import { useEffect } from "react";

/**
 * Records that the article was opened. Fire-and-forget: the reading history
 * feeds the FOR YOU ranker, and a failed write is not worth interrupting the
 * reader over.
 */
export function ReadTracker({ articleId }: { articleId: string }) {
  useEffect(() => {
    const controller = new AbortController();
    // Small delay so a bounce (opened and immediately left) is not counted.
    const timer = setTimeout(() => {
      fetch("/api/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ article_id: articleId, event: "read" }),
        signal: controller.signal,
        keepalive: true,
      }).catch(() => {});
    }, 2500);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [articleId]);

  return null;
}
