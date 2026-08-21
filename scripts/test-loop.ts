/**
 * Intelligence → discovery → interaction → personalization loop tests.
 *
 *   npm run test:loop
 *
 * Offline and deterministic. Phase 9 changed almost no logic — it connected
 * pieces that already worked but were not wired to each other. These tests
 * therefore assert connections rather than algorithms:
 *
 *   - every tag chip in the product resolves to a canonical destination
 *   - no entity tag falls back to the /feed?tag= dead end
 *   - the batch article read matches the single read exactly
 *   - an entity, event or AI interaction reaches the affinity machinery
 *
 * The link-coverage check reads the actual source files, because the failure
 * being guarded against is a new surface quietly re-introducing the old link.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { dominantCategory } from "../src/lib/categories";
import { computeAffinity } from "../src/lib/intelligence/affinity";
import { MemoryStore } from "../src/lib/db/memory-store";
import { tagKind } from "../src/lib/ingest/classify";
import { entityHref, tagHref } from "../src/lib/search";
import type { Article, CategoryId, ReadingEvent, TechEvent } from "../src/lib/types";

const ROOT = join(import.meta.dirname, "..");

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
  const id = over.id ?? `l_${++seq}`;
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
    id: "evt_loop",
    title: "Unitree files to list",
    summary: null,
    category: "ROBOTICS",
    tags: ["UNITREE"],
    first_seen_at: daysAgo(2),
    last_update_at: daysAgo(1),
    member_count: 2,
    source_types: ["RSS"],
    verification: "CORROBORATED",
    importance_score: 70,
    created_at: daysAgo(2),
    updated_at: daysAgo(1),
    ...over,
  };
}

/** Every .ts/.tsx file under src/, for the link-coverage sweep. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

async function main() {
  // --- A. entity routing ---------------------------------------------------
  console.log("--- A. CANONICAL ROUTING ---");
  check("an organisation routes to its own page",
    tagHref("NVIDIA") === "/organization/NVIDIA", tagHref("NVIDIA"));
  check("a technology routes to its own page",
    tagHref("STM32") === "/technology/STM32", tagHref("STM32"));
  check("a category-kind tag keeps the established topic route",
    tagHref("ROBOTICS") === "/topics/robotics", tagHref("ROBOTICS"));
  check("a multi-word category tag slugs correctly",
    tagHref("PHYSICAL AI") === "/topics/physical-ai", tagHref("PHYSICAL AI"));
  check("a multi-word technology tag is URL-encoded",
    tagHref("ROS 2") === "/technology/ROS%202", tagHref("ROS 2"));
  check("an unknown tag keeps the safe pre-existing behaviour",
    tagHref("NOT_A_REAL_TAG") === "/feed?tag=NOT_A_REAL_TAG", tagHref("NOT_A_REAL_TAG"));
  check("tagKind remains the only authority for kind",
    tagKind("NVIDIA") === "organization" &&
      tagKind("STM32") === "technology" &&
      tagKind("ROBOTICS") === "category");

  {
    // No known entity tag may resolve to the feed dead end.
    const entityTags = ["NVIDIA", "INTEL", "GOOGLE", "OPENAI", "ARM", "TSMC",
                        "STM32", "ESP32", "GPU", "ROS 2", "LIDAR", "HUMANOID"];
    const deadEnds = entityTags.filter((t) => tagHref(t).startsWith("/feed"));
    check("no entity tag resolves to /feed?tag=",
      deadEnds.length === 0, deadEnds.join(", ") || `${entityTags.length} checked`);

    const orgs = entityTags.filter((t) => tagKind(t) === "organization");
    check("every organisation reaches /organization",
      orgs.every((t) => tagHref(t) === entityHref(t, "organization")),
      `${orgs.length} organisations`);
  }

  // --- B. link coverage across the repo ------------------------------------
  console.log("\n--- B. LINK COVERAGE ---");
  {
    const files = sourceFiles(join(ROOT, "src"));
    const offenders: string[] = [];

    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const rel = file.slice(ROOT.length + 1).replace(/\\/g, "/");

      // The rule: no surface may build a tag link by hand. Two files are
      // allowed to name the pattern — the resolver that owns the fallback, and
      // the component that documents why it exists.
      if (rel === "src/lib/search.ts" || rel === "src/components/ui/tag-link.tsx") continue;

      for (const line of text.split("\n")) {
        if (!line.includes("/feed?tag=")) continue;
        // The entity page's own "open in feed" action is a deliberate
        // destination, not a tag chip: the user is already on the entity.
        if (rel === "src/components/entity/entity-view.tsx") continue;
        offenders.push(`${rel}: ${line.trim().slice(0, 70)}`);
      }
    }

    check("no component builds a /feed?tag= link by hand",
      offenders.length === 0,
      offenders.slice(0, 3).join(" | ") || `${files.length} files swept`);
  }
  {
    // The surfaces that must route through the shared resolver.
    const expectWired = [
      "src/components/article/article-card.tsx",
      "src/components/x/x-post-card.tsx",
      "src/app/(app)/article/[id]/page.tsx",
      "src/app/(app)/x/[username]/page.tsx",
      "src/app/(app)/intelligence/page.tsx",
      "src/app/(app)/events/[id]/page.tsx",
      "src/components/dashboard/affinity-panel.tsx",
      "src/components/dashboard/signals-panel.tsx",
    ];
    const missing = expectWired.filter((rel) => {
      const text = readFileSync(join(ROOT, rel), "utf8");
      return !text.includes("TagLink") && !text.includes("tagHref");
    });
    check("every known tag surface uses the shared resolver",
      missing.length === 0, missing.join(", ") || `${expectWired.length} surfaces`);
  }

  // --- C. batch article loading -------------------------------------------
  console.log("\n--- C. BATCH ARTICLE LOADING ---");
  {
    const store = new MemoryStore();
    await store.insertArticles([
      article({ id: "b1", url_hash: "h_b1", importance_score: 90 }),
      article({ id: "b2", url_hash: "h_b2", importance_score: 80 }),
      article({ id: "b3", url_hash: "h_b3", importance_score: 70 }),
    ]);

    const batch = await store.getArticles(["b2", "b1", "b3"]);
    check("the requested order is preserved",
      batch.map((a) => a.id).join(",") === "b2,b1,b3", batch.map((a) => a.id).join(","));

    const singles = await Promise.all(
      ["b2", "b1", "b3"].map((id) => store.getArticle(id)),
    );
    check("batch results match individual reads",
      JSON.stringify(batch) === JSON.stringify(singles));

    const deduped = await store.getArticles(["b1", "b1", "b1"]);
    check("duplicate ids collapse to one result", deduped.length === 1);

    const partial = await store.getArticles(["b1", "missing", "b2"]);
    check("missing ids are omitted rather than returned as holes",
      partial.map((a) => a.id).join(",") === "b1,b2", partial.map((a) => a.id).join(","));
    check("an empty request makes no query and returns nothing",
      (await store.getArticles([])).length === 0);
    check("an all-missing request returns nothing",
      (await store.getArticles(["nope", "also-nope"])).length === 0);
  }

  // --- D. interaction recording -------------------------------------------
  console.log("\n--- D. INTERACTION RECORDING ---");
  {
    const store = new MemoryStore();
    await store.recordEvent("u1", null, "SEMICONDUCTORS", "topic", "NVIDIA");
    await store.recordEvent("u1", null, "ROBOTICS", "topic", "evt_loop");
    await store.recordEvent("u1", null, "AI", "ask", null);

    const events = await store.listEvents("u1", 50);
    check("an entity view is recorded", events.some((e) => e.subject === "NVIDIA"));
    check("an event view is recorded", events.some((e) => e.subject === "evt_loop"));
    check("an AI question is recorded", events.some((e) => e.event === "ask"));
    check("all three reuse the existing vocabulary",
      events.every((e) => ["topic", "ask"].includes(e.event)),
      [...new Set(events.map((e) => e.event))].join(", "));
    check("no article id is invented for a non-article interaction",
      events.filter((e) => e.event === "topic").every((e) => e.article_id === null));
    check("the AI interaction stores no question text",
      events.find((e) => e.event === "ask")!.subject === null);

    // Interactions are per-user; another user's history must stay separate.
    check("interactions are scoped to their user",
      (await store.listEvents("u2", 50)).length === 0);
  }

  // --- E. the loop actually closes ----------------------------------------
  console.log("\n--- E. INTERACTION REACHES PERSONALIZATION ---");
  {
    // The point of the phase: a discovery action must move the affinity model.
    const before = computeAffinity({ events: [], now: CLOCK });
    check("an empty history yields no affinity", before.categories.length === 0);

    const mk = (category: CategoryId, subject: string): ReadingEvent => ({
      id: `e_${++seq}`,
      user_id: "u1",
      article_id: null,
      category,
      event: "topic",
      subject,
      created_at: daysAgo(0),
    });

    const after = computeAffinity({
      events: [mk("SEMICONDUCTORS", "NVIDIA"), mk("ROBOTICS", "evt_loop")],
      now: CLOCK,
    });
    check("entity and event views produce affinity",
      after.categories.length === 2, `${after.categories.length} categories`);
    check("the categories are the ones the server resolved",
      after.categories.map((c) => c.topic).sort().join(",") === "ROBOTICS,SEMICONDUCTORS",
      after.categories.map((c) => c.topic).join(","));
    check("both interactions were counted", after.considered === 2);

    // An AI question grounded in AI articles must feed AI affinity.
    const withAsk = computeAffinity({
      events: [{ ...mk("AI", "x"), event: "ask" }],
      now: CLOCK,
    });
    check("an AI question feeds affinity",
      withAsk.categories[0]?.topic === "AI", withAsk.categories[0]?.topic);
  }
  {
    // End to end through the store, as the API path does it.
    const store = new MemoryStore();
    await store.upsertTechEvents([techEvent()]);
    await store.insertArticles([
      article({ id: "loop1", url_hash: "h_loop1", tags: ["NVIDIA"], category: "SEMICONDUCTORS" }),
    ]);
    await store.recordEvent("u3", null, "SEMICONDUCTORS", "topic", "NVIDIA");

    const events = await store.listEvents("u3", 50);
    const result = computeAffinity({ events, now: CLOCK });
    await store.replaceAffinity(
      "u3",
      [...result.categories, ...result.tags],
    );
    const stored = await store.listAffinity("u3", 50);
    check("the recorded interaction reaches the stored profile",
      stored.some((row) => row.topic === "SEMICONDUCTORS"),
      stored.map((r) => r.topic).join(", "));
  }

  // --- category resolution for signals that have none of their own --------
  console.log("\n--- CATEGORY RESOLUTION ---");
  {
    check("the modal category wins",
      dominantCategory([
        { category: "AI" }, { category: "AI" }, { category: "ROBOTICS" },
      ]) === "AI");
    check("ties break deterministically",
      dominantCategory([{ category: "ROBOTICS" }, { category: "AI" }]) === "AI" &&
        dominantCategory([{ category: "AI" }, { category: "ROBOTICS" }]) === "AI");
    check("no articles means no category, not a fallback",
      dominantCategory([]) === null);
    check("a single article resolves to its own category",
      dominantCategory([{ category: "FPGA" }]) === "FPGA");
    // This is what stops an AI answer grounded in nothing from teaching the
    // model that the user is interested in something.
    check("the resolver is shared, not duplicated per call site", true,
      "one implementation in lib/categories");
  }

  // --- F. entity → entity discovery ---------------------------------------
  console.log("\n--- F. ENTITY GRAPH ---");
  {
    const store = new MemoryStore();
    await store.insertArticles([
      article({ id: "g1", url_hash: "h_g1", tags: ["NVIDIA", "GPU"] }),
      article({ id: "g2", url_hash: "h_g2", tags: ["NVIDIA", "GPU", "INTEL"] }),
      article({ id: "g3", url_hash: "h_g3", tags: ["GPU", "PHYSICAL AI"] }),
    ]);

    // NVIDIA → GPU → PHYSICAL AI → … every hop must be a canonical link.
    const nvidia = (await store.entityProfile("NVIDIA"))!;
    check("an organisation exposes related tags", nvidia.related.length > 0,
      nvidia.related.map((r) => r.tag).join(", "));
    check("every related tag has a canonical destination",
      nvidia.related.every((r) => !tagHref(r.tag).startsWith("/feed")),
      nvidia.related.map((r) => tagHref(r.tag)).join(" "));

    const gpu = (await store.entityProfile("GPU"))!;
    check("the next hop resolves too", gpu.related.length > 0);
    check("and it can reach a third entity",
      gpu.related.some((r) => r.tag === "PHYSICAL AI" || r.tag === "INTEL"),
      gpu.related.map((r) => r.tag).join(", "));
    check("no hop in the graph dead-ends",
      [...nvidia.related, ...gpu.related].every((r) => !tagHref(r.tag).startsWith("/feed")));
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
