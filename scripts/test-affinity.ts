/**
 * Personalization engine tests.
 *
 *   npm run test:affinity
 *
 * Offline and deterministic — `now` is injected, so decay is asserted exactly
 * rather than approximately. These cover the properties that decide whether the
 * profile is trustworthy: that deliberate actions outweigh incidental ones, that
 * interest decays, that the category signal survives the article disappearing,
 * and that the profile is a replacement rather than an ever-growing accumulation.
 */
import {
  AFFINITY_WINDOW_DAYS,
  HALF_LIFE_DAYS,
  INTERACTION_WEIGHTS,
  affinityRows,
  computeAffinity,
} from "../src/lib/intelligence/affinity";
import {
  DEFAULT_DIVERSITY,
  EVENT_MAX,
  FOLLOW_BONUS,
  FOLLOW_FLOOR,
  MOMENTUM_MAX,
  MUTE_PENALTY,
  NOVELTY_MAX,
  ORGANIZATION_MAX,
  diversify,
  feedQuality,
  rankArticles,
} from "../src/lib/intelligence/ranking";
import type {
  Article,
  CategoryId,
  InteractionKind,
  ReadingEvent,
  TopicAffinity,
  UserPreferences,
} from "../src/lib/types";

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

const NOW = Date.parse("2026-08-21T12:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW - n * 86400_000).toISOString();

let seq = 0;
function event(
  kind: InteractionKind,
  category: CategoryId,
  ageDays = 0,
  articleId: string | null = null,
): ReadingEvent {
  return {
    id: `evt_${++seq}`,
    user_id: "u1",
    article_id: articleId,
    category,
    event: kind,
    subject: null,
    created_at: daysAgo(ageDays),
  };
}

function article(id: string, category: CategoryId, tags: string[]): Article {
  const now = new Date(NOW).toISOString();
  return {
    id,
    title: `Article ${id}`,
    url: `https://example.invalid/${id}`,
    source_id: "src",
    source_name: "Src",
    author: null,
    published_at: now,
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
    created_at: now,
    updated_at: now,
  };
}

/** Fixture with the fields the ranking tests need to vary. */
function rankable(id: string, over: Partial<Article> = {}): Article {
  return { ...article(id, "ROBOTICS", []), ...over };
}

function prefs(interests: Partial<Record<CategoryId, number>> = {}): UserPreferences {
  return {
    user_id: "u1",
    interests,
    notification_categories: [],
    daily_brief_enabled: true,
    weekly_report_enabled: true,
    display_name: null,
    updated_at: new Date(NOW).toISOString(),
  };
}

const emptyCtx = {
  preferences: prefs(),
  affinity: [] as TopicAffinity[],
  savedIds: new Set<string>(),
  readIds: new Set<string>(),
};

const score = (rows: TopicAffinity[], topic: string) =>
  rows.find((r) => r.topic === topic)?.score ?? 0;

function main() {
  // --- weighting -----------------------------------------------------------
  console.log("--- INTERACTION WEIGHTING ---");
  check("building a project outweighs reading",
    INTERACTION_WEIGHTS.project > INTERACTION_WEIGHTS.read,
    `${INTERACTION_WEIGHTS.project} vs ${INTERACTION_WEIGHTS.read}`);
  check("saving outweighs opening",
    INTERACTION_WEIGHTS.save > INTERACTION_WEIGHTS.read);
  check("every interaction kind has a weight",
    (["read", "ask", "save", "learn", "project", "topic", "search", "paper"] as const)
      .every((k) => INTERACTION_WEIGHTS[k] > 0));

  {
    // One project in EMBEDDED must outrank one read in ROBOTICS.
    const result = computeAffinity({
      events: [event("read", "ROBOTICS"), event("project", "EMBEDDED")],
      now: NOW,
    });
    check("a stronger action wins on equal recency",
      score(result.categories, "EMBEDDED") > score(result.categories, "ROBOTICS"),
      `EMBEDDED ${score(result.categories, "EMBEDDED")} vs ROBOTICS ${score(result.categories, "ROBOTICS")}`);
    check("top interest normalizes to 100", result.categories[0].score === 100);
  }

  // --- time decay ----------------------------------------------------------
  console.log("\n--- TIME DECAY ---");
  {
    // Same action, one today and one exactly a half-life ago.
    const result = computeAffinity({
      events: [event("read", "ROBOTICS", 0), event("read", "EMBEDDED", HALF_LIFE_DAYS)],
      now: NOW,
    });
    const fresh = result.categories.find((c) => c.topic === "ROBOTICS")!;
    const aged = result.categories.find((c) => c.topic === "EMBEDDED")!;
    check("an interaction one half-life old is worth half as much",
      Math.abs(aged.weight / fresh.weight - 0.5) < 0.01,
      `ratio ${(aged.weight / fresh.weight).toFixed(3)}`);
    check("the aged topic scores ~50 against the fresh one",
      Math.abs(aged.score - 50) <= 1, `score ${aged.score}`);
  }
  {
    // Volume of old activity should lose to sustained recent activity.
    const stale = Array.from({ length: 8 }, () => event("read", "IOT", 90));
    const recent = [event("read", "ROBOTICS", 1), event("read", "ROBOTICS", 2)];
    const result = computeAffinity({ events: [...stale, ...recent], now: NOW });
    check("recent interest beats a larger but stale pile",
      score(result.categories, "ROBOTICS") > score(result.categories, "IOT"),
      `ROBOTICS ${score(result.categories, "ROBOTICS")} vs IOT ${score(result.categories, "IOT")}`);
  }
  {
    const result = computeAffinity({
      events: [event("read", "ROBOTICS", 0), event("read", "IOT", AFFINITY_WINDOW_DAYS + 30)],
      now: NOW,
    });
    check("interactions outside the window are ignored entirely",
      score(result.categories, "IOT") === 0 && result.considered === 1,
      `${result.considered} considered`);
  }

  // --- survives the article disappearing -----------------------------------
  console.log("\n--- SIGNAL SURVIVES CORPUS PRUNING ---");
  {
    // article_id null models an article purged when its source was removed.
    const events = [
      event("save", "ROBOTICS", 1, null),
      event("learn", "ROBOTICS", 2, null),
    ];
    const result = computeAffinity({ events, now: NOW });
    check("category affinity is computed with no articles at all",
      score(result.categories, "ROBOTICS") === 100,
      `score ${score(result.categories, "ROBOTICS")}`);
    check("tag affinity is simply absent, not an error", result.tags.length === 0);
  }
  {
    // With articles present, tags are resolved too.
    const articles = new Map([["a1", article("a1", "ROBOTICS", ["STM32", "FOC"])]]);
    const result = computeAffinity({
      events: [event("save", "ROBOTICS", 0, "a1")],
      articles,
      now: NOW,
    });
    check("tags are extracted when the article is available",
      result.tags.length === 2 && score(result.tags, "STM32") === 100,
      result.tags.map((t) => `${t.topic}:${t.score}`).join(", "));
    check("category and tag scores are normalized separately",
      result.categories[0].score === 100 && result.tags[0].score === 100);
  }

  // --- non-article interactions -------------------------------------------
  console.log("\n--- NON-ARTICLE INTERACTIONS ---");
  {
    const result = computeAffinity({
      events: [
        event("topic", "FPGA", 0),
        event("search", "FPGA", 0),
        event("paper", "FPGA", 0),
      ],
      now: NOW,
    });
    check("topic, search and paper interactions all count",
      result.considered === 3 && score(result.categories, "FPGA") === 100);
  }

  // --- snapshot shape ------------------------------------------------------
  console.log("\n--- SNAPSHOT ---");
  {
    const articles = new Map([["a1", article("a1", "ROBOTICS", ["STM32"])]]);
    const rows = affinityRows(
      computeAffinity({ events: [event("read", "ROBOTICS", 0, "a1")], articles, now: NOW }),
    );
    check("snapshot flattens categories and tags", rows.length === 2);
    check("each row carries its kind",
      rows.some((r) => r.kind === "category") && rows.some((r) => r.kind === "tag"));
    check("interaction counts are recorded", rows.every((r) => r.interactions === 1));
    check("last_interaction_at is set", rows.every((r) => Boolean(r.last_interaction_at)));
  }

  // --- key collision regression -------------------------------------------
  console.log("");
  console.log("--- TOPIC UNDER BOTH KINDS ---");
  {
    // The ingestion tagger falls back to the category label when nothing else
    // matches, so "AI" and "RESEARCH" routinely appear as BOTH a category and a
    // tag. The affinity table must be keyed on (user, kind, topic) to hold both;
    // keying on (user, topic) made a single upsert batch collide with itself.
    const articles = new Map([["a1", article("a1", "AI", ["AI", "LLM"])]]);
    const rows = affinityRows(
      computeAffinity({ events: [event("read", "AI", 0, "a1")], articles, now: NOW }),
    );
    const ai = rows.filter((r) => r.topic === "AI");
    check("the same topic can exist as both a category and a tag", ai.length === 2,
      ai.map((r) => r.kind).join(" + "));

    const keys = new Set(rows.map((r) => `${r.kind}:${r.topic}`));
    check("(kind, topic) is unique across the snapshot", keys.size === rows.length,
      `${keys.size} keys for ${rows.length} rows`);

    const topicOnly = new Set(rows.map((r) => r.topic));
    check("topic alone is NOT unique — which is why kind is in the key",
      topicOnly.size < rows.length,
      `${topicOnly.size} distinct topics for ${rows.length} rows`);
  }

  // --- ranking uses it -----------------------------------------------------
  console.log("\n--- RANKING INTEGRATION ---");
  {
    const preferences: UserPreferences = {
      user_id: "u1",
      // Declared interest identical, so only affinity can separate them.
      interests: { ROBOTICS: 5, IOT: 5 },
      notification_categories: [],
      daily_brief_enabled: true,
      weekly_report_enabled: true,
      display_name: null,
      updated_at: new Date(NOW).toISOString(),
    };
    const affinity: TopicAffinity[] = [
      { topic: "ROBOTICS", kind: "category", score: 100, weight: 5, interactions: 10, last_interaction_at: daysAgo(0) },
      { topic: "IOT", kind: "category", score: 5, weight: 0.2, interactions: 1, last_interaction_at: daysAgo(30) },
    ];
    const items = [article("robo", "ROBOTICS", []), article("iot", "IOT", [])];
    const ranked = rankArticles(items, {
      preferences,
      affinity,
      savedIds: new Set(),
      readIds: new Set(),
    });
    check("the article in the high-affinity category ranks first",
      ranked[0].article.id === "robo",
      `${ranked[0].article.id} (${ranked[0].score}) over ${ranked[1].article.id} (${ranked[1].score})`);
    check("the affinity factor is exposed for inspection",
      ranked[0].factors.affinity > ranked[1].factors.affinity,
      `${ranked[0].factors.affinity} vs ${ranked[1].factors.affinity}`);
    check("the reason names the driver",
      ranked[0].reason.length > 0, ranked[0].reason);
  }
  {
    // A matching tag should lift an article, but not past a category match.
    const preferences: UserPreferences = {
      user_id: "u1",
      interests: {},
      notification_categories: [],
      daily_brief_enabled: true,
      weekly_report_enabled: true,
      display_name: null,
      updated_at: new Date(NOW).toISOString(),
    };
    const affinity: TopicAffinity[] = [
      { topic: "ROBOTICS", kind: "category", score: 100, weight: 5, interactions: 10, last_interaction_at: daysAgo(0) },
      { topic: "STM32", kind: "tag", score: 100, weight: 5, interactions: 10, last_interaction_at: daysAgo(0) },
    ];
    const ranked = rankArticles(
      [article("cat", "ROBOTICS", []), article("tag", "IOT", ["STM32"])],
      { preferences, affinity, savedIds: new Set(), readIds: new Set() },
    );
    check("a category match outweighs a tag match",
      ranked[0].article.id === "cat",
      `${ranked[0].article.id} first`);
    check("the tag match still contributes",
      ranked.find((r) => r.article.id === "tag")!.factors.affinity > 0);
  }

  // --- declared stance -----------------------------------------------------
  console.log("\n--- DECLARED STANCE ---");

  const flatPrefs: UserPreferences = {
    user_id: "u1",
    // Every category equal, so only the declaration can separate the articles.
    interests: {},
    notification_categories: [],
    daily_brief_enabled: true,
    weekly_report_enabled: true,
    display_name: null,
    updated_at: new Date(NOW).toISOString(),
  };
  const noHistory = { preferences: flatPrefs, affinity: [], savedIds: new Set<string>(), readIds: new Set<string>() };

  {
    // FOLLOW as a floor: a topic you have never read should rank as though you
    // read it often, which is the only way following can mean anything on day
    // one — there is no learned score for it to amplify.
    const ranked = rankArticles(
      [article("followed", "SENSORS", []), article("neutral", "IOT", [])],
      { ...noHistory, stances: [{ topic: "SENSORS", kind: "category", stance: "followed" }] },
    );
    check("a followed topic outranks a neutral one with no reading history at all",
      ranked[0].article.id === "followed",
      `${ranked[0].article.id} (${ranked[0].score}) over ${ranked[1].article.id} (${ranked[1].score})`);
    check("following puts a floor under the affinity factor",
      ranked[0].factors.affinity >= Math.round((FOLLOW_FLOOR / 100) * 16),
      `affinity ${ranked[0].factors.affinity}`);
    check("the stance is exposed as its own factor",
      ranked[0].factors.stance === FOLLOW_BONUS && ranked[1].factors.stance === 0);
    check("the reason names what you followed",
      ranked[0].reason === "Following sensors", ranked[0].reason);
  }

  {
    // NOT INTERESTED must work in the case it is actually used: you mute a
    // category precisely because you never engage with it, so its learned score
    // is already 0 and a ceiling alone would change nothing whatsoever.
    const ranked = rankArticles(
      [article("muted", "INDUSTRIAL", []), article("neutral", "IOT", [])],
      { ...noHistory, stances: [{ topic: "INDUSTRIAL", kind: "category", stance: "muted" }] },
    );
    check("a muted topic ranks last even with no learned affinity to clamp",
      ranked[1].article.id === "muted",
      `${ranked[1].article.id} (${ranked[1].score}) below ${ranked[0].article.id} (${ranked[0].score})`);
    check("the mute penalty is applied and visible",
      ranked[1].factors.stance === MUTE_PENALTY, `stance ${ranked[1].factors.stance}`);
    check("the reason names what you muted",
      ranked[1].reason === "Not interested in industrial", ranked[1].reason);
  }

  {
    // MUTE as a ceiling: a category you have read heavily stops speaking for
    // you the moment you say you are done with it.
    const heavy: TopicAffinity[] = [
      { topic: "ROBOTICS", kind: "category", score: 100, weight: 5, interactions: 20, last_interaction_at: daysAgo(0) },
    ];
    const before = rankArticles([article("robo", "ROBOTICS", [])], {
      ...noHistory,
      affinity: heavy,
    });
    const after = rankArticles([article("robo", "ROBOTICS", [])], {
      ...noHistory,
      affinity: heavy,
      stances: [{ topic: "ROBOTICS", kind: "category", stance: "muted" }],
    });
    check("muting caps the learned score it would otherwise earn",
      before[0].factors.affinity > 0 && after[0].factors.affinity === 0,
      `${before[0].factors.affinity} -> ${after[0].factors.affinity}`);
    check("muting a well-read category still demotes it overall",
      after[0].score < before[0].score, `${before[0].score} -> ${after[0].score}`);
  }

  {
    // Muting must beat following: the narrower "no" is the one to respect.
    const ranked = rankArticles(
      [article("conflicted", "ROBOTICS", ["CRYPTO"]), article("neutral", "IOT", [])],
      {
        ...noHistory,
        stances: [
          { topic: "ROBOTICS", kind: "category", stance: "followed" },
          { topic: "CRYPTO", kind: "tag", stance: "muted" },
        ],
      },
    );
    const conflicted = ranked.find((r) => r.article.id === "conflicted")!;
    check("a muted tag overrides a followed category",
      conflicted.factors.stance === MUTE_PENALTY, `stance ${conflicted.factors.stance}`);
    check("the conflicted article ranks below the neutral one",
      ranked[1].article.id === "conflicted");
  }

  {
    // A tag follow lifts an article whose category you never declared anything
    // about, so the control works at both levels of the taxonomy.
    const ranked = rankArticles(
      [article("tagged", "IOT", ["STM32"]), article("plain", "IOT", [])],
      { ...noHistory, stances: [{ topic: "STM32", kind: "tag", stance: "followed" }] },
    );
    check("a followed tag lifts its article", ranked[0].article.id === "tagged");
    check("the reason names the tag, not the category",
      ranked[0].reason === "Following stm32", ranked[0].reason);
  }

  {
    // No declarations must leave the previous behaviour exactly as it was.
    const items = [article("a", "ROBOTICS", []), article("b", "IOT", [])];
    const withoutField = rankArticles(items, noHistory);
    const withEmpty = rankArticles(items, { ...noHistory, stances: [] });
    check("an absent stance list ranks identically to an empty one",
      JSON.stringify(withoutField.map((r) => [r.article.id, r.score])) ===
        JSON.stringify(withEmpty.map((r) => [r.article.id, r.score])));
    check("no declaration means no stance factor",
      withoutField.every((r) => r.factors.stance === 0));
  }

  // --- the original six are unchanged --------------------------------------
  console.log("\n--- ORIGINAL FACTORS PRESERVED ---");
  {
    // No events, signals, emerging tags or organisation tags in context, so
    // every new term must be zero and the total must be exactly the old sum.
    const item = rankable("orig", {
      category: "ROBOTICS",
      importance_score: 60,
      tags: ["STM32"],
    });
    const [ranked] = rankArticles([item], {
      ...emptyCtx,
      preferences: prefs({ ROBOTICS: 8 }),
      affinity: [
        { topic: "ROBOTICS", kind: "category", score: 50, weight: 2, interactions: 3, last_interaction_at: daysAgo(0) },
      ],
    });
    const f = ranked.factors;
    check("no event context means no event points", f.event === 0);
    check("no signals means no momentum points", f.momentum === 0);
    check("no emerging tags means no novelty points", f.novelty === 0);
    check("no organisation tag means no organisation points", f.organization === 0);
    const six = f.signal + f.interest + f.affinity + f.recency + f.unread + f.stance;
    check("the score is exactly the original six factors",
      Math.abs(ranked.score - six) <= 1, `score ${ranked.score} vs six ${six}`);
  }

  // --- new factors, each in isolation --------------------------------------
  console.log("\n--- EVENT CORROBORATION ---");
  {
    const base = rankable("ev_none");
    const member = rankable("ev_conf", { event_id: "evt_1" });
    const events = new Map([
      ["evt_1", {
        id: "evt_1", title: "T", summary: null, category: "ROBOTICS" as CategoryId, tags: [],
        first_seen_at: daysAgo(1), last_update_at: daysAgo(0), member_count: 3,
        source_types: ["RSS" as const, "WEBSITE" as const], verification: "CONFIRMED" as const,
        importance_score: 70, created_at: daysAgo(1), updated_at: daysAgo(0),
      }],
    ]);
    const ranked = rankArticles([base, member], { ...emptyCtx, events });
    const conf = ranked.find((r) => r.article.id === "ev_conf")!;
    const none = ranked.find((r) => r.article.id === "ev_none")!;
    check("a CONFIRMED event member earns the full event term",
      conf.factors.event === EVENT_MAX, `${conf.factors.event}`);
    check("an unclustered article earns none", none.factors.event === 0);
    check("the event outranks the identical unclustered item",
      conf.score > none.score, `${conf.score} vs ${none.score}`);
    check("the reason names the corroboration",
      conf.reasons.some((r) => r.kind === "event" && r.label.includes("3 sources")),
      conf.reasons.find((r) => r.kind === "event")?.label);
  }
  {
    const events = new Map([
      ["evt_2", {
        id: "evt_2", title: "T", summary: null, category: "ROBOTICS" as CategoryId, tags: [],
        first_seen_at: daysAgo(1), last_update_at: daysAgo(0), member_count: 2,
        source_types: ["RSS" as const], verification: "CORROBORATED" as const,
        importance_score: 60, created_at: daysAgo(1), updated_at: daysAgo(0),
      }],
    ]);
    const [ranked] = rankArticles([rankable("ev_corr", { event_id: "evt_2" })], { ...emptyCtx, events });
    check("CORROBORATED earns half of CONFIRMED",
      ranked.factors.event === EVENT_MAX / 2, `${ranked.factors.event}`);
  }

  console.log("\n--- MOMENTUM ---");
  {
    const rising = {
      topic: "ROS 2", count: 30, momentum: 100, prior_count: 10,
      category: "ROBOTICS" as CategoryId, sample_article_ids: [],
      window_total: 100, prior_window_total: 100,
    };
    const falling = { ...rising, topic: "FPGA", count: 5, prior_count: 40 };
    const signals = new Map([[rising.topic, rising], [falling.topic, falling]]);

    const ranked = rankArticles(
      [rankable("mo_up", { tags: ["ROS 2"] }), rankable("mo_down", { tags: ["FPGA"] })],
      { ...emptyCtx, signals },
    );
    const up = ranked.find((r) => r.article.id === "mo_up")!;
    const down = ranked.find((r) => r.article.id === "mo_down")!;
    check("a rising technology earns momentum", up.factors.momentum > 0, `${up.factors.momentum}`);
    check("momentum is capped", up.factors.momentum <= MOMENTUM_MAX);
    check("a declining technology earns none", down.factors.momentum === 0);
    check("the reason names the technology",
      up.reasons.some((r) => r.kind === "momentum" && r.label.startsWith("ROS 2")));
  }

  console.log("\n--- NOVELTY ---");
  {
    const ranked = rankArticles(
      [rankable("nv_new", { tags: ["VLA"] }), rankable("nv_old", { tags: ["STM32"] })],
      { ...emptyCtx, emergingTags: new Set(["VLA"]) },
    );
    const fresh = ranked.find((r) => r.article.id === "nv_new")!;
    const old = ranked.find((r) => r.article.id === "nv_old")!;
    check("an emerging tag earns the novelty term",
      fresh.factors.novelty === NOVELTY_MAX, `${fresh.factors.novelty}`);
    check("an established tag earns none", old.factors.novelty === 0);
    check("the reason is framed as new to the corpus, not new to the world",
      fresh.reasons.some((r) => r.kind === "novelty" && r.label.includes("new to your corpus")));
  }

  console.log("\n--- ORGANIZATIONS ---");
  {
    const affinity: TopicAffinity[] = [
      { topic: "NVIDIA", kind: "tag", score: 100, weight: 5, interactions: 8, last_interaction_at: daysAgo(0) },
    ];
    const ranked = rankArticles(
      [rankable("org_y", { tags: ["NVIDIA"] }), rankable("org_n", { tags: ["STM32"] })],
      { ...emptyCtx, affinity },
    );
    const withOrg = ranked.find((r) => r.article.id === "org_y")!;
    const without = ranked.find((r) => r.article.id === "org_n")!;
    check("an engaged organisation earns the organisation term",
      withOrg.factors.organization === ORGANIZATION_MAX, `${withOrg.factors.organization}`);
    check("a technology tag does not count as an organisation",
      without.factors.organization === 0);
    check("the reason names the company",
      withOrg.reasons.some((r) => r.kind === "organization" && r.label.includes("NVIDIA")));
  }

  // --- structured reasons --------------------------------------------------
  console.log("\n--- STRUCTURED REASONS ---");
  {
    const [ranked] = rankArticles([rankable("rs", { importance_score: 80 })], {
      ...emptyCtx,
      preferences: prefs({ ROBOTICS: 9 }),
    });
    check("reasons are ordered strongest first",
      ranked.reasons.every((r, i) => i === 0 || r.value <= ranked.reasons[i - 1].value),
      ranked.reasons.map((r) => `${r.kind}:${r.value}`).join(" "));
    check("every reason carries a non-zero contribution",
      ranked.reasons.every((r) => r.value !== 0));
    check("the legacy one-line reason still exists",
      typeof ranked.reason === "string" && ranked.reason.length > 0, ranked.reason);
    check("the legacy reason matches the strongest structured one",
      ranked.reason === ranked.reasons[0].label);
  }
  {
    const [ranked] = rankArticles([rankable("mute_r")], {
      ...emptyCtx,
      stances: [{ topic: "ROBOTICS", kind: "category", stance: "muted" }],
    });
    check("a muted article gives exactly one reason", ranked.reasons.length === 1);
    check("and it is the mute", ranked.reasons[0].kind === "stance" && ranked.reasons[0].value < 0,
      ranked.reasons[0].label);
  }

  // --- diversity -----------------------------------------------------------
  console.log("\n--- DIVERSITY (SEPARATE STAGE) ---");
  {
    const items = Array.from({ length: 12 }, (_, i) =>
      rankable(`d_${i}`, {
        category: "ROBOTICS",
        // Distinct sources, so this case isolates the category cap rather than
        // tripping the source cap first.
        source_id: `ds_${i}`,
        importance_score: 90 - i,
      }),
    );
    const ranked = rankArticles(items, emptyCtx);
    const diversified = diversify(ranked);

    check("nothing is removed", diversified.length === ranked.length,
      `${diversified.length} vs ${ranked.length}`);
    // With a wholly homogeneous corpus there is nothing else to promote, so the
    // deferred items still have to appear — the cap governs what is *preferred*,
    // not what is permitted to exist. The property that must hold is that only
    // `maxPerCategory` were selected on merit and the rest are marked deferred.
    const onMerit = diversified.filter((r) => r.heldBack === undefined).length;
    check("only the cap is selected on merit when there is no alternative",
      onMerit === DEFAULT_DIVERSITY.maxPerCategory,
      `${onMerit} selected, ${diversified.length - onMerit} deferred`);
    check("held-back items are annotated with why",
      diversified.some((r) => r.heldBack !== undefined));
    check("the annotation reaches the reason list",
      diversified.some((r) => r.reasons.some((x) => x.kind === "diversity")));
    check("held-back items keep their original score",
      diversified.every((d) => ranked.find((r) => r.article.id === d.article.id)!.score === d.score));
  }
  {
    const mixed = [
      rankable("mx1", { category: "ROBOTICS", source_id: "s1" }),
      rankable("mx2", { category: "EMBEDDED", source_id: "s2" }),
      rankable("mx3", { category: "AI", source_id: "s3" }),
    ];
    const before = rankArticles(mixed, emptyCtx);
    const after = diversify(before);
    check("an already-diverse feed is left in score order",
      after.map((r) => r.article.id).join(",") === before.map((r) => r.article.id).join(","));
    check("and nothing is marked held back", after.every((r) => r.heldBack === undefined));
  }
  {
    const items = [
      ...Array.from({ length: 5 }, (_, i) => rankable(`ok_${i}`, { category: "ROBOTICS" })),
      rankable("muted_one", { category: "ROBOTICS" }),
    ];
    const ranked = rankArticles(items, {
      ...emptyCtx,
      stances: [{ topic: "ROBOTICS", kind: "category", stance: "muted" }],
    });
    const after = diversify(ranked);
    check("muted items are never labelled held-back for variety",
      after.every((r) => r.factors.stance >= 0 || r.heldBack === undefined));
  }

  // --- the monoculture regression -----------------------------------------
  console.log("\n--- MONOCULTURE REGRESSION (LIVE PROFILE SHAPE) ---");
  {
    // Reproduces the profile measured on the live database: ROBOTICS followed
    // and set to 10/10, against a corpus dominated by ROBOTICS. Before the
    // diversity stage this produced a top 8 that was 8/8 ROBOTICS and a top 20
    // that was 19/20 — a feed with nothing else in it.
    const corpus = [
      ...Array.from({ length: 40 }, (_, i) =>
        rankable(`r_${i}`, { category: "ROBOTICS", source_id: `rs_${i % 3}`, importance_score: 70 + (i % 20) }),
      ),
      ...Array.from({ length: 20 }, (_, i) =>
        rankable(`a_${i}`, { category: "AI", source_id: `as_${i % 5}`, importance_score: 60 + (i % 20) }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        rankable(`e_${i}`, { category: "EMBEDDED", source_id: `es_${i % 4}`, importance_score: 55 + (i % 15) }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        rankable(`m_${i}`, { category: "MICROCONTROLLERS", source_id: `ms_${i % 3}`, importance_score: 50 + (i % 15) }),
      ),
    ];
    const context = {
      ...emptyCtx,
      preferences: prefs({ ROBOTICS: 10, AI: 8, EMBEDDED: 9, MICROCONTROLLERS: 9 }),
      affinity: [
        { topic: "ROBOTICS", kind: "category" as const, score: 44, weight: 4, interactions: 1, last_interaction_at: daysAgo(0) },
        { topic: "MICROCONTROLLERS", kind: "category" as const, score: 100, weight: 9, interactions: 5, last_interaction_at: daysAgo(0) },
      ],
      stances: [{ topic: "ROBOTICS", kind: "category" as const, stance: "followed" as const }],
    };

    const ranked = rankArticles(corpus, context);
    const rawTop8 = ranked.slice(0, 8).filter((r) => r.article.category === "ROBOTICS").length;
    check("without diversity the raw ranking is still a monoculture",
      rawTop8 === 8, `${rawTop8}/8 ROBOTICS`);

    const diversified = diversify(ranked);
    const head = diversified.slice(0, 8);
    const roboticsHead = head.filter((r) => r.article.category === "ROBOTICS").length;
    const distinctCategories = new Set(head.map((r) => r.article.category)).size;
    const distinctSources = new Set(head.map((r) => r.article.source_id)).size;

    check("diversity breaks the monoculture",
      roboticsHead <= DEFAULT_DIVERSITY.maxPerCategory,
      `${roboticsHead}/8 ROBOTICS`);
    check("the top 8 spans several categories",
      distinctCategories >= 3, `${distinctCategories} categories`);
    check("the top 8 spans several sources",
      distinctSources >= 4, `${distinctSources} sources`);
    check("the followed topic still leads the feed",
      head[0].article.category === "ROBOTICS", head[0].article.category);
    check("no article was lost", diversified.length === corpus.length);
  }

  // --- feed quality --------------------------------------------------------
  console.log("\n--- FEED QUALITY ---");
  {
    const items = [
      rankable("q1", { category: "ROBOTICS", importance_score: 80 }),
      rankable("q2", { category: "AI", importance_score: 60 }),
    ];
    const ranked = rankArticles(items, {
      ...emptyCtx,
      preferences: prefs({ ROBOTICS: 9, AI: 5 }),
      stances: [{ topic: "ROBOTICS", kind: "category", stance: "followed" }],
    });
    const quality = feedQuality(ranked, 2);
    check("the sample size is stated", quality.sampleSize === 2);
    check("importance is the mean of what is shown", quality.importance === 70,
      `${quality.importance}`);
    check("diversity counts distinct categories", quality.diversity === 100,
      `${quality.diversity}`);
    check("relevance detects the personal factor", quality.relevance === 50,
      `${quality.relevance}`);
    check("an empty feed measures zero, not NaN",
      feedQuality([], 8).sampleSize === 0 && feedQuality([], 8).importance === 0);
  }

  console.log(`\n${passed}/${passed + failed} checks passed.`);
  if (failed) {
    console.log(`Failed: ${failures.join(" | ")}`);
    process.exitCode = 1;
  }
}

main();
