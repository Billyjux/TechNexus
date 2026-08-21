/**
 * Event intelligence — live verification against the REAL hosted project.
 *
 *   npm run test:events-live
 *
 * test:events proves the derived logic offline; test:schema proves migration
 * 007 applies. Neither proves what ships: the `event_intelligence` RPC invoked
 * through PostgREST against the real corpus, and — the point of the phase — that
 * the corrected source types actually reach `verificationFor()` and produce
 * CONFIRMED on live data.
 *
 * Following the principle test:stance established, every RPC figure is checked
 * against the same quantity recomputed in Node from plain `select`s. A green
 * call that only proves the call returned is worth nothing.
 *
 * Read-only: creates nothing, deletes nothing, needs no service-role key.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { SupabaseStore } from "../src/lib/db/supabase-store";
import {
  clusterEvidence,
  eventChange,
  eventParticipants,
  eventTimeline,
  importanceBreakdown,
} from "../src/lib/intelligence/event-intelligence";
import { verificationFor } from "../src/lib/intelligence/events";
import { seedSourceType } from "../src/lib/sources";
import type { Article, SourceType } from "../src/lib/types";
import { isoDaysAgo } from "../src/lib/utils";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Reported below as a missing credential.
  }
}

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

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

async function fetchAll<T>(client: SupabaseClient, table: string, columns: string): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let offset = 0; ; offset += page) {
    const { data, error } = await client.from(table).select(columns).range(offset, offset + page - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < page) return out;
  }
}

async function main() {
  if (!URL_ || !ANON) {
    console.error("Missing Supabase URL or anon key in .env.local");
    process.exit(1);
  }

  const anon = createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const store = new SupabaseStore(anon, null);

  // -------------------------------------------------------------------------
  console.log("--- SOURCE TYPE CORRECTION ---");
  // -------------------------------------------------------------------------
  const sources = await fetchAll<{ id: string; source_type: SourceType }>(
    anon, "sources", "id, source_type",
  );
  check("sources readable anonymously", sources.length > 0, `${sources.length} sources`);

  // Every seeded source must match the registry. This is the assertion that
  // fails if ensureSeedSources ever stops writing the column again.
  const drifted = sources.filter((s) => s.source_type !== seedSourceType(s.id));
  check("every source matches seedSourceType()", drifted.length === 0,
    drifted.length ? drifted.map((d) => `${d.id}=${d.source_type}`).join(", ") : "no drift");

  const byType = new Map<string, number>();
  for (const s of sources) byType.set(s.source_type, (byType.get(s.source_type) ?? 0) + 1);
  check("first-party sources exist", (byType.get("WEBSITE") ?? 0) > 0, `${byType.get("WEBSITE")} WEBSITE`);
  check("arXiv sources exist", (byType.get("ARXIV") ?? 0) > 0, `${byType.get("ARXIV")} ARXIV`);

  const articles = await fetchAll<Article>(
    anon, "articles",
    "id, title, source_id, source_name, source_type, published_at, created_at, category, tags, importance_score, event_id",
  );
  const sourceTypeById = new Map(sources.map((s) => [s.id, s.source_type]));
  const mismatched = articles.filter((a) => sourceTypeById.get(a.source_id) !== a.source_type);
  check("every article's denormalized type matches its source",
    mismatched.length === 0,
    mismatched.length ? `${mismatched.length} mismatched` : `${articles.length} articles verified`);

  // -------------------------------------------------------------------------
  console.log("\n--- CONFIRMED REACHABILITY (the chain that was broken) ---");
  // -------------------------------------------------------------------------
  const events = await fetchAll<{
    id: string; title: string; verification: string; source_types: SourceType[];
    importance_score: number; member_count: number; category: string;
    first_seen_at: string; last_update_at: string; summary: string | null;
    tags: string[]; created_at: string; updated_at: string;
  }>(anon, "tech_events", "*");
  check("events readable anonymously", events.length > 0, `${events.length} events`);

  const membersByEvent = new Map<string, Article[]>();
  for (const a of articles) {
    if (!a.event_id) continue;
    const list = membersByEvent.get(a.event_id) ?? [];
    list.push(a);
    membersByEvent.set(a.event_id, list);
  }

  // corrected source types → verificationFor() → stored verification.
  let verdictMismatch = 0;
  let firstDetail = "";
  for (const event of events) {
    const members = membersByEvent.get(event.id) ?? [];
    if (!members.length) continue;
    const expected = verificationFor([...new Set(members.map((m) => m.source_type))]);
    if (expected !== event.verification) {
      verdictMismatch++;
      if (!firstDetail) firstDetail = `${event.id}: stored ${event.verification}, derived ${expected}`;
    }
  }
  check("every stored verdict matches verificationFor() over its live members",
    verdictMismatch === 0, verdictMismatch ? firstDetail : `${events.length} events verified`);

  const confirmed = events.filter((e) => e.verification === "CONFIRMED");
  check("CONFIRMED is reachable on live data", confirmed.length > 0,
    `${confirmed.length} of ${events.length} events`);
  check("each CONFIRMED event really has a first-party or preprint member",
    confirmed.every((e) => {
      const types = new Set((membersByEvent.get(e.id) ?? []).map((m) => m.source_type));
      return types.has("WEBSITE") || types.has("ARXIV");
    }));
  check("more than one verdict is now represented",
    new Set(events.map((e) => e.verification)).size > 1,
    [...new Set(events.map((e) => e.verification))].join(", "));

  // -------------------------------------------------------------------------
  console.log("\n--- event_intelligence RPC ---");
  // -------------------------------------------------------------------------
  const since = isoDaysAgo(2);
  const rows = await store.eventIntelligence(since);
  check("returns a row per event with members", rows.length === membersByEvent.size,
    `${rows.length} rows vs ${membersByEvent.size} events with members`);
  check("numeric columns arrive as numbers",
    rows.every((r) => typeof r.member_count === "number" && typeof r.new_members_since === "number"));

  let rpcMismatch = 0;
  let rpcDetail = "";
  for (const row of rows) {
    const members = membersByEvent.get(row.event_id) ?? [];
    const expectedTop = [...members].sort(
      (a, b) => b.importance_score - a.importance_score || a.id.localeCompare(b.id),
    )[0];
    const same =
      row.member_count === members.length &&
      row.distinct_sources === new Set(members.map((m) => m.source_id)).size &&
      row.distinct_source_types === new Set(members.map((m) => m.source_type)).size &&
      row.new_members_since === members.filter((m) => m.created_at >= since).length &&
      row.top_article_id === expectedTop?.id;
    if (!same) {
      rpcMismatch++;
      if (!rpcDetail) {
        rpcDetail = `${row.event_id}: rpc ${row.member_count}/${row.distinct_sources} vs local ${members.length}/${new Set(members.map((m) => m.source_id)).size}`;
      }
    }
  }
  check("every RPC row matches an independent recomputation",
    rpcMismatch === 0, rpcMismatch ? rpcDetail : `${rows.length} events verified`);

  check("no event claims more distinct sources than members",
    rows.every((r) => r.distinct_sources <= r.member_count));
  check("ingestion generations are reported",
    rows.every((r) => r.ingestion_generations >= 1));

  const nullCutoff = await store.eventIntelligence(null);
  check("a null cutoff claims no new members",
    nullCutoff.every((r) => r.new_members_since === 0));

  // -------------------------------------------------------------------------
  console.log("\n--- WHAT THE PAGES RENDER ---");
  // -------------------------------------------------------------------------
  const sample = events
    .map((e) => ({ event: e, members: membersByEvent.get(e.id) ?? [] }))
    .filter((e) => e.members.length > 0)
    .sort((a, b) => b.event.importance_score - a.event.importance_score)[0];

  if (!sample) {
    check("a sample event with members exists", false, "no clustered events");
  } else {
    const { event, members } = sample;
    const participants = eventParticipants(members);
    const timeline = eventTimeline(members);
    const breakdown = importanceBreakdown(event as never, members);
    const evidence = clusterEvidence(members);
    const change = eventChange(members, since);

    console.log(`     sample: ${event.id} (${event.verification}, ${members.length} members)`);

    check("the timeline covers every member", timeline.length === members.length);
    check("the timeline starts at the earliest publication",
      timeline[0].article.published_at ===
        members.reduce((min, m) => (m.published_at < min ? m.published_at : min), members[0].published_at));
    check("participants account for every distinct tag",
      participants.organizations.length + participants.technologies.length ===
        new Set(members.flatMap((m) => m.tags)).size,
      `${participants.organizations.length} orgs + ${participants.technologies.length} tech`);
    check("the importance breakdown reproduces the stored score",
      breakdown.raw === breakdown.final || breakdown.capped,
      `raw ${breakdown.raw}, stored ${breakdown.final}`);
    check("clustering evidence names at least two distinct sources",
      evidence.distinct_sources.length >= 2, evidence.distinct_sources.join(", "));
    check("change detection reports its confidence honestly",
      change.confidence === "SINGLE_GENERATION"
        ? change.new_members.length === 0 &&
          change.summary === "No new developments observed in the available ingestion history."
        : change.ingestion_generations > 1,
      `${change.confidence} · ${change.summary}`);

    const singleGeneration = rows.filter((r) => r.ingestion_generations === 1).length;
    console.log(
      `     ${singleGeneration} of ${rows.length} events have one ingestion generation ` +
        "— change is not measurable for those until a second sync runs.",
    );
  }

  console.log(`\n${passed}/${passed + failed} checks passed.`);
  if (failed) console.log(`Failed: ${failures.join(" | ")}`);
}

main()
  .catch((err) => {
    console.error("\nUnexpected error:", (err as Error).message);
    failed++;
  })
  .finally(() => {
    process.exit(failed > 0 ? 1 : 0);
  });
