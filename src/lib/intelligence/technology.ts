import { tagKind, type TagKind } from "@/lib/ingest/classify";
import type { TopicVelocityPoint } from "@/lib/types";

import { shareOfVoice, type ShareOfVoice } from "./signals";

/**
 * Folds the raw velocity series into per-topic window statistics.
 *
 * The series from `topicVelocity` is one row per bucket per tag. The
 * intelligence page needs both shapes: the buckets, to draw how a topic moved,
 * and a two-window summary, to say whether it is gaining or losing ground.
 * Computing both from one query keeps the page to a single round trip and
 * guarantees the sparkline and the headline figure cannot disagree.
 *
 * Deliberately reuses `shareOfVoice` rather than reimplementing the ratio, so
 * this page and the dashboard's signals panel define "share" identically.
 */
export interface TopicWindowStats {
  tag: string;
  kind: TagKind;
  /** Mentions in the trailing half of the period. */
  count: number;
  /** Mentions in the preceding half. */
  prior_count: number;
  window_total: number;
  prior_window_total: number;
  /** Raw ratio, matching TechnologySignal.momentum. Null with no prior window. */
  momentum: number | null;
  share: ShareOfVoice | null;
  /** Per-bucket counts, oldest first, for the sparkline. */
  series: Array<{ bucket_start: string; mentions: number; bucket_total: number }>;
}

export interface FoldOptions {
  /**
   * Boundary between the two comparison windows. Buckets at or after this are
   * "now"; earlier ones are "prior". Passed in rather than derived so the page
   * and its tests agree on where the split falls.
   */
  splitAt: string;
  /** Topics with fewer than this many recent mentions are dropped as noise. */
  minCount?: number;
}

export function foldVelocity(
  points: TopicVelocityPoint[],
  opts: FoldOptions,
): TopicWindowStats[] {
  const minCount = opts.minCount ?? 2;

  interface Acc {
    count: number;
    prior_count: number;
    series: Map<string, { mentions: number; bucket_total: number }>;
  }
  const byTag = new Map<string, Acc>();

  // Bucket totals are a property of the bucket, not of any tag, so they are
  // accumulated once across the whole series rather than per topic.
  const bucketTotals = new Map<string, number>();

  for (const point of points) {
    bucketTotals.set(point.bucket_start, point.bucket_total);

    let acc = byTag.get(point.tag);
    if (!acc) {
      acc = { count: 0, prior_count: 0, series: new Map() };
      byTag.set(point.tag, acc);
    }
    if (point.bucket_start >= opts.splitAt) acc.count += point.mentions;
    else acc.prior_count += point.mentions;

    acc.series.set(point.bucket_start, {
      mentions: point.mentions,
      bucket_total: point.bucket_total,
    });
  }

  let windowTotal = 0;
  let priorWindowTotal = 0;
  for (const [bucket, total] of bucketTotals) {
    if (bucket >= opts.splitAt) windowTotal += total;
    else priorWindowTotal += total;
  }

  const allBuckets = [...bucketTotals.keys()].sort();

  return [...byTag.entries()]
    .filter(([, acc]) => acc.count >= minCount)
    .map(([tag, acc]) => {
      const stats = {
        count: acc.count,
        prior_count: acc.prior_count,
        window_total: windowTotal,
        prior_window_total: priorWindowTotal,
      };
      return {
        tag,
        kind: tagKind(tag),
        ...stats,
        // Null rather than 0 when there is no prior window: the same distinction
        // TechnologySignal.prior_count exists to preserve.
        momentum:
          acc.prior_count === 0
            ? null
            : Math.round(((acc.count - acc.prior_count) / acc.prior_count) * 100),
        share: shareOfVoice(stats),
        // Every bucket in the period, including the zeroes, so a sparkline shows
        // a gap as a gap instead of silently closing it up.
        series: allBuckets.map((bucket) => ({
          bucket_start: bucket,
          mentions: acc.series.get(bucket)?.mentions ?? 0,
          bucket_total: bucketTotals.get(bucket) ?? 0,
        })),
      };
    })
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * Topics that entered the corpus inside the window.
 *
 * "New" here means new *to this corpus*, which is a weaker claim than new to
 * the world — a technology can be a decade old and still appear here for the
 * first time because a feed just started covering it. The UI says so.
 */
/**
 * The set of tags that entered the corpus on or after `since`.
 *
 * Shares `emergingTopics`' definition of emergence rather than restating it, so
 * the intelligence page and the ranker cannot disagree about what is new.
 */
export function tagFirstSeenToEmerging(
  rows: Array<{ tag: string; first_seen_at: string; total_mentions: number }>,
  since: string,
): Set<string> {
  return new Set(
    emergingTopics(rows, { since, minMentions: 1, limit: Number.MAX_SAFE_INTEGER }).map(
      (row) => row.tag,
    ),
  );
}

export function emergingTopics<T extends { first_seen_at: string; total_mentions: number }>(
  rows: T[],
  opts: { since: string; minMentions?: number; limit?: number },
): T[] {
  const minMentions = opts.minMentions ?? 2;
  return rows
    .filter((row) => row.first_seen_at >= opts.since && row.total_mentions >= minMentions)
    .sort(
      (a, b) =>
        b.first_seen_at.localeCompare(a.first_seen_at) || b.total_mentions - a.total_mentions,
    )
    .slice(0, opts.limit ?? 10);
}
