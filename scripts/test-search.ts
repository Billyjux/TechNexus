/**
 * Search & entity discovery tests.
 *
 *   npm run test:search
 *
 * Offline and deterministic. Covers the parts of Phase 8 that do not need a
 * database: entity resolution, tag-kind routing, event matching, suggestion
 * filtering, and both stores' entity-profile and event-search implementations.
 *
 * The database side — the paper tsvector, `search_papers` and `entity_profile`
 * — is proven against real Postgres in test:schema and against the live project
 * in test:search-live.
 */
import { MemoryStore } from "../src/lib/db/memory-store";
import { KNOWN_TAGS, tagKind } from "../src/lib/ingest/classify";
import {
  SEARCH_KINDS,
  buildSuggestions,
  entityHref,
  filterSuggestions,
  isSearchKind,
  matchesEventQuery,
  resolveEntity,
} from "../src/lib/search";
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

const CLOCK = Date.now();
const daysAgo = (n: number) => new Date(CLOCK - n * 86400_000).toISOString();

let seq = 0;
function article(over: Partial<Article> = {}): Article {
  const id = over.id ?? `s_${++seq}`;
  const at = over.published_at ?? daysAgo(1);
  return {
    id,
    title: `Article ${id}`,
    url: `https://example.invalid/${id}`,
    source_id: "src-a",
    source_name: "Source A",
    author: null,
    published_at: at,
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
    created_at: at,
    updated_at: at,
    ...over,
  };
}

function techEvent(over: Partial<TechEvent> = {}): TechEvent {
  return {
    id: "evt_s",
    title: "Unitree announces a new humanoid",
    summary: null,
    category: "ROBOTICS",
    tags: ["UNITREE", "HUMANOID"],
    first_seen_at: daysAgo(2),
    last_update_at: daysAgo(1),
    member_count: 2,
    source_types: ["RSS", "WEBSITE"],
    verification: "CONFIRMED",
    importance_score: 70,
    created_at: daysAgo(2),
    updated_at: daysAgo(1),
    ...over,
  };
}

async function main() {
  // --- kinds ---------------------------------------------------------------
  console.log("--- SEARCH KINDS ---");
  check("every kind is recognised", SEARCH_KINDS.every((k) => isSearchKind(k)));
  check("an unknown kind is rejected", !isSearchKind("nonsense"));
  check("an absent kind is rejected", !isSearchKind(undefined));
  check("the kind list is the documented set",
    SEARCH_KINDS.join(",") === "all,article,technology,organization,event,paper",
    SEARCH_KINDS.join(","));

  // --- entity resolution ---------------------------------------------------
  console.log("\n--- ENTITY RESOLUTION ---");
  {
    const nvidia = resolveEntity("NVIDIA");
    check("an exact organisation resolves",
      nvidia?.tag === "NVIDIA" && nvidia.kind === "organization" && nvidia.exact,
      `${nvidia?.tag}/${nvidia?.kind}`);

    const lower = resolveEntity("nvidia");
    check("resolution is case-insensitive",
      lower?.tag === "NVIDIA" && lower.kind === "organization");

    const tech = resolveEntity("STM32");
    check("a technology resolves as technology",
      tech?.tag === "STM32" && tech.kind === "technology", `${tech?.kind}`);

    const category = resolveEntity("ROBOTICS");
    check("a category-kind tag resolves as category",
      category?.tag === "ROBOTICS" && category.kind === "category", `${category?.kind}`);

    const spaced = resolveEntity("physical-ai");
    check("hyphens and underscores are normalised to the tag form",
      spaced?.tag === "PHYSICAL AI", spaced?.tag);

    check("a single-character query resolves to nothing", resolveEntity("n") === null);
    check("an unknown term resolves to nothing", resolveEntity("zzzqqq") === null);
    check("whitespace is trimmed", resolveEntity("  NVIDIA  ")?.tag === "NVIDIA");
  }
  {
    // Containment is only allowed when it is unambiguous.
    const partial = resolveEntity("raspberry");
    check("an unambiguous partial resolves and is marked inexact",
      partial?.tag === "RASPBERRY PI" && partial.exact === false,
      `${partial?.tag} exact=${partial?.exact}`);

    // "AI" is contained in many tags, so it must not silently pick one.
    const ambiguousMatches = KNOWN_TAGS.filter(
      (t) => t.toLowerCase().includes("ai") || "ai".includes(t.toLowerCase()),
    );
    const ai = resolveEntity("ai");
    check("an exact match still wins over ambiguity",
      ai?.tag === "AI" && ai.exact,
      `${ambiguousMatches.length} tags contain "ai"`);
  }

  // --- routing -------------------------------------------------------------
  console.log("\n--- ENTITY ROUTING ---");
  check("an organisation routes to /organization",
    entityHref("NVIDIA", "organization") === "/organization/NVIDIA");
  check("a technology routes to /technology",
    entityHref("STM32", "technology") === "/technology/STM32");
  check("a category-kind tag routes to /technology",
    entityHref("ROBOTICS", "category") === "/technology/ROBOTICS");
  check("tags with spaces are URL-encoded",
    entityHref("ROS 2", "technology") === "/technology/ROS%202",
    entityHref("ROS 2", "technology"));
  check("tagKind remains the single authority",
    tagKind("NVIDIA") === "organization" && tagKind("STM32") === "technology");

  // --- event matching ------------------------------------------------------
  console.log("\n--- EVENT MATCHING ---");
  {
    const event = techEvent();
    check("matches on a title word", matchesEventQuery(event, "humanoid"));
    check("matching is case-insensitive", matchesEventQuery(event, "UNITREE"));
    check("matches on a tag", matchesEventQuery(event, "unitree"));
    check("matches on the summary",
      matchesEventQuery(techEvent({ summary: "A new tactile sensor array" }), "tactile"));
    check("does not match unrelated text", !matchesEventQuery(event, "photonics"));
    check("a one-character query never matches", !matchesEventQuery(event, "u"));
    check("an empty query never matches", !matchesEventQuery(event, ""));
    check("a resolved entity reaches its event even with different wording",
      matchesEventQuery(techEvent({ title: "Robot maker files to list", tags: ["UNITREE"] }), "unitree"));
  }

  // --- suggestions ---------------------------------------------------------
  console.log("\n--- AUTOCOMPLETE ---");
  {
    const vocab = buildSuggestions([
      {
        id: "hackaday", name: "Hackaday", url: "https://h.invalid", rss_url: null,
        source_type: "RSS", category: "ENGINEERING", logo: "HAD", enabled: true,
        last_synced: null, status: "IDLE", last_error: null, article_count: 12,
        weight: 1, priority: false, x_user_id: null, x_username: null,
        x_display_name: null, x_profile_url: null, x_verified: null,
      },
    ]);
    check("the vocabulary is built from existing registries",
      vocab.length > 100, `${vocab.length} suggestions`);
    check("it stays small enough to filter in memory", vocab.length < 400);
    check("organisations are present",
      vocab.some((v) => v.label === "NVIDIA" && v.kind === "organization"));
    check("technologies are present",
      vocab.some((v) => v.label === "STM32" && v.kind === "technology"));
    check("categories are present", vocab.some((v) => v.kind === "category"));
    check("tech nodes are present", vocab.some((v) => v.kind === "node"));
    check("sources are present",
      vocab.some((v) => v.label === "Hackaday" && v.kind === "source"));
    // A label may legitimately appear under two kinds — ROBOTICS is both a
    // category page and a knowledge-graph node, which are different
    // destinations. What must not happen is the same label pointing at the
    // same place twice.
    const pairs = vocab.map((v) => `${v.label}|${v.href}`);
    check("no suggestion is duplicated",
      new Set(pairs).size === pairs.length,
      `${pairs.length - new Set(pairs).size} duplicate(s)`);
    check("category-kind tags are not emitted as technologies",
      !vocab.some((v) => v.label === "ROBOTICS" && v.kind === "technology"));

    const nv = filterSuggestions(vocab, "nvid", 8);
    check("a prefix query matches", nv.some((s) => s.label === "NVIDIA"), nv.map((s) => s.label).join(", "));
    check("suggestions route to the entity",
      nv.find((s) => s.label === "NVIDIA")?.href === "/organization/NVIDIA");

    const exact = filterSuggestions(vocab, "ARM", 8);
    check("an exact match ranks first", exact[0]?.label === "ARM", exact[0]?.label);

    check("the limit is honoured", filterSuggestions(vocab, "a", 3).length <= 3);
    check("an empty query suggests nothing", filterSuggestions(vocab, "", 8).length === 0);
    check("an unmatched query suggests nothing",
      filterSuggestions(vocab, "zzzqqq", 8).length === 0);
    check("filtering is deterministic",
      JSON.stringify(filterSuggestions(vocab, "ro", 8)) ===
        JSON.stringify(filterSuggestions(vocab, "ro", 8)));
  }

  // --- store: entity profile ----------------------------------------------
  console.log("\n--- ENTITY PROFILE (MemoryStore) ---");
  {
    const store = new MemoryStore();
    await store.upsertTechEvents([techEvent({ id: "evt_prof", tags: ["NVIDIA"] })]);
    await store.insertArticles([
      article({ id: "ep1", url_hash: "h_ep1", tags: ["NVIDIA", "GPU"], importance_score: 90, published_at: daysAgo(1), category: "SEMICONDUCTORS" }),
      article({ id: "ep2", url_hash: "h_ep2", tags: ["NVIDIA", "GPU"], importance_score: 70, published_at: daysAgo(2), category: "AI" }),
      article({ id: "ep3", url_hash: "h_ep3", tags: ["NVIDIA"], importance_score: 60, published_at: daysAgo(10), category: "AI", event_id: "evt_prof" }),
      article({ id: "ep4", url_hash: "h_ep4", tags: ["STM32"], importance_score: 80 }),
    ]);

    const profile = (await store.entityProfile("NVIDIA"))!;
    check("the profile counts only tagged articles", profile.article_count === 3,
      `${profile.article_count}`);
    check("recent and prior windows are separated",
      profile.articles_7d === 2 && profile.articles_prior_7d === 1,
      `${profile.articles_7d}/${profile.articles_prior_7d}`);
    check("first and last seen bound the tagged set",
      profile.first_seen_at === daysAgo(10) && profile.last_seen_at === daysAgo(1));
    check("categories are collected", profile.categories.length === 2,
      profile.categories.join(", "));
    check("co-occurring tags are counted",
      profile.related.find((r) => r.tag === "GPU")?.count === 2,
      profile.related.map((r) => `${r.tag}:${r.count}`).join(" "));
    check("the entity's own tag is excluded from related",
      !profile.related.some((r) => r.tag === "NVIDIA"));
    check("an unrelated tag is not listed",
      !profile.related.some((r) => r.tag === "STM32"));
    check("events carrying the tag are found",
      profile.events.length === 1 && profile.events[0].id === "evt_prof");
    check("top articles are ranked by importance",
      profile.top_article_ids[0] === "ep1", profile.top_article_ids.join(", "));
    check("a tag with no articles has no profile",
      (await store.entityProfile("PHOTONICS")) === null);
    check("limits are respected",
      (await store.entityProfile("NVIDIA", { articleLimit: 1 }))!.top_article_ids.length === 1);
  }

  // --- store: event search -------------------------------------------------
  console.log("\n--- EVENT SEARCH (MemoryStore) ---");
  {
    const store = new MemoryStore();
    await store.upsertTechEvents([
      techEvent({ id: "evt_a", title: "Unitree humanoid goes public", tags: ["UNITREE"] }),
      techEvent({ id: "evt_b", title: "New STM32 development board", tags: ["STM32"] }),
    ]);
    await store.insertArticles([
      article({ id: "es1", url_hash: "h_es1", event_id: "evt_a" }),
    ]);

    const byTitle = await store.searchEvents("humanoid", 10);
    check("events are found by title", byTitle.some((e) => e.id === "evt_a"));
    const byTag = await store.searchEvents("STM32", 10);
    check("events are found by tag", byTag.some((e) => e.id === "evt_b"));
    check("unrelated queries return nothing",
      (await store.searchEvents("photonics", 10)).length === 0);
    check("the limit is honoured", (await store.searchEvents("e", 1)).length <= 1);
    check("a short query is not treated as a wildcard",
      (await store.searchEvents("u", 10)).length === 0);
  }

  // --- malformed input -----------------------------------------------------
  console.log("\n--- MALFORMED INPUT ---");
  {
    const nasty = ["'; drop table articles; --", "%%%", "((((", '"unbalanced', "\\\\", "   "];
    let survived = 0;
    for (const q of nasty) {
      try {
        resolveEntity(q);
        matchesEventQuery(techEvent(), q);
        filterSuggestions(buildSuggestions(), q, 5);
        survived++;
      } catch {
        // counted by omission
      }
    }
    check("malformed queries are handled without throwing",
      survived === nasty.length, `${survived}/${nasty.length}`);
    check("a SQL-shaped query resolves to no entity",
      resolveEntity("'; drop table articles; --") === null);
    // Regression: "TI" (Texas Instruments) used to match inside "articles",
    // so any prose containing those two letters resolved to an organisation.
    check("a short tag is not matched inside an unrelated word",
      resolveEntity("the articles were interesting") === null);
    check("but a substantial tag is still found inside a phrase",
      resolveEntity("what is new with nvidia gpus")?.tag === "NVIDIA");
    check("and a short tag still resolves when typed exactly",
      resolveEntity("TI")?.tag === "TI");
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
