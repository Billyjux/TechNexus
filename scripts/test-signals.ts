/**
 * TECHNOLOGY SIGNALS tests.
 *
 *   npm run test:signals
 *
 * Offline and deterministic. `computeSignals` had no unit coverage before this
 * phase — only a live-network smoke report in test:ingest, which prints numbers
 * but asserts nothing about them.
 *
 * The centrepiece is the inversion suite. Raw momentum compares this window's
 * mention count against last window's, which cannot tell a topic growing apart
 * from the whole corpus growing. On the real corpus (612 articles, 73% of them
 * published in the last 7 days) that distinction decides the answer: four of
 * the top fifteen topics are shedding share of coverage while raw momentum
 * reports them as rising, and NVIDIA reads as flat while its share collapses by
 * 78%. These tests pin the real, observed numbers so the two metrics cannot
 * quietly be conflated again.
 */
import { computeSignals, formatMomentum, formatShare, shareOfVoice } from "../src/lib/intelligence/signals";
import type { Article, CategoryId } from "../src/lib/types";

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(label: string, condition: boolean, detail = "") {
  if (condition) {
    passed++;
    console.log(`OK   ${label}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed++;
    failures.push(label);
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

let seq = 0;
function article(tags: string[], ageDays: number, category: CategoryId = "ROBOTICS"): Article {
  const at = new Date(Date.now() - ageDays * 86400_000).toISOString();
  const id = `art_${++seq}`;
  return {
    id,
    title: `Article ${id}`,
    url: `https://example.invalid/${id}`,
    source_id: "src",
    source_name: "Src",
    author: null,
    published_at: at,
    description: null,
    content: null,
    image_url: null,
    category,
    tags,
    importance_score: 50,
    ai_summary: null,
    url_hash: `h_${id}`,
    is_demo: false,
    source_type: "RSS",
    metadata: {},
    event_id: null,
    created_at: at,
    updated_at: at,
  };
}

/** Builds `n` articles in the trailing (1 day old) or prior (10 days old) window. */
function fill(n: number, tags: string[], window: "now" | "prior"): Article[] {
  return Array.from({ length: n }, () => article(tags, window === "now" ? 1 : 10));
}

function main() {
  // --- the metric still measures what it always did ------------------------
  console.log("--- MOMENTUM (UNCHANGED SEMANTICS) ---");
  {
    const corpus = [...fill(10, ["STM32"], "now"), ...fill(5, ["STM32"], "prior")];
    const [signal] = computeSignals(corpus, { windowDays: 7, limit: 10 });
    check("counts the trailing window", signal.count === 10, `${signal.count}`);
    check("counts the prior window", signal.prior_count === 5, `${signal.prior_count}`);
    check("momentum is the raw ratio, unchanged", signal.momentum === 100, `${signal.momentum}%`);
  }
  {
    // A topic with no prior window still reports 0 momentum and prior_count 0,
    // which the UI renders as NEW rather than as a fabricated percentage.
    const [signal] = computeSignals(fill(4, ["VLA"], "now"), { windowDays: 7 });
    check("a topic new to the corpus reports no momentum",
      signal.momentum === 0 && signal.prior_count === 0);
    check("formatMomentum returns null so the UI can say NEW",
      formatMomentum(signal) === null);
  }
  {
    const corpus = [...fill(1, ["ESP32"], "now"), ...fill(9, ["ESP32"], "prior")];
    const [signal] = computeSignals(corpus, { windowDays: 7, minCount: 1 });
    check("a collapsing topic reports negative momentum", signal.momentum < 0, `${signal.momentum}%`);
  }

  // --- window totals -------------------------------------------------------
  console.log("\n--- WINDOW TOTALS ---");
  {
    const corpus = [
      ...fill(6, ["STM32"], "now"),
      ...fill(4, ["FPGA"], "now"),
      ...fill(5, ["STM32"], "prior"),
    ];
    const signals = computeSignals(corpus, { windowDays: 7, limit: 10, minCount: 1 });
    check("window_total counts articles, not tag mentions",
      signals.every((s) => s.window_total === 10),
      `${signals[0].window_total}`);
    check("prior_window_total counts the preceding window",
      signals.every((s) => s.prior_window_total === 5),
      `${signals[0].prior_window_total}`);
    check("both totals are identical across every signal in a run",
      new Set(signals.map((s) => s.window_total)).size === 1);
  }
  {
    // Articles outside both windows must not inflate the denominator.
    const corpus = [...fill(3, ["STM32"], "now"), ...[article(["STM32"], 90)]];
    const [signal] = computeSignals(corpus, { windowDays: 7, minCount: 1 });
    check("articles outside both windows are excluded from the totals",
      signal.window_total === 3 && signal.prior_window_total === 0,
      `${signal.window_total}/${signal.prior_window_total}`);
  }

  // --- share of voice ------------------------------------------------------
  console.log("\n--- SHARE OF VOICE ---");
  {
    // The corpus doubles and the topic doubles with it: raw momentum says +100%,
    // share of voice correctly says nothing changed.
    const corpus = [
      ...fill(20, ["STM32"], "now"),
      ...fill(80, ["OTHER"], "now"),
      ...fill(10, ["STM32"], "prior"),
      ...fill(40, ["OTHER"], "prior"),
    ];
    const signal = computeSignals(corpus, { windowDays: 7, limit: 10 })
      .find((s) => s.topic === "STM32")!;
    const share = shareOfVoice(signal)!;
    check("raw momentum reports growth when the corpus grew", signal.momentum === 100);
    check("share of voice reports no change",
      share.now === 20 && share.prior === 20 && share.deltaPoints === 0,
      `${share.prior}% -> ${share.now}%`);
  }
  {
    const unmeasurable = shareOfVoice({
      count: 5, prior_count: 2, window_total: null, prior_window_total: null,
    });
    check("share is unmeasurable without denominators", unmeasurable === null);
    check("share is unmeasurable when the prior window is empty",
      shareOfVoice({ count: 5, prior_count: 0, window_total: 10, prior_window_total: 0 }) === null);
    check("formatShare returns null rather than inventing a figure",
      formatShare({ count: 5, prior_count: 2, window_total: 0, prior_window_total: 0 }) === null);
  }

  // --- the inversion suite -------------------------------------------------
  // Reproduces the real corpus proportions measured on 2026-08-21:
  // 457 articles in the trailing 7 days against 87 in the preceding 7.
  console.log("\n--- INVERSIONS (REAL CORPUS PROPORTIONS) ---");
  {
    const NOW_TOTAL = 457;
    const PRIOR_TOTAL = 87;

    // Observed (tag, last7, prior7) from the live database.
    const observed: Array<[string, number, number]> = [
      ["RESEARCH", 85, 4],
      ["NVIDIA", 17, 15],
      ["TEACHING", 23, 6],
      ["PHYSICAL AI", 20, 5],
      ["EMBEDDED", 20, 6],
    ];

    const tagged = observed.flatMap(([tag, now, prior]) => [
      ...fill(now, [tag], "now"),
      ...fill(prior, [tag], "prior"),
    ]);
    // Untagged filler brings each window up to its real total, so the
    // denominators match the live corpus rather than the tagged subset.
    const taggedNow = observed.reduce((sum, [, n]) => sum + n, 0);
    const taggedPrior = observed.reduce((sum, [, , p]) => sum + p, 0);
    const corpus = [
      ...tagged,
      ...fill(NOW_TOTAL - taggedNow, ["FILLER"], "now"),
      ...fill(PRIOR_TOTAL - taggedPrior, ["FILLER"], "prior"),
    ];

    const signals = computeSignals(corpus, { windowDays: 7, limit: 40, minCount: 1 });
    const byTag = new Map(signals.map((s) => [s.topic, s]));

    check("the denominators match the live corpus",
      byTag.get("NVIDIA")!.window_total === NOW_TOTAL &&
        byTag.get("NVIDIA")!.prior_window_total === PRIOR_TOTAL,
      `${NOW_TOTAL}/${PRIOR_TOTAL}`);

    // RESEARCH is the control: genuinely rising on both metrics.
    {
      const s = byTag.get("RESEARCH")!;
      const share = shareOfVoice(s)!;
      check("RESEARCH rises on both metrics — a real surge",
        s.momentum > 0 && share.deltaPoints > 0,
        `momentum +${s.momentum}% · share ${share.prior}% -> ${share.now}%`);
    }

    // NVIDIA: raw momentum reads as roughly flat; share collapses.
    {
      const s = byTag.get("NVIDIA")!;
      const share = shareOfVoice(s)!;
      check("NVIDIA looks flat on raw momentum",
        s.momentum > 0 && s.momentum < 25, `+${s.momentum}%`);
      check("NVIDIA's share of coverage collapses",
        share.deltaPct <= -70, `${share.prior}% -> ${share.now}% (${share.deltaPct}%)`);
      check("the two metrics disagree on NVIDIA's direction",
        s.momentum > 0 && !share.rising);
    }

    // The three topics raw momentum reports as surging while they lose ground.
    for (const tag of ["TEACHING", "PHYSICAL AI", "EMBEDDED"]) {
      const s = byTag.get(tag)!;
      const share = shareOfVoice(s)!;
      check(`${tag}: raw momentum reports a large rise`,
        s.momentum >= 200, `+${s.momentum}%`);
      check(`${tag}: share of voice reports a decline`,
        share.deltaPoints < 0 && !share.rising,
        `${share.prior}% -> ${share.now}%`);
    }

    // Stated as a single property: this is the failure mode the metric exists
    // to correct, and it must stay visible if anyone re-tunes the windows.
    const inverted = ["TEACHING", "PHYSICAL AI", "EMBEDDED"].filter((tag) => {
      const s = byTag.get(tag)!;
      return s.momentum > 0 && !shareOfVoice(s)!.rising;
    });
    check("all three known inversions are reproduced",
      inverted.length === 3, inverted.join(", "));
  }

  // --- ranking is untouched by this phase ----------------------------------
  console.log("\n--- RANKING UNCHANGED ---");
  {
    // Share of voice is an additional reported metric, not a re-weighting. The
    // order computeSignals returns must be exactly what it was before.
    const corpus = [
      ...fill(40, ["BIG"], "now"),
      ...fill(35, ["BIG"], "prior"),
      ...fill(5, ["SPIKE"], "now"),
      ...fill(1, ["SPIKE"], "prior"),
    ];
    const signals = computeSignals(corpus, { windowDays: 7, limit: 10 });
    check("volume still outranks a small spike",
      signals[0].topic === "BIG", signals.map((s) => s.topic).join(" > "));
  }

  console.log(`\n${passed}/${passed + failed} checks passed.`);
  if (failed) {
    console.log(`Failed: ${failures.join(" | ")}`);
    process.exitCode = 1;
  }
}

main();
