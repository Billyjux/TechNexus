/**
 * Event intelligence tests.
 *
 *   npm run test:events
 *
 * Offline and deterministic. Covers the derived event layer added in Phase 6
 * plus the source-type correction that unblocked it.
 *
 * The load-bearing case is the verification ladder. `verificationFor()` was
 * always correct and always unit-tested, but every seeded source was written to
 * the database without its `source_type`, so it received the column default of
 * 'RSS'. CONFIRMED — which requires a WEBSITE or ARXIV member — was therefore
 * unreachable, and all six live events reported the same verdict. These tests
 * pin the whole chain: registry → source rows → article rows → verificationFor
 * → CONFIRMED.
 */
import { MemoryStore } from "../src/lib/db/memory-store";
import {
  clusterEvidence,
  eventChange,
  eventParticipants,
  eventTimeline,
  importanceBreakdown,
} from "../src/lib/intelligence/event-intelligence";
import { clusterArticles, verificationFor } from "../src/lib/intelligence/events";
import { seedSourceType } from "../src/lib/sources";
import type { Article, SourceType, TechEvent } from "../src/lib/types";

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

const CLOCK = Date.now();
const at = (hoursAgo: number) => new Date(CLOCK - hoursAgo * 3600_000).toISOString();

let seq = 0;
function article(over: Partial<Article> = {}): Article {
  const id = over.id ?? `ev_${++seq}`;
  const stamp = over.published_at ?? at(0);
  return {
    id,
    title: `Article ${id}`,
    url: `https://example.invalid/${id}`,
    source_id: "src-a",
    source_name: "Source A",
    author: null,
    published_at: stamp,
    description: null,
    content: null,
    image_url: null,
    category: "ROBOTICS",
    tags: [],
    importance_score: 50,
    ai_summary: null,
    url_hash: `h_${id}`,
    is_demo: false,
    source_type: "RSS",
    metadata: {},
    event_id: null,
    created_at: stamp,
    updated_at: stamp,
    ...over,
  };
}

function techEvent(over: Partial<TechEvent> = {}): TechEvent {
  return {
    id: "evt_test",
    title: "Test event",
    summary: null,
    category: "ROBOTICS",
    tags: [],
    first_seen_at: at(10),
    last_update_at: at(0),
    member_count: 2,
    source_types: ["RSS"],
    verification: "CORROBORATED",
    importance_score: 60,
    created_at: at(10),
    updated_at: at(0),
    ...over,
  };
}

async function main() {
  // --- the registry -------------------------------------------------------
  console.log("--- SOURCE TYPE REGISTRY ---");
  check("arXiv feeds are ARXIV", seedSourceType("arxiv-robotics") === "ARXIV");
  check("first-party blogs are WEBSITE", seedSourceType("nvidia-blog") === "WEBSITE");
  check("raspberrypi is first-party", seedSourceType("raspberrypi") === "WEBSITE");
  check("third-party news stays RSS", seedSourceType("hackaday") === "RSS");
  check("an unknown id defaults to RSS", seedSourceType("not-a-real-source") === "RSS");

  // --- verification ladder ------------------------------------------------
  console.log("\n--- VERIFICATION LADDER ---");
  check("RSS alone is CORROBORATED", verificationFor(["RSS"]) === "CORROBORATED");
  check("RSS + RSS is still CORROBORATED",
    verificationFor(["RSS", "RSS"]) === "CORROBORATED");
  check("a first-party member CONFIRMS",
    verificationFor(["RSS", "WEBSITE"]) === "CONFIRMED");
  check("a preprint member CONFIRMS", verificationFor(["RSS", "ARXIV"]) === "CONFIRMED");
  check("X alone stays EARLY_SIGNAL", verificationFor(["X"]) === "EARLY_SIGNAL");

  // The regression the whole correction exists to prevent: when every source
  // reports RSS, CONFIRMED cannot be produced no matter what is in the corpus.
  const allRss: SourceType[] = ["RSS", "RSS", "RSS"];
  check("with every source mislabelled RSS, CONFIRMED is unreachable",
    verificationFor(allRss) !== "CONFIRMED");

  // --- store reconciliation ----------------------------------------------
  console.log("\n--- SOURCE TYPE RECONCILIATION ---");
  {
    const store = new MemoryStore();
    await store.ensureSeedSources();

    // Break it the way the database was broken, then prove the repair.
    const sources = await store.listSources();
    const arxiv = sources.find((s) => s.id === "arxiv-robotics")!;
    const website = sources.find((s) => s.id === "nvidia-blog")!;
    await store.updateSource(arxiv.id, { source_type: "RSS" });
    await store.updateSource(website.id, { source_type: "RSS" });

    await store.insertArticles([
      article({ id: "rec_1", source_id: arxiv.id, source_type: "RSS", url_hash: "h_rec1" }),
      article({ id: "rec_2", source_id: website.id, source_type: "RSS", url_hash: "h_rec2" }),
    ]);

    const first = await store.reconcileSourceTypes();
    check("reconciliation repairs the broken sources", first.sources >= 2, `${first.sources}`);
    check("reconciliation repairs the denormalized articles",
      first.articles >= 2, `${first.articles}`);

    const after = await store.listSources();
    check("the arXiv feed is ARXIV again",
      after.find((s) => s.id === arxiv.id)?.source_type === "ARXIV");
    check("the first-party blog is WEBSITE again",
      after.find((s) => s.id === website.id)?.source_type === "WEBSITE");

    const repaired = await store.getArticle("rec_1");
    check("the article inherited the corrected type", repaired?.source_type === "ARXIV",
      repaired?.source_type);

    const second = await store.reconcileSourceTypes();
    check("reconciliation is idempotent",
      second.sources === 0 && second.articles === 0,
      `${second.sources}/${second.articles}`);
  }

  // --- CONFIRMED reachability, end to end ---------------------------------
  console.log("\n--- CONFIRMED REACHABILITY ---");
  {
    const store = new MemoryStore();
    await store.ensureSeedSources();
    const sources = await store.listSources();
    const website = sources.find((s) => s.id === "raspberrypi")!;

    // Two reports of the same story: one third-party, one first-party. The
    // headline overlap is what lets the clusterer group them.
    const members = [
      article({
        id: "cf_1",
        url_hash: "h_cf1",
        title: "Raspberry Pi Compute Module gets official programming jig",
        source_id: "hackaday",
        source_name: "Hackaday",
        source_type: "RSS",
        published_at: at(6),
        tags: ["RASPBERRY PI"],
        importance_score: 60,
      }),
      article({
        id: "cf_2",
        url_hash: "h_cf2",
        title: "Official programming jig for the Compute Module, from Raspberry Pi",
        source_id: website.id,
        source_name: website.name,
        source_type: website.source_type,
        published_at: at(3),
        tags: ["RASPBERRY PI"],
        importance_score: 55,
      }),
    ];

    const { events } = clusterArticles(members);
    check("two sources on one story form an event", events.length === 1,
      `${events.length} event(s)`);
    check("the event is CONFIRMED by the first-party member",
      events[0]?.verification === "CONFIRMED", events[0]?.verification);
    check("its source types record both origins",
      new Set(events[0]?.source_types).has("WEBSITE") &&
        new Set(events[0]?.source_types).has("RSS"),
      events[0]?.source_types.join(", "));

    // The same two reports with the pre-correction labelling.
    const broken = clusterArticles(members.map((m) => ({ ...m, source_type: "RSS" as SourceType })));
    check("the same story reads CORROBORATED when source types are wrong",
      broken.events[0]?.verification === "CORROBORATED",
      broken.events[0]?.verification);
  }

  // --- importance breakdown -----------------------------------------------
  console.log("\n--- IMPORTANCE BREAKDOWN ---");
  {
    const members = [
      article({ id: "im_1", importance_score: 74, source_name: "Strong Source" }),
      article({ id: "im_2", importance_score: 51 }),
      article({ id: "im_3", importance_score: 44 }),
    ];
    const breakdown = importanceBreakdown(techEvent({ importance_score: 78 }), members);
    check("the base term is the strongest member's score",
      breakdown.components[0].value === 74, String(breakdown.components[0].value));
    check("the base term names the source it came from",
      breakdown.components[0].detail === "Strong Source");
    check("corroboration is 2 points per additional member",
      breakdown.components[1].value === 4, String(breakdown.components[1].value));
    check("the components reproduce the stored score",
      breakdown.raw === 78 && breakdown.final === 78, `${breakdown.raw} vs ${breakdown.final}`);
    check("the strongest member is exposed for linking",
      breakdown.strongest?.id === "im_1");
    check("nothing is capped at this size", !breakdown.capped);
  }
  {
    // The corroboration bonus stops at 4 extra members, and the total at 100.
    const many = Array.from({ length: 9 }, (_, i) =>
      article({ id: `cap_${i}`, importance_score: i === 0 ? 99 : 40 }),
    );
    const breakdown = importanceBreakdown(techEvent({ importance_score: 100 }), many);
    check("the corroboration bonus is capped at 4 extra members",
      breakdown.components[1].value === 8, String(breakdown.components[1].value));
    check("the cap is disclosed in the detail line",
      breakdown.components[1].detail.includes("capped"));
    check("the raw sum exceeding 100 is reported as capped",
      breakdown.capped && breakdown.raw === 107 && breakdown.final === 100,
      `${breakdown.raw} -> ${breakdown.final}`);
  }

  // --- participants -------------------------------------------------------
  console.log("\n--- ORGANIZATIONS VS TECHNOLOGIES ---");
  {
    const members = [
      article({ id: "pa_1", tags: ["NVIDIA", "GPU", "ROBOTICS"], importance_score: 80 }),
      article({ id: "pa_2", tags: ["NVIDIA", "STM32"], importance_score: 60 }),
    ];
    const { organizations, technologies } = eventParticipants(members);
    check("organisations are separated out",
      organizations.length === 1 && organizations[0].tag === "NVIDIA",
      organizations.map((o) => o.tag).join(", "));
    check("the organisation carries its mention count",
      organizations[0].mentions === 2);
    check("technologies exclude the organisation",
      !technologies.some((t) => t.tag === "NVIDIA"),
      technologies.map((t) => t.tag).join(", "));
    check("category-kind tags count as technologies, not companies",
      technologies.some((t) => t.tag === "ROBOTICS"));
    check("every participant is traceable to articles",
      [...organizations, ...technologies].every((p) => p.article_ids.length === p.mentions));
    check("participant articles are ranked strongest first",
      organizations[0].article_ids[0] === "pa_1");
  }

  // --- timeline -----------------------------------------------------------
  console.log("\n--- TIMELINE ---");
  {
    const members = [
      article({ id: "tl_late", published_at: at(1), source_type: "WEBSITE" }),
      article({ id: "tl_first", published_at: at(9), source_type: "RSS" }),
      article({ id: "tl_mid", published_at: at(5), source_type: "RSS" }),
    ];
    const timeline = eventTimeline(members);
    check("the timeline is oldest first",
      timeline.map((t) => t.article.id).join(",") === "tl_first,tl_mid,tl_late",
      timeline.map((t) => t.article.id).join(","));
    check("only the earliest report is marked first",
      timeline.filter((t) => t.first).length === 1 && timeline[0].first);
    check("the first report is zero hours after itself",
      timeline[0].hours_after_first === 0);
    check("later reports state how long corroboration took",
      timeline[1].hours_after_first === 4 && timeline[2].hours_after_first === 8,
      `${timeline[1].hours_after_first}h, ${timeline[2].hours_after_first}h`);
    check("a member bringing a new source type is flagged",
      timeline[2].brings_new_source_type && !timeline[1].brings_new_source_type);
    check("an empty event yields an empty timeline", eventTimeline([]).length === 0);
  }

  // --- change detection ---------------------------------------------------
  console.log("\n--- CHANGE DETECTION ---");
  {
    // Everything ingested in one run: the corpus cannot evidence a change.
    const sameRun = [
      article({ id: "cd_1", created_at: at(30) }),
      article({ id: "cd_2", created_at: at(30) }),
    ];
    const change = eventChange(sameRun, at(48));
    check("a single ingestion generation reports SINGLE_GENERATION",
      change.confidence === "SINGLE_GENERATION", change.confidence);
    check("it claims no new members even though both postdate the cutoff",
      change.new_members.length === 0);
    check("it says so in the words the UI shows",
      change.summary === "No new developments observed in the available ingestion history.",
      change.summary);
  }
  {
    // Two genuine runs, with a later arrival bringing new coverage.
    const members = [
      article({ id: "cd_a", created_at: at(72), source_type: "RSS", tags: ["ROBOTICS"] }),
      article({
        id: "cd_b",
        created_at: at(2),
        source_type: "WEBSITE",
        tags: ["ROBOTICS", "HUMANOID"],
      }),
    ];
    const change = eventChange(members, at(24));
    check("two generations allow a real observation",
      change.confidence === "OBSERVED" && change.ingestion_generations === 2,
      `${change.ingestion_generations} generations`);
    check("the later arrival is counted", change.new_members.length === 1);
    check("a newly represented source type is reported",
      change.new_source_types.join(",") === "WEBSITE", change.new_source_types.join(","));
    check("a newly introduced tag is reported",
      change.new_tags.join(",") === "HUMANOID", change.new_tags.join(","));
    check("the summary names the change",
      change.summary.startsWith("1 new report"), change.summary);
  }
  {
    const members = [
      article({ id: "cd_x", created_at: at(72) }),
      article({ id: "cd_y", created_at: at(40) }),
    ];
    const change = eventChange(members, at(2));
    check("nothing since the cutoff reads as no new reports",
      change.confidence === "OBSERVED" && change.summary === "No new reports since the last check.",
      change.summary);
  }

  // --- clustering evidence ------------------------------------------------
  console.log("\n--- CLUSTERING EVIDENCE ---");
  {
    const members = [
      article({
        id: "ce_1",
        title: "Unitree humanoid robot demonstrates new locomotion gait",
        source_id: "src-a",
        source_name: "Robot Report",
        tags: ["UNITREE", "HUMANOID", "LOCOMOTION"],
        published_at: at(8),
      }),
      article({
        id: "ce_2",
        title: "Unitree humanoid shows off locomotion improvements",
        source_id: "src-b",
        source_name: "TechXplore",
        source_type: "WEBSITE",
        tags: ["UNITREE", "HUMANOID"],
        published_at: at(2),
      }),
    ];
    const evidence = clusterEvidence(members);
    check("shared headline words are surfaced",
      evidence.shared_title_tokens.includes("unitree") &&
        evidence.shared_title_tokens.includes("humanoid"),
      evidence.shared_title_tokens.join(", "));
    check("generic announcement words are excluded",
      !evidence.shared_title_tokens.includes("new"),
      evidence.shared_title_tokens.join(", "));
    check("words unique to one member are not called shared",
      !evidence.shared_title_tokens.includes("gait"));
    check("shared organisations are separated from technologies",
      evidence.shared_organizations.join(",") === "UNITREE" &&
        evidence.shared_technologies.includes("HUMANOID"),
      `${evidence.shared_organizations.join(",")} | ${evidence.shared_technologies.join(",")}`);
    check("a tag on only one member is not shared",
      !evidence.shared_technologies.includes("LOCOMOTION"));
    check("distinct sources are named", evidence.distinct_sources.length === 2,
      evidence.distinct_sources.join(", "));
    check("the span is reported in hours", evidence.span_hours === 6,
      `${evidence.span_hours}h`);
    check("a single-member cluster has no span", clusterEvidence([members[0]]).span_hours === 0);
  }

  // --- store parity -------------------------------------------------------
  console.log("\n--- eventIntelligence (MemoryStore) ---");
  {
    const store = new MemoryStore();
    await store.upsertTechEvents([techEvent({ id: "evt_par" })]);
    await store.insertArticles([
      article({
        id: "pi_1", url_hash: "h_pi1", event_id: "evt_par", source_id: "s1",
        source_type: "RSS", importance_score: 70, published_at: at(9), created_at: at(9),
      }),
      article({
        id: "pi_2", url_hash: "h_pi2", event_id: "evt_par", source_id: "s2",
        source_type: "WEBSITE", importance_score: 88, published_at: at(3), created_at: at(1),
      }),
    ]);

    const rows = await store.eventIntelligence(at(2));
    const row = rows.find((r) => r.event_id === "evt_par")!;
    check("one row per event", row !== undefined);
    check("members are counted", row.member_count === 2);
    check("distinct feeds are counted", row.distinct_sources === 2);
    check("distinct source types are counted", row.distinct_source_types === 2);
    check("source types are listed", row.source_types.join(",") === "RSS,WEBSITE",
      row.source_types.join(","));
    check("the strongest member is identified",
      row.top_article_id === "pi_2" && row.top_article_score === 88);
    check("arrivals after the cutoff are counted", row.new_members_since === 1);
    check("distinct ingestion generations are counted",
      row.ingestion_generations === 2, String(row.ingestion_generations));
    check("publication bounds are reported",
      row.first_published_at < row.last_published_at);

    const noCutoff = await store.eventIntelligence(null);
    check("no cutoff means no new-member claim",
      noCutoff.find((r) => r.event_id === "evt_par")!.new_members_since === 0);
  }

  console.log("\n--- reconcileEventVerification (MemoryStore) ---");
  {
    const store = new MemoryStore();
    // Stored as CORROBORATED with a stale RSS-only type list, exactly the state
    // the live database was left in after the source types were corrected.
    await store.upsertTechEvents([
      techEvent({ id: "evt_stale", verification: "CORROBORATED", source_types: ["RSS"] }),
    ]);
    await store.insertArticles([
      article({ id: "sv_1", url_hash: "h_sv1", event_id: "evt_stale", source_id: "s1", source_type: "RSS" }),
      article({ id: "sv_2", url_hash: "h_sv2", event_id: "evt_stale", source_id: "s2", source_type: "WEBSITE" }),
    ]);

    // MemoryStore state is process-global, so earlier blocks in this file have
    // left their own events behind. The count is therefore "at least this one";
    // the assertion that matters is what happened to evt_stale specifically.
    const changed = await store.reconcileEventVerification();
    check("a stale verdict is re-derived", changed >= 1, `${changed} event(s)`);

    const updated = await store.getTechEvent("evt_stale");
    check("the event is now CONFIRMED", updated?.verification === "CONFIRMED",
      updated?.verification);
    check("its source types were refreshed too",
      updated?.source_types.join(",") === "RSS,WEBSITE", updated?.source_types.join(","));
    check("re-deriving is idempotent", (await store.reconcileEventVerification()) === 0);
  }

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
