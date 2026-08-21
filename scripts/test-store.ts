/**
 * DataStore contract tests.
 *
 *   npm run test:store
 *
 * Fast and offline — exercises store behaviour that the network-bound ingestion
 * test cannot isolate. Runs against the in-process store, which implements the
 * same DataStore interface as the Supabase repository, so the contract these
 * assert is the one both must honour.
 */
import { MemoryStore } from "../src/lib/db/memory-store";
import type { Article, TechEvent } from "../src/lib/types";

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

const now = new Date().toISOString();

function article(id: string, overrides: Partial<Article> = {}): Article {
  return {
    id,
    title: `Article ${id}`,
    url: `https://example.invalid/${id}`,
    source_id: "test-src",
    source_name: "Test Source",
    author: null,
    published_at: now,
    description: null,
    content: null,
    image_url: null,
    category: "ROBOTICS",
    tags: [],
    importance_score: 50,
    ai_summary: null,
    url_hash: `hash_${id}`,
    is_demo: false,
    source_type: "RSS",
    metadata: {},
    event_id: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function event(id: string): TechEvent {
  return {
    id,
    title: `Event ${id}`,
    summary: null,
    category: "ROBOTICS",
    tags: [],
    first_seen_at: now,
    last_update_at: now,
    member_count: 2,
    source_types: ["RSS", "WEBSITE"],
    verification: "CONFIRMED",
    importance_score: 70,
    created_at: now,
    updated_at: now,
  };
}

async function main() {
  const store = new MemoryStore();

  // --- ingestion idempotency ----------------------------------------------
  console.log("--- INGESTION IDEMPOTENCY ---");
  const first = await store.insertArticles([article("a1"), article("a2")]);
  check("first insert adds both", first === 2, `${first} added`);

  const again = await store.insertArticles([article("a1"), article("a2")]);
  check("re-inserting the same url_hash adds nothing", again === 0, `${again} added`);

  // A different id with a url_hash already present is still a duplicate: the
  // hash is the dedupe key, not the id.
  const sameHash = await store.insertArticles([article("a3", { url_hash: "hash_a1" })]);
  check("duplicate detected by url_hash, not id", sameHash === 0, `${sameHash} added`);

  const partial = await store.insertArticles([article("a1"), article("a4")]);
  check("mixed batch inserts only the new row", partial === 1, `${partial} added`);

  // --- event assignment ----------------------------------------------------
  console.log("\n--- EVENT ASSIGNMENT ---");
  await store.upsertTechEvents([event("evt_1")]);
  await store.assignArticlesToEvents(
    new Map([
      ["a1", "evt_1"],
      ["a2", "evt_1"],
    ]),
    ["a1", "a2", "a4"],
  );

  const clustered = await store.listArticles({ event_id: "evt_1", limit: 10 });
  check("members carry the event id", clustered.items.length === 2, `${clustered.items.length}`);
  const unclustered = await store.getArticle("a4");
  check("non-member keeps a null event id", unclustered?.event_id === null);

  // The core regression: a re-cluster that drops an article must clear it.
  console.log("\n--- RECLUSTER DROPS A MEMBER ---");
  await store.upsertTechEvents([event("evt_1")]);
  await store.assignArticlesToEvents(new Map([["a1", "evt_1"]]), ["a1", "a2", "a4"]);

  const a2 = await store.getArticle("a2");
  check("dropped article no longer points at the event", a2?.event_id === null,
    `event_id=${a2?.event_id}`);
  const stillClustered = await store.listArticles({ event_id: "evt_1", limit: 10 });
  check("event now lists exactly its remaining member", stillClustered.items.length === 1);

  // Articles outside the considered set must not be touched.
  console.log("\n--- SCOPE OF THE CLEAR ---");
  await store.insertArticles([article("old1")]);
  await store.upsertTechEvents([event("evt_old")]);
  await store.assignArticlesToEvents(new Map([["old1", "evt_old"]]), ["old1"]);
  check("older article assigned", (await store.getArticle("old1"))?.event_id === "evt_old");

  // A later pass over a newer window must leave the older assignment alone.
  await store.assignArticlesToEvents(new Map([["a1", "evt_1"]]), ["a1", "a2", "a4"]);
  check("assignment outside the considered window survives",
    (await store.getArticle("old1"))?.event_id === "evt_old");

  // --- orphan event pruning ------------------------------------------------
  console.log("\n--- ORPHAN EVENT PRUNING ---");
  await store.upsertTechEvents([event("evt_ghost")]);
  const beforePrune = await store.listTechEvents({ limit: 50 });
  check("ghost event was written", beforePrune.items.some((e) => e.id === "evt_ghost"));

  await store.assignArticlesToEvents(new Map([["a1", "evt_1"]]), ["a1", "a2", "a4"]);
  const afterPrune = await store.listTechEvents({ limit: 50 });
  check("event with no members is removed",
    !afterPrune.items.some((e) => e.id === "evt_ghost"));
  check("event with members is kept", afterPrune.items.some((e) => e.id === "evt_1"));
  check("event outside the window is kept", afterPrune.items.some((e) => e.id === "evt_old"));

  // --- summaries survive reclustering --------------------------------------
  console.log("\n--- SUMMARY PRESERVATION ---");
  await store.upsertTechEvents([{ ...event("evt_1"), summary: "an expensive AI summary" }]);
  await store.upsertTechEvents([event("evt_1")]); // recluster, no summary supplied
  const kept = await store.getTechEvent("evt_1");
  check("a generated summary is not lost on recluster",
    kept?.summary === "an expensive AI summary", kept?.summary ?? "null");

  // --- signals snapshot semantics ------------------------------------------
  console.log("\n--- SIGNALS SNAPSHOT ---");
  await store.replaceSignals([
    { topic: "ACTUATORS", count: 10, prior_count: 2, momentum: 400, category: "ROBOTICS", sample_article_ids: [] },
    { topic: "FADING", count: 3, prior_count: 9, momentum: -66, category: "AI", sample_article_ids: [] },
  ]);
  const s1 = await store.listSignals(10);
  check("signals written", s1.length === 2);
  check("computed_at stamped", s1.every((s) => Boolean(s.computed_at)));

  await store.replaceSignals([
    { topic: "ACTUATORS", count: 12, prior_count: 10, momentum: 20, category: "ROBOTICS", sample_article_ids: [] },
  ]);
  const s2 = await store.listSignals(10);
  check("snapshot replaces rather than merges", s2.length === 1, `${s2.length} row(s)`);
  check("topic that stopped trending is gone", !s2.some((s) => s.topic === "FADING"));
  check("surviving topic reflects the new numbers", s2[0].count === 12 && s2[0].prior_count === 10);

  // --- interaction recording ----------------------------------------------
  console.log("");
  console.log("--- INTERACTION RECORDING ---");
  await store.recordEvent("u1", "a1", "ROBOTICS", "read");
  await store.recordEvent("u1", null, "FPGA", "topic", "fpga");
  await store.recordEvent("u1", null, "AI", "search", null);
  const events = await store.listEvents("u1", 50);
  check("article and non-article interactions both persist", events.length === 3,
    `${events.length} events`);
  check("a non-article interaction stores no article id",
    events.some((e) => e.event === "topic" && e.article_id === null));
  check("its subject is retained",
    events.some((e) => e.event === "topic" && e.subject === "fpga"));
  check("a search stores no subject (the query is never kept)",
    events.some((e) => e.event === "search" && e.subject === null));
  check("readIds ignores interactions with no article",
    (await store.readIds("u1")).size === 1);

  // --- affinity snapshot ---------------------------------------------------
  console.log("");
  console.log("--- AFFINITY SNAPSHOT ---");
  await store.replaceAffinity("u1", [
    { topic: "ROBOTICS", kind: "category", score: 100, weight: 4, interactions: 6, last_interaction_at: now },
    { topic: "FPGA", kind: "category", score: 40, weight: 1.6, interactions: 2, last_interaction_at: now },
    { topic: "STM32", kind: "tag", score: 100, weight: 4, interactions: 6, last_interaction_at: now },
  ]);
  const affinity = await store.listAffinity("u1", 50);
  check("affinity rows persist", affinity.length === 3);
  check("both kinds are stored",
    affinity.some((a) => a.kind === "category") && affinity.some((a) => a.kind === "tag"));

  await store.replaceAffinity("u1", [
    { topic: "ROBOTICS", kind: "category", score: 100, weight: 5, interactions: 8, last_interaction_at: now },
  ]);
  const after = await store.listAffinity("u1", 50);
  check("the profile is replaced, not merged", after.length === 1, `${after.length} row(s)`);
  check("a decayed-out topic disappears", !after.some((a) => a.topic === "FPGA"));
  check("the surviving topic reflects new numbers", after[0].interactions === 8);

  const otherUser = await store.listAffinity("u2", 50);
  check("affinity is per-user", otherUser.length === 0);

  // --- declared stance -----------------------------------------------------
  console.log("");
  console.log("--- DECLARED STANCE ---");

  // Following a topic you have never opened must create the row. This is the
  // case the feature exists for, and the one a learned-score-only table cannot
  // represent at all.
  await store.setStance("u1", "category", "PHOTONICS", "followed");
  const declared = await store.listStances("u1");
  check("a stance can be declared on a topic with no history",
    declared.some((s) => s.topic === "PHOTONICS" && s.stance === "followed"));

  const photonics = (await store.listAffinity("u1", 50)).find((a) => a.topic === "PHOTONICS");
  check("a declaration is not scored as an interaction",
    photonics !== undefined && photonics.score === 0 && photonics.interactions === 0,
    `score ${photonics?.score}`);

  // A stance on a topic that IS scored must ride along with it.
  await store.setStance("u1", "category", "ROBOTICS", "muted");
  await store.replaceAffinity("u1", [
    { topic: "ROBOTICS", kind: "category", score: 100, weight: 5, interactions: 9, last_interaction_at: now },
  ]);

  const afterRefresh = await store.listAffinity("u1", 50);
  const robotics = afterRefresh.find((a) => a.topic === "ROBOTICS");
  check("a stance survives an affinity refresh of the same topic",
    robotics?.stance === "muted", String(robotics?.stance));
  check("the learned numbers still update underneath it",
    robotics?.interactions === 9);

  // The regression this design turns on: the refresh prunes everything it did
  // not just write, so a followed-but-unread topic would vanish on the very
  // next interaction the user recorded.
  const survivors = await store.listStances("u1");
  check("a stance-only topic is NOT pruned by the refresh",
    survivors.some((s) => s.topic === "PHOTONICS" && s.stance === "followed"),
    `${survivors.length} stance(s) kept`);

  // Clearing hands the topic back to the decay model.
  await store.setStance("u1", "category", "PHOTONICS", null);
  check("clearing a stance removes it from the declared set",
    !(await store.listStances("u1")).some((s) => s.topic === "PHOTONICS"));

  await store.replaceAffinity("u1", [
    { topic: "ROBOTICS", kind: "category", score: 100, weight: 5, interactions: 9, last_interaction_at: now },
  ]);
  check("a cleared topic is pruned like any other unscored row",
    !(await store.listAffinity("u1", 50)).some((a) => a.topic === "PHOTONICS"));

  check("stance is per-user", (await store.listStances("u2")).length === 0);

  // --- technology intelligence ---------------------------------------------
  console.log("");
  console.log("--- TECHNOLOGY INTELLIGENCE ---");

  // Synthetic tag names that cannot collide with the demo corpus the memory
  // store seeds itself with, so these assertions are exact rather than
  // "greater than whatever the seed happened to contain".
  const T1 = "ZZ_ALPHA";
  const T2 = "ZZ_BETA";
  const T3 = "ZZ_GAMMA";
  // Computed once. Calling this twice with the same argument would return
  // timestamps differing by milliseconds, which is enough to fail an equality
  // assertion for reasons that have nothing to do with the code under test.
  const clock = Date.now();
  const day = (n: number) => new Date(clock - n * 86400_000).toISOString();

  await store.insertArticles([
    // Two days, so bucketing is observable.
    article("iq1", { tags: [T1, T2], published_at: day(1), importance_score: 90 }),
    article("iq2", { tags: [T1, T2], published_at: day(1), importance_score: 70 }),
    article("iq3", { tags: [T1], published_at: day(2), importance_score: 60 }),
    // T3 appears only in the older half of the period.
    article("iq4", { tags: [T3], published_at: day(9), importance_score: 55 }),
    article("iq5", { tags: [T3], published_at: day(9), importance_score: 50 }),
    // Outside a 14-day period entirely — must not be counted.
    article("iq6", { tags: [T1], published_at: day(40), importance_score: 99 }),
  ]);

  const velocity = await store.topicVelocity({ days: 14, bucket: "day", limitTags: 60 });
  const t1Points = velocity.filter((p) => p.tag === T1);
  check("velocity buckets a tag by day",
    t1Points.length === 2, `${t1Points.length} bucket(s)`);
  check("each bucket carries its own mention count",
    t1Points.some((p) => p.mentions === 2) && t1Points.some((p) => p.mentions === 1),
    t1Points.map((p) => p.mentions).join(", "));
  check("articles outside the period are excluded",
    t1Points.reduce((sum, p) => sum + p.mentions, 0) === 3);
  check("bucket_total counts every article in the bucket, not just tagged ones",
    t1Points.every((p) => p.bucket_total >= p.mentions));
  check("the series is ordered by bucket",
    velocity.every((p, i) => i === 0 || p.bucket_start >= velocity[i - 1].bucket_start));
  check("limitTags caps the distinct topics returned",
    new Set((await store.topicVelocity({ days: 14, limitTags: 2 })).map((p) => p.tag)).size <= 2);

  const edges = await store.tagCooccurrence({ since: day(14), minCount: 2, limit: 40 });
  const pair = edges.find((e) => e.tag_a === T1 && e.tag_b === T2);
  check("co-occurrence finds a pair sharing articles", pair !== undefined);
  check("the pair count is the number of shared articles", pair?.pair_count === 2);
  check("pairs are emitted in sorted order, so each appears once",
    edges.every((e) => e.tag_a < e.tag_b));
  check("samples are ranked by importance, strongest first",
    pair?.sample_article_ids[0] === "iq1", pair?.sample_article_ids.join(", "));
  check("the minimum count filters weaker pairs",
    (await store.tagCooccurrence({ since: day(14), minCount: 3 }))
      .every((e) => e.pair_count >= 3));
  check("the limit is honoured",
    (await store.tagCooccurrence({ since: day(14), minCount: 1, limit: 2 })).length <= 2);

  const seen = await store.tagFirstSeen();
  const t1Seen = seen.find((s) => s.tag === T1);
  const t3Seen = seen.find((s) => s.tag === T3);
  check("first-seen covers every tag", t1Seen !== undefined && t3Seen !== undefined);
  // Emergence is a property of the whole corpus, not of a window: the 40-day-old
  // article is what makes this tag old, even though velocity ignores it.
  check("first seen is the oldest article, including outside any window",
    t1Seen!.first_seen_at === day(40), t1Seen?.first_seen_at);
  check("total mentions counts every article carrying the tag",
    t1Seen?.total_mentions === 4, `${t1Seen?.total_mentions}`);
  check("last seen is the newest", t1Seen!.last_seen_at > t1Seen!.first_seen_at);
  check("rows are ordered newest-arrival first",
    seen.every((row, i) => i === 0 || row.first_seen_at <= seen[i - 1].first_seen_at));
  check("a tag that only appears in the older half still reports its window",
    t3Seen?.total_mentions === 2 && t3Seen.first_seen_at === t3Seen.last_seen_at,
    `${t3Seen?.total_mentions} mention(s)`);
  check("samples are traceable back to articles",
    seen.every((s) => s.sample_article_ids.length > 0 && s.sample_article_ids.length <= 5));

  console.log(`\n${passed}/${passed + failed} checks passed.`);
  if (failed) {
    console.log(`Failed: ${failures.join(" | ")}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
