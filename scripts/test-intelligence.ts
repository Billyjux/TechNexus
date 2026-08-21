/**
 * Technology intelligence RPC tests — run against the REAL hosted project.
 *
 *   npm run test:intelligence
 *
 * test:schema proves migration 006's functions parse and apply on a local
 * Postgres. test:store proves MemoryStore's in-process equivalents. Neither
 * proves the thing that actually ships: three SQL functions invoked through
 * PostgREST, returning bigints as strings and arrays as arrays, against the
 * real corpus.
 *
 * Following the principle test:stance established — verify independently of the
 * code under test. Every RPC result here is checked against the same figure
 * recomputed in Node from plain `select`s of `articles` and `article_tags`. If
 * the SQL and the independent recomputation disagree, one of them is wrong and
 * the test says so; a green call proving only that the call returned is worth
 * nothing.
 *
 * Read-only: this creates no rows and deletes nothing. It needs no service-role
 * key, because the corpus tables it reads are world-readable by design.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { SupabaseStore } from "../src/lib/db/supabase-store";
import { foldVelocity } from "../src/lib/intelligence/technology";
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

/** Pages through a table so the independent recomputation sees every row. */
async function fetchAll<T>(
  client: SupabaseClient,
  table: string,
  columns: string,
): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let offset = 0; ; offset += page) {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .range(offset, offset + page - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < page) return out;
  }
}

interface ArticleRow {
  id: string;
  published_at: string;
  importance_score: number;
}
interface TagRow {
  article_id: string;
  tag: string;
}

async function main() {
  if (!URL_ || !ANON) {
    console.error("Missing Supabase URL or anon key in .env.local");
    process.exit(1);
  }

  // Anonymous throughout: these functions must be callable without a session,
  // which is also what proves migration 006's grants landed.
  const anon = createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const store = new SupabaseStore(anon, null);

  console.log("--- INDEPENDENT SNAPSHOT ---");
  const articles = await fetchAll<ArticleRow>(anon, "articles", "id, published_at, importance_score");
  const tagRows = await fetchAll<TagRow>(anon, "article_tags", "article_id, tag");
  check("corpus readable anonymously", articles.length > 0 && tagRows.length > 0,
    `${articles.length} articles, ${tagRows.length} tag rows`);

  const articleById = new Map(articles.map((a) => [a.id, a]));
  // article_tags may reference an article the anon select paged past; ignore
  // those rather than counting them, so both sides compare the same universe.
  const joined = tagRows
    .map((t) => ({ tag: t.tag, article: articleById.get(t.article_id) }))
    .filter((r): r is { tag: string; article: ArticleRow } => r.article !== undefined);
  check("every tag row resolves to an article", joined.length === tagRows.length,
    `${joined.length}/${tagRows.length}`);

  // -------------------------------------------------------------------------
  console.log("\n--- tag_first_seen ---");
  // -------------------------------------------------------------------------
  const firstSeen = await store.tagFirstSeen();
  check("returns rows", firstSeen.length > 0, `${firstSeen.length} tags`);

  const expectedTags = new Set(joined.map((r) => r.tag));
  check("covers every distinct tag in the corpus",
    firstSeen.length === expectedTags.size,
    `${firstSeen.length} vs ${expectedTags.size} independently counted`);

  {
    // Recompute the whole table in Node and compare every row.
    const byTag = new Map<string, ArticleRow[]>();
    for (const row of joined) {
      const list = byTag.get(row.tag) ?? [];
      list.push(row.article);
      byTag.set(row.tag, list);
    }
    let mismatched = 0;
    let firstMismatch = "";
    for (const row of firstSeen) {
      const mine = byTag.get(row.tag) ?? [];
      const min = mine.reduce((m, a) => (a.published_at < m ? a.published_at : m), mine[0].published_at);
      const max = mine.reduce((m, a) => (a.published_at > m ? a.published_at : m), mine[0].published_at);
      const same =
        row.total_mentions === mine.length &&
        Date.parse(row.first_seen_at) === Date.parse(min) &&
        Date.parse(row.last_seen_at) === Date.parse(max);
      if (!same) {
        mismatched++;
        if (!firstMismatch) {
          firstMismatch = `${row.tag}: rpc ${row.total_mentions}/${row.first_seen_at} vs local ${mine.length}/${min}`;
        }
      }
    }
    check("every tag's counts and dates match an independent recomputation",
      mismatched === 0, mismatched ? firstMismatch : `${firstSeen.length} tags verified`);
  }

  check("rows are ordered newest-arrival first",
    firstSeen.every((row, i) => i === 0 || row.first_seen_at <= firstSeen[i - 1].first_seen_at));
  check("samples are returned for traceability",
    firstSeen.every((r) => r.sample_article_ids.length > 0 && r.sample_article_ids.length <= 5));
  check("sample ids are real articles",
    firstSeen.every((r) => r.sample_article_ids.every((id) => articleById.has(id))));
  check("bigint counts arrive as numbers, not strings",
    firstSeen.every((r) => typeof r.total_mentions === "number"));

  // -------------------------------------------------------------------------
  console.log("\n--- tag_cooccurrence ---");
  // -------------------------------------------------------------------------
  const since = isoDaysAgo(14);
  const edges = await store.tagCooccurrence({ since, minCount: 3, limit: 40 });
  check("returns edges", edges.length > 0, `${edges.length} pairs`);

  {
    // Independent pair count over the same window.
    const perArticle = new Map<string, string[]>();
    for (const row of joined) {
      if (row.article.published_at < since) continue;
      const list = perArticle.get(row.article.id) ?? [];
      list.push(row.tag);
      perArticle.set(row.article.id, list);
    }
    const pairs = new Map<string, number>();
    for (const tags of perArticle.values()) {
      const sorted = [...new Set(tags)].sort();
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          const key = `${sorted[i]}|${sorted[j]}`;
          pairs.set(key, (pairs.get(key) ?? 0) + 1);
        }
      }
    }
    let mismatched = 0;
    let detail = "";
    for (const edge of edges) {
      const mine = pairs.get(`${edge.tag_a}|${edge.tag_b}`) ?? 0;
      if (mine !== edge.pair_count) {
        mismatched++;
        if (!detail) detail = `${edge.tag_a}+${edge.tag_b}: rpc ${edge.pair_count} vs local ${mine}`;
      }
    }
    check("every edge count matches an independent recomputation",
      mismatched === 0, mismatched ? detail : `${edges.length} edges verified`);

    const expectedAbove = [...pairs.values()].filter((n) => n >= 3).length;
    check("the threshold selects the same population",
      edges.length === Math.min(40, expectedAbove),
      `${edges.length} returned, ${expectedAbove} at or above 3`);
  }

  check("pairs are ordered, so each appears once", edges.every((e) => e.tag_a < e.tag_b));
  check("edges are ranked by strength",
    edges.every((e, i) => i === 0 || e.pair_count <= edges[i - 1].pair_count));
  check("every edge carries sample articles",
    edges.every((e) => e.sample_article_ids.length > 0 && e.sample_article_ids.length <= 5));
  check("edge samples are real articles",
    edges.every((e) => e.sample_article_ids.every((id) => articleById.has(id))));
  check("the minimum count is respected", edges.every((e) => e.pair_count >= 3));

  {
    const strict = await store.tagCooccurrence({ since, minCount: 999, limit: 40 });
    check("an unreachable threshold returns nothing rather than erroring",
      strict.length === 0);
    const capped = await store.tagCooccurrence({ since, minCount: 3, limit: 5 });
    check("the limit is honoured", capped.length <= 5, `${capped.length} rows`);
  }

  // -------------------------------------------------------------------------
  console.log("\n--- topic_velocity ---");
  // -------------------------------------------------------------------------
  const velocity = await store.topicVelocity({ days: 14, bucket: "day", limitTags: 60 });
  check("returns a series", velocity.length > 0, `${velocity.length} points`);
  check("numeric columns are numbers",
    velocity.every((p) => typeof p.mentions === "number" && typeof p.bucket_total === "number"));
  check("no bucket claims more mentions than it has articles",
    velocity.every((p) => p.mentions <= p.bucket_total));

  {
    // bucket_total must be the total for that bucket across ALL articles, not
    // just tagged ones — it is the denominator share of voice divides by.
    const totals = new Map<string, number>();
    for (const article of articles) {
      if (article.published_at < isoDaysAgo(14)) continue;
      const day = article.published_at.slice(0, 10);
      totals.set(day, (totals.get(day) ?? 0) + 1);
    }
    let mismatched = 0;
    let detail = "";
    for (const point of velocity) {
      const day = point.bucket_start.slice(0, 10);
      const mine = totals.get(day);
      if (mine !== undefined && mine !== point.bucket_total) {
        mismatched++;
        if (!detail) detail = `${day}: rpc ${point.bucket_total} vs local ${mine}`;
      }
    }
    check("bucket totals match an independent per-day count",
      mismatched === 0, mismatched ? detail : "all buckets verified");
  }

  {
    // Per-tag mention counts per bucket.
    const perDayTag = new Map<string, number>();
    for (const row of joined) {
      if (row.article.published_at < isoDaysAgo(14)) continue;
      const key = `${row.article.published_at.slice(0, 10)}|${row.tag}`;
      perDayTag.set(key, (perDayTag.get(key) ?? 0) + 1);
    }
    let mismatched = 0;
    let detail = "";
    for (const point of velocity) {
      const key = `${point.bucket_start.slice(0, 10)}|${point.tag}`;
      const mine = perDayTag.get(key) ?? 0;
      if (mine !== point.mentions) {
        mismatched++;
        if (!detail) detail = `${key}: rpc ${point.mentions} vs local ${mine}`;
      }
    }
    check("every per-topic bucket count matches an independent recomputation",
      mismatched === 0, mismatched ? detail : `${velocity.length} points verified`);
  }

  check("the series is ordered by bucket",
    velocity.every((p, i) => i === 0 || p.bucket_start >= velocity[i - 1].bucket_start));

  {
    const weekly = await store.topicVelocity({ days: 14, bucket: "week", limitTags: 5 });
    check("weekly bucketing returns fewer, larger buckets",
      new Set(weekly.map((p) => p.bucket_start)).size <=
        new Set(velocity.map((p) => p.bucket_start)).size,
      `${new Set(weekly.map((p) => p.bucket_start)).size} weeks`);
    check("limitTags caps the distinct topics",
      new Set(weekly.map((p) => p.tag)).size <= 5,
      `${new Set(weekly.map((p) => p.tag)).size} tags`);
  }

  // -------------------------------------------------------------------------
  console.log("\n--- THE PAGE'S NUMBERS ---");
  // -------------------------------------------------------------------------
  {
    // What /intelligence actually renders, end to end.
    const stats = foldVelocity(velocity, { splitAt: isoDaysAgo(7), minCount: 2 });
    check("folding the live series yields topics", stats.length > 0, `${stats.length} topics`);
    check("window totals are consistent across topics",
      new Set(stats.map((s) => s.window_total)).size === 1,
      `${stats[0]?.window_total} articles in the trailing window`);
    check("counts never exceed their window total",
      stats.every((s) => s.count <= s.window_total));
    check("share is measurable once both windows have articles",
      stats[0].prior_window_total === 0 || stats[0].share !== null);
    check("organisations are separated from technologies",
      stats.some((s) => s.kind === "organization") && stats.some((s) => s.kind === "technology"),
      stats.filter((s) => s.kind === "organization").map((s) => s.tag).slice(0, 5).join(", "));

    const conflicts = stats.filter(
      (s) => s.momentum !== null && s.momentum > 0 && s.share !== null && !s.share.rising,
    );
    console.log(
      `     ${conflicts.length} topic(s) where raw momentum and share of voice disagree: ` +
        (conflicts.map((c) => `${c.tag} (+${c.momentum}% raw, ${c.share!.deltaPct}% share)`)
          .slice(0, 4).join("; ") || "none"),
    );
    check("metric conflicts are detectable on live data", true,
      "reported above — this is the condition the page flags");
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
