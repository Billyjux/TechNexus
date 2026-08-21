/**
 * End-to-end smoke test for the ingestion pipeline against live feeds.
 *
 *   npm run test:ingest
 *
 * Runs fetch → parse → classify → score → dedupe → store into the in-process
 * store and prints what came back, so regressions in parsing or classification
 * are visible without spinning up the app.
 */
import { MemoryStore } from "../src/lib/db/memory-store";
import { runIngestion } from "../src/lib/ingest";
import { signalBand } from "../src/lib/ingest/score";
import { formatMomentum } from "../src/lib/intelligence/signals";
import { relativeAge } from "../src/lib/utils";

async function main() {
const store = new MemoryStore();

const before = await store.totalArticles();
console.log(`Corpus before ingestion: ${before} (demo seed)\n`);

const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const report = await runIngestion(store, only.length ? { sourceIds: only } : {});

console.log("SOURCE RESULTS");
console.log("-".repeat(96));
for (const r of report.results) {
  const flag = r.status === "ONLINE" ? "OK  " : r.status === "DEGRADED" ? "WARN" : "FAIL";
  console.log(
    `${flag} ${r.source_id.padEnd(28)} fetched=${String(r.fetched).padStart(3)} ` +
      `added=${String(r.added).padStart(3)} papers=${String(r.papers).padStart(3)} ` +
      `${String(r.duration_ms).padStart(6)}ms ${r.error ?? ""}`,
  );
}

console.log(
  `\n${report.sources_ok}/${report.sources_total} sources online · ` +
    `${report.articles_added} articles · ${report.papers_added} papers · ${report.duration_ms}ms`,
);

// Idempotency: a second pass over the same feeds must add (almost) nothing.
const second = await runIngestion(store, only.length ? { sourceIds: only } : {});
console.log(`Second pass added ${second.articles_added} articles (dedupe check — expect ~0)\n`);

const top = await store.listArticles({ limit: 15, rank: "signal" });
console.log("TOP SIGNAL");
console.log("-".repeat(96));
for (const a of top.items) {
  console.log(
    `${String(a.importance_score).padStart(3)} ${signalBand(a.importance_score).padEnd(8)} ` +
      `${a.category.padEnd(17)} ${relativeAge(a.published_at).padStart(4)} ` +
      `${a.source_name.slice(0, 18).padEnd(18)} ${a.title.slice(0, 62)}`,
  );
  console.log(`${" ".repeat(12)}tags: ${a.tags.join(" · ") || "(none)"}`);
}

const all = await store.listArticles({ limit: 1000 });
const byCategory = new Map<string, number>();
for (const a of all.items) byCategory.set(a.category, (byCategory.get(a.category) ?? 0) + 1);
console.log("\nCATEGORY DISTRIBUTION");
console.log("-".repeat(48));
for (const [cat, count] of [...byCategory.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`${cat.padEnd(20)} ${String(count).padStart(4)}  ${"█".repeat(Math.min(40, count))}`);
}

const untagged = all.items.filter((a) => a.tags.length === 0).length;
const undated = all.items.filter((a) => !a.published_at).length;
console.log(`\nTotal: ${all.total} · untagged: ${untagged} · undated: ${undated}`);

// --- TECH//EVENT clustering -------------------------------------------------
const events = await store.listTechEvents({ limit: 25 });
console.log(`\nTECH//EVENT CLUSTERS — ${events.total} detected`);
console.log("-".repeat(96));
for (const event of events.items) {
  console.log(
    `${String(event.importance_score).padStart(3)} ${event.verification.padEnd(13)} ` +
      `${String(event.member_count).padStart(2)} items [${event.source_types.join("/")}] ${event.title.slice(0, 60)}`,
  );
  const members = await store.listArticles({ event_id: event.id, limit: 10 });
  for (const member of members.items) {
    console.log(
      `      · ${member.source_type.padEnd(8)} ${member.source_name.slice(0, 26).padEnd(26)} ${member.title.slice(0, 52)}`,
    );
  }
}

const clustered = (await store.listArticles({ limit: 2000 })).items.filter((a) => a.event_id);
console.log(
  `\n${clustered.length}/${all.total} articles clustered into ${events.total} events ` +
    `(${Math.round((clustered.length / Math.max(all.total, 1)) * 100)}% — singletons stay unclustered by design)`,
);

// --- materialized TECHNOLOGY SIGNALS ---------------------------------------
// Written by the ingestion run rather than recomputed per dashboard request.
const signals = await store.listSignals(12);
console.log(`\nTECHNOLOGY SIGNALS — ${signals.length} materialized`);
console.log("-".repeat(72));
for (const signal of signals) {
  // prior_count === 0 means there is no preceding window to compare against,
  // so the UI shows NEW rather than a fabricated percentage.
  const formatted = formatMomentum(signal);
  const trend = (formatted?.label ?? "NEW").padStart(6);
  console.log(
    `${signal.topic.padEnd(24)} ${String(signal.count).padStart(3)} now / ` +
      `${String(signal.prior_count).padStart(3)} prior  ${trend}  ${signal.category}`,
  );
}
if (signals.length === 0) console.log("(none — corpus too small to measure momentum)");
const stamped = signals.filter((s) => s.computed_at).length;
const brandNew = signals.filter((s) => s.prior_count === 0).length;
console.log(
  `computed_at set on ${stamped}/${signals.length} · ` +
    `${brandNew} shown as NEW (no prior window) · ${signals.length - brandNew} with measured momentum`,
);

// --- topics projection ------------------------------------------------------
const topics = await store.listTopics();
const orphans = topics.filter(
  (t) => t.parent_id !== null && !topics.some((p) => p.id === t.parent_id),
);
console.log(`\nTOPICS PROJECTION — ${topics.length} nodes, ${orphans.length} orphaned parents`);
if (orphans.length) {
  console.log(`  orphans: ${orphans.map((o) => `${o.id}->${o.parent_id}`).join(", ")}`);
}
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
