import type { Article, CategoryId, TechnologySignal } from "@/lib/types";
import { clamp } from "@/lib/utils";

/**
 * TECHNOLOGY SIGNALS — trending technologies computed from the corpus.
 *
 * Momentum compares mentions in the trailing window against the window before
 * it. This is a real measurement of the feed, not a guess: if the number looks
 * low it is because the corpus is small, and the UI shows the raw counts next
 * to the percentage so the reader can judge it.
 */
export interface SignalOptions {
  /** Length of each comparison window, in days. */
  windowDays?: number;
  limit?: number;
  /** Tags appearing fewer times than this are ignored as noise. */
  minCount?: number;
}

export function computeSignals(
  articles: Article[],
  opts: SignalOptions = {},
): TechnologySignal[] {
  const windowDays = opts.windowDays ?? 7;
  const limit = opts.limit ?? 8;
  const minCount = opts.minCount ?? 2;

  const now = Date.now();
  const windowMs = windowDays * 86400_000;
  const recentCutoff = now - windowMs;
  const priorCutoff = now - 2 * windowMs;

  // Denominators for share of voice. Counted per article, not per tag mention,
  // so a topic's share answers "what fraction of everything published was about
  // this", which is the question raw counts cannot answer.
  let windowTotal = 0;
  let priorWindowTotal = 0;

  interface Bucket {
    recent: number;
    prior: number;
    categories: Map<CategoryId, number>;
    samples: string[];
  }
  const buckets = new Map<string, Bucket>();

  for (const article of articles) {
    const ts = new Date(article.published_at).getTime();
    if (Number.isNaN(ts) || ts < priorCutoff) continue;
    const isRecent = ts >= recentCutoff;

    if (isRecent) windowTotal++;
    else priorWindowTotal++;

    for (const tag of article.tags) {
      let bucket = buckets.get(tag);
      if (!bucket) {
        bucket = { recent: 0, prior: 0, categories: new Map(), samples: [] };
        buckets.set(tag, bucket);
      }
      if (isRecent) {
        bucket.recent++;
        if (bucket.samples.length < 5) bucket.samples.push(article.id);
      } else {
        bucket.prior++;
      }
      bucket.categories.set(article.category, (bucket.categories.get(article.category) ?? 0) + 1);
    }
  }

  const signals: TechnologySignal[] = [];
  for (const [topic, bucket] of buckets) {
    if (bucket.recent < minCount) continue;

    // With no prior mentions there is no ratio to report. Emitting a synthetic
    // percentage here was actively misleading: on a fresh corpus almost every
    // topic has an empty prior window, so the panel filled with identical-looking
    // "+99%" figures that measured nothing. `prior_count` lets the UI say NEW
    // instead of inventing a number.
    // Upside is capped at 100x rather than at 99%: clamping to 99 collapsed
    // everything from +140% to +2500% into an identical-looking "99%", which
    // destroyed exactly the ranking information the panel exists to show.
    // Display formatting switches to a multiplier past +200% — see formatMomentum.
    const momentum =
      bucket.prior === 0
        ? 0
        : clamp(((bucket.recent - bucket.prior) / bucket.prior) * 100, -95, 9900);

    const category =
      [...bucket.categories.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "ENGINEERING";

    signals.push({
      topic,
      count: bucket.recent,
      momentum: Math.round(momentum),
      prior_count: bucket.prior,
      category,
      sample_article_ids: bucket.samples,
      window_total: windowTotal,
      prior_window_total: priorWindowTotal,
    });
  }

  // Rank by a blend of volume and momentum so a single spike does not outrank
  // a technology that is consistently well covered.
  //
  // Momentum is bounded for ranking even though the stored value is not: a tag
  // going 1 → 26 mentions is +2500%, and letting that into the sort unweighted
  // pushed five-mention curiosities above forty-mention topics. The cap keeps
  // momentum worth at most ~60 points against volume's unbounded contribution,
  // which is the balance this ranking was written for.
  const RANK_MOMENTUM_CAP = 150;
  const rankScore = (s: TechnologySignal) =>
    s.count * 2 + Math.min(s.momentum, RANK_MOMENTUM_CAP) * 0.4;

  return signals.sort((a, b) => rankScore(b) - rankScore(a)).slice(0, limit);
}

/**
 * Compact, honest rendering of a momentum figure.
 *
 * Percentages stop being readable once growth is several-fold, so anything past
 * +200% is shown as a multiplier: "7 → 42 mentions" reads better as ×6.0 than
 * as +500%. Returns null when there is no prior window to compare against —
 * the caller shows NEW instead.
 */
export function formatMomentum(signal: Pick<TechnologySignal, "momentum" | "prior_count">):
  | { label: string; rising: boolean }
  | null {
  if (signal.prior_count === 0) return null;

  const rising = signal.momentum >= 0;
  if (signal.momentum >= 200) {
    return { label: `×${(1 + signal.momentum / 100).toFixed(1)}`, rising: true };
  }
  return { label: `${rising ? "↑" : "↓"}${Math.abs(signal.momentum)}%`, rising };
}

/**
 * SHARE OF VOICE — what fraction of everything published was about this topic.
 *
 * A deliberately separate metric from `momentum`, which stays exactly as it
 * was: raw mentions this window against raw mentions last window. The two
 * answer different questions and can legitimately disagree, so this does not
 * redefine the old number, it sits beside it.
 *
 * Why it is needed: raw momentum cannot distinguish a topic growing from the
 * whole corpus growing. On a feed that is still backfilling — where most of the
 * corpus was published in the last few days — every topic shows enormous
 * momentum, and topics whose coverage is genuinely collapsing can still read as
 * flat or rising. Normalising by the window totals removes that bias, because a
 * corpus that doubles moves both numerator and denominator.
 *
 * Returns null when either denominator is missing or zero. That is the honest
 * answer for a snapshot written before the totals were recorded, and for a
 * prior window with nothing in it — inventing 0% there would be a fabrication
 * of exactly the kind `prior_count` already exists to avoid.
 */
export interface ShareOfVoice {
  /** Percentage of the trailing window's articles carrying this topic. */
  now: number;
  /** The same for the preceding window. */
  prior: number;
  /** Change in percentage points. Negative means losing ground. */
  deltaPoints: number;
  /** Change relative to the prior share, as a percentage. */
  deltaPct: number;
  rising: boolean;
}

export function shareOfVoice(
  signal: Pick<
    TechnologySignal,
    "count" | "prior_count" | "window_total" | "prior_window_total"
  >,
): ShareOfVoice | null {
  const windowTotal = signal.window_total ?? 0;
  const priorTotal = signal.prior_window_total ?? 0;
  if (windowTotal <= 0 || priorTotal <= 0) return null;

  const now = (signal.count / windowTotal) * 100;
  const prior = (signal.prior_count / priorTotal) * 100;
  const deltaPoints = now - prior;

  return {
    now: Number(now.toFixed(1)),
    prior: Number(prior.toFixed(1)),
    deltaPoints: Number(deltaPoints.toFixed(1)),
    deltaPct: prior === 0 ? 0 : Math.round((deltaPoints / prior) * 100),
    rising: deltaPoints >= 0,
  };
}

/**
 * Compact rendering of a share-of-voice figure, e.g. "3.7% ↓78%".
 * Returns null when share is unmeasurable — the caller shows nothing.
 */
export function formatShare(
  signal: Pick<
    TechnologySignal,
    "count" | "prior_count" | "window_total" | "prior_window_total"
  >,
): { label: string; detail: string; rising: boolean } | null {
  const share = shareOfVoice(signal);
  if (!share) return null;

  const arrow = share.rising ? "↑" : "↓";
  return {
    label: `${share.now}%`,
    detail: `${arrow}${Math.abs(share.deltaPct)}% vs ${share.prior}%`,
    rising: share.rising,
  };
}

/** Per-category article volume, used by the dashboard category strip. */
export function categoryVolume(articles: Article[]): Array<{ category: CategoryId; count: number }> {
  const counts = new Map<CategoryId, number>();
  for (const article of articles) {
    counts.set(article.category, (counts.get(article.category) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);
}
