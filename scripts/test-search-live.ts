/**
 * Search & entity discovery — live verification against the REAL project.
 *
 *   npm run test:search-live
 *
 * test:search proves the pure logic offline; test:schema proves migration 008
 * applies. Neither proves what ships: `search_papers` and `entity_profile`
 * invoked through PostgREST against the real corpus.
 *
 * Following the principle test:stance established, every RPC figure is checked
 * against the same quantity recomputed in Node from ordinary selects. A green
 * call that only proves the call returned is worth nothing.
 *
 * Read-only: creates nothing, deletes nothing, needs no service-role key. It
 * runs anonymously throughout, which also proves migration 008's grants landed
 * and that search still leaks no private data.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { SupabaseStore } from "../src/lib/db/supabase-store";
import { tagKind } from "../src/lib/ingest/classify";
import { resolveEntity } from "../src/lib/search";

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

interface ArticleRow {
  id: string;
  published_at: string;
  importance_score: number;
  category: string;
  event_id: string | null;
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

  const anon = createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const store = new SupabaseStore(anon, null);

  // -------------------------------------------------------------------------
  console.log("--- ANONYMOUS ACCESS ---");
  // -------------------------------------------------------------------------
  const fts = await anon.rpc("search_articles", { q: "NVIDIA", max_rows: 5 });
  check("anon can run search_articles", !fts.error && (fts.data?.length ?? 0) > 0,
    fts.error?.message);
  const pfts = await anon.rpc("search_papers", { q: "robot", max_rows: 5 });
  check("anon can run search_papers", !pfts.error && (pfts.data?.length ?? 0) > 0,
    pfts.error?.message);
  const ep = await anon.rpc("entity_profile", { p_tag: "NVIDIA" });
  check("anon can run entity_profile", !ep.error && (ep.data?.length ?? 0) > 0,
    ep.error?.message);

  for (const table of ["reading_history", "user_topic_affinity", "saved_articles", "profiles"]) {
    const p = await anon.from(table).select("*").limit(1);
    check(`search's anon client still reads no ${table}`, (p.data ?? []).length === 0);
  }

  // -------------------------------------------------------------------------
  console.log("\n--- PAPER FULL-TEXT SEARCH ---");
  // -------------------------------------------------------------------------
  interface PaperRow {
    id: string; title: string; abstract: string; authors: string[];
    topics: string[]; arxiv_id: string;
  }
  const papers = await fetchAll<PaperRow>(anon, "research_papers", "id, title, abstract, authors, topics, arxiv_id");
  check("papers readable anonymously", papers.length > 0, `${papers.length} papers`);

  {
    // Full-text must not lose anything the old ILIKE path found.
    const ilike = papers.filter(
      (p) => p.title.toLowerCase().includes("robot") || p.abstract.toLowerCase().includes("robot"),
    );
    const results = await store.listPapers({ query: "robot", limit: 200 });
    const ids = new Set(results.items.map((p) => p.id));
    const missed = ilike.filter((p) => !ids.has(p.id));
    check("full-text finds everything the ILIKE path found",
      missed.length === 0,
      missed.length ? `${missed.length} missed` : `${ilike.length} verified`);
  }

  {
    // And it reaches fields ILIKE never touched.
    const authorNeedle = papers.find((p) => p.authors.length > 0)?.authors[0];
    if (authorNeedle) {
      const surname = authorNeedle.split(/\s+/).pop()!;
      const byAuthor = await store.listPapers({ query: surname, limit: 50 });
      const expected = papers.filter((p) =>
        p.authors.some((a) => a.toLowerCase().includes(surname.toLowerCase())),
      );
      check("authors are searchable, which ILIKE could not do",
        byAuthor.items.length > 0 && expected.length > 0,
        `"${surname}" → ${byAuthor.items.length} (${expected.length} contain it)`);
    } else {
      check("authors are searchable, which ILIKE could not do", false, "no authored paper found");
    }

    const topic = papers.find((p) => p.topics.length > 0)?.topics[0];
    if (topic) {
      const byTopic = await store.listPapers({ query: topic, limit: 50 });
      check("topics are searchable", byTopic.items.length > 0, `"${topic}" → ${byTopic.items.length}`);
    }

    const arxivId = papers[0]?.arxiv_id;
    if (arxivId) {
      const byId = await store.listPapers({ query: arxivId, limit: 5 });
      check("an arXiv id finds its paper",
        byId.items.some((p) => p.arxiv_id === arxivId), arxivId);
    }
  }

  check("a nonsense paper query returns nothing",
    (await store.listPapers({ query: "zzzqqqxyz", limit: 10 })).items.length === 0);

  // -------------------------------------------------------------------------
  console.log("\n--- ENTITY PROFILE ---");
  // -------------------------------------------------------------------------
  const articles = await fetchAll<ArticleRow>(
    anon, "articles", "id, published_at, importance_score, category, event_id",
  );
  const tagRows = await fetchAll<TagRow>(anon, "article_tags", "article_id, tag");
  const articleById = new Map(articles.map((a) => [a.id, a]));

  const tagsByArticle = new Map<string, string[]>();
  for (const row of tagRows) {
    const list = tagsByArticle.get(row.article_id) ?? [];
    list.push(row.tag);
    tagsByArticle.set(row.article_id, list);
  }

  // Verify across several tags of different kinds, not just one.
  const sampleTags = ["NVIDIA", "ROBOTICS", "RASPBERRY PI", "GPU", "ROS 2"];
  let mismatches = 0;
  let detail = "";

  for (const tag of sampleTags) {
    const profile = await store.entityProfile(tag, { relatedLimit: 50, articleLimit: 50 });
    const tagged = tagRows
      .filter((r) => r.tag === tag)
      .map((r) => articleById.get(r.article_id))
      .filter((a): a is ArticleRow => a !== undefined);

    if (!profile) {
      if (tagged.length > 0) {
        mismatches++;
        if (!detail) detail = `${tag}: no profile but ${tagged.length} tagged articles`;
      }
      continue;
    }

    const published = tagged.map((a) => a.published_at).sort();
    const relatedExpected = new Map<string, number>();
    for (const a of tagged) {
      for (const other of new Set(tagsByArticle.get(a.id) ?? [])) {
        if (other === tag) continue;
        relatedExpected.set(other, (relatedExpected.get(other) ?? 0) + 1);
      }
    }

    const topExpected = [...tagged]
      .sort((x, y) => y.importance_score - x.importance_score || y.published_at.localeCompare(x.published_at))
      .slice(0, 50)
      .map((a) => a.id);

    const same =
      profile.article_count === tagged.length &&
      Date.parse(profile.first_seen_at!) === Date.parse(published[0]) &&
      Date.parse(profile.last_seen_at!) === Date.parse(published[published.length - 1]) &&
      profile.related.every((r) => relatedExpected.get(r.tag) === r.count) &&
      profile.top_article_ids[0] === topExpected[0];

    if (!same) {
      mismatches++;
      if (!detail) {
        detail = `${tag}: rpc ${profile.article_count} vs local ${tagged.length}`;
      }
    }
  }
  check("every sampled entity profile matches an independent recomputation",
    mismatches === 0, mismatches ? detail : `${sampleTags.length} tags verified`);

  {
    const nvidia = (await store.entityProfile("NVIDIA"))!;
    check("NVIDIA resolves as an organisation, not merely a word",
      resolveEntity("nvidia")?.tag === "NVIDIA" && tagKind("NVIDIA") === "organization");
    check("it carries a real article count", nvidia.article_count > 0, `${nvidia.article_count}`);
    check("it carries co-occurring tags", nvidia.related.length > 0,
      nvidia.related.slice(0, 4).map((r) => `${r.tag}:${r.count}`).join(" "));
    check("related tags are classifiable by tagKind",
      nvidia.related.every((r) => ["organization", "technology", "category"].includes(tagKind(r.tag))));
    check("counts never exceed the article count",
      nvidia.related.every((r) => r.count <= nvidia.article_count));
    check("windows are consistent",
      nvidia.articles_7d <= nvidia.article_count &&
        nvidia.articles_prior_7d <= nvidia.article_count);
    check("top articles are real articles",
      nvidia.top_article_ids.every((id) => articleById.has(id)));
    console.log(
      `     NVIDIA: ${nvidia.article_count} articles · ${nvidia.articles_7d} in 7d · ` +
        `${nvidia.related.length} related · ${nvidia.events.length} events`,
    );
  }

  check("a tag with no articles has no profile",
    (await store.entityProfile("ZZZ_NOT_A_TAG")) === null);

  // -------------------------------------------------------------------------
  console.log("\n--- EVENT SEARCH ---");
  // -------------------------------------------------------------------------
  const events = await store.listTechEvents({ limit: 500 });
  if (events.items.length) {
    const sample = events.items[0];
    const word = sample.title.split(/\s+/).find((w) => w.length > 5) ?? sample.title.slice(0, 6);
    const found = await store.searchEvents(word, 10);
    check("an event is found by a word from its title",
      found.some((e) => e.id === sample.id), `"${word}"`);

    if (sample.tags.length) {
      const byTag = await store.searchEvents(sample.tags[0], 10);
      check("an event is found by one of its tags",
        byTag.some((e) => e.id === sample.id), sample.tags[0]);
    }
    check("an unrelated query finds no event",
      (await store.searchEvents("zzzqqqxyz", 10)).length === 0);
    check("the limit is honoured", (await store.searchEvents("a", 2)).length <= 2);
  } else {
    check("events exist to search", false, "no events in the corpus");
  }

  // -------------------------------------------------------------------------
  console.log("\n--- ARTICLE SEARCH IS UNCHANGED ---");
  // -------------------------------------------------------------------------
  {
    // Pinning the measured counts from the Phase 8 inspection: article search
    // behaviour must not have shifted while papers and entities were added.
    const cases: Array<[string, number]> = [
      ["NVIDIA", 49],
      ["Raspberry Pi", 46],
      ["ROS 2", 20],
    ];
    for (const [q, expected] of cases) {
      const { data } = await anon.rpc("search_articles", { q, max_rows: 200 });
      const n = data?.length ?? 0;
      // Allow growth from ingestion, but never a loss of recall.
      check(`"${q}" still returns at least the measured baseline`,
        n >= expected, `${n} (baseline ${expected})`);
    }
    const partial = await anon.rpc("search_articles", { q: "nvid", max_rows: 50 });
    check("prefix matching is still absent, as documented",
      (partial.data?.length ?? 0) === 0);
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
