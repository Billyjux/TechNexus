/**
 * Discovery → personalization loop — live verification.
 *
 *   npm run test:loop-live
 *
 * Follows test:stance / test:intelligence / test:events-live: every figure the
 * application relies on is recomputed independently from ordinary selects and
 * compared, rather than trusting the code path under test.
 *
 * Read-only against real data. The interaction assertions run against an
 * isolated throwaway user created and deleted here — the real user's reading
 * history is read but never written to, because a test that mutates the
 * profile it is measuring proves nothing and corrupts the thing it checks.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { computeAffinity } from "../src/lib/intelligence/affinity";
import { SupabaseStore } from "../src/lib/db/supabase-store";
import { tagKind } from "../src/lib/ingest/classify";
import { tagHref } from "../src/lib/search";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Reported below as a missing credential.
  }
}

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

let passed = 0;
let failed = 0;
const failures: string[] = [];
const createdUserIds: string[] = [];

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

function asUser(token: string): SupabaseClient {
  return createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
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
  console.log("--- CANONICAL LINKS OVER LIVE TAGS ---");
  // -------------------------------------------------------------------------
  interface TagRow { tag: string }
  const tagRows = await fetchAll<TagRow>(anon, "article_tags", "tag");
  const liveTags = [...new Set(tagRows.map((r) => r.tag))];
  check("live tags readable anonymously", liveTags.length > 0, `${liveTags.length} distinct tags`);

  {
    // Every tag actually present in the corpus must reach a real destination.
    const byTarget = { organization: 0, technology: 0, topic: 0, feed: 0 };
    const feedFallbacks: string[] = [];
    for (const tag of liveTags) {
      const href = tagHref(tag);
      if (href.startsWith("/organization/")) byTarget.organization++;
      else if (href.startsWith("/technology/")) byTarget.technology++;
      else if (href.startsWith("/topics/")) byTarget.topic++;
      else {
        byTarget.feed++;
        feedFallbacks.push(tag);
      }
    }
    console.log(
      `     ${byTarget.organization} → /organization · ${byTarget.technology} → /technology · ` +
        `${byTarget.topic} → /topics · ${byTarget.feed} → /feed fallback`,
    );
    check("every live tag resolves to a canonical destination",
      byTarget.feed === 0, feedFallbacks.slice(0, 5).join(", "));
    check("organisations and technologies are both represented",
      byTarget.organization > 0 && byTarget.technology > 0);
    check("kind assignment agrees with tagKind for every live tag",
      liveTags.every((t) => {
        const href = tagHref(t);
        const kind = tagKind(t);
        if (kind === "organization") return href.startsWith("/organization/");
        if (kind === "category") return href.startsWith("/topics/");
        return href.startsWith("/technology/");
      }));
  }

  // -------------------------------------------------------------------------
  console.log("\n--- BATCH READ MATCHES INDIVIDUAL READ ---");
  // -------------------------------------------------------------------------
  {
    const profile = await store.entityProfile("NVIDIA", { articleLimit: 8 });
    check("an entity profile is available to drive the comparison", profile !== null);

    if (profile) {
      const ids = profile.top_article_ids;
      const batch = await store.getArticles(ids);
      const singles = (
        await Promise.all(ids.map((id) => store.getArticle(id)))
      ).filter((a) => a !== null);

      check("batch returns the same articles as individual reads",
        JSON.stringify(batch) === JSON.stringify(singles),
        `${batch.length} vs ${singles.length}`);
      check("batch preserves the profile's ranking",
        batch.map((a) => a.id).join(",") === ids.join(","),
        batch.map((a) => a.id).slice(0, 3).join(","));

      const deduped = await store.getArticles([ids[0], ids[0], ids[0]]);
      check("duplicate ids collapse against live data", deduped.length === 1);

      const withMissing = await store.getArticles([ids[0], "art_does_not_exist", ids[1]]);
      check("a missing id is omitted, not an error",
        withMissing.map((a) => a.id).join(",") === `${ids[0]},${ids[1]}`);
      check("an empty batch returns nothing", (await store.getArticles([])).length === 0);
    }
  }

  // -------------------------------------------------------------------------
  console.log("\n--- ENTITY PROFILE STILL MATCHES INDEPENDENT RECOMPUTATION ---");
  // -------------------------------------------------------------------------
  {
    interface ArticleRow { id: string; published_at: string; importance_score: number }
    const articles = await fetchAll<ArticleRow>(anon, "articles", "id, published_at, importance_score");
    const allTags = await fetchAll<{ article_id: string; tag: string }>(
      anon, "article_tags", "article_id, tag",
    );
    const byId = new Map(articles.map((a) => [a.id, a]));

    let mismatches = 0;
    let detail = "";
    for (const tag of ["NVIDIA", "GPU", "ROBOTICS"]) {
      const profile = await store.entityProfile(tag, { relatedLimit: 50, articleLimit: 50 });
      const tagged = allTags
        .filter((r) => r.tag === tag)
        .map((r) => byId.get(r.article_id))
        .filter((a): a is ArticleRow => a !== undefined);
      if (!profile || profile.article_count !== tagged.length) {
        mismatches++;
        if (!detail) detail = `${tag}: rpc ${profile?.article_count} vs local ${tagged.length}`;
      }
    }
    check("Phase 8 entity profiles are unaffected by Phase 9",
      mismatches === 0, mismatches ? detail : "3 tags verified");
  }

  // -------------------------------------------------------------------------
  console.log("\n--- EXISTING USER DATA IS INTACT AND PRIVATE ---");
  // -------------------------------------------------------------------------
  for (const table of ["reading_history", "user_topic_affinity", "saved_articles",
                       "ai_conversations", "ai_messages", "profiles"]) {
    const probe = await anon.from(table).select("*").limit(1);
    check(`anon reads no ${table}`, (probe.data ?? []).length === 0);
  }

  if (!SERVICE) {
    console.log("\n     SKIPPED interaction round-trip — no service-role key.");
  } else {
    const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

    // Snapshot the real user's history so the test can prove it was untouched.
    const { count: beforeCount } = await admin
      .from("reading_history").select("*", { count: "exact", head: true });

    // -----------------------------------------------------------------------
    console.log("\n--- INTERACTION ROUND TRIP (ISOLATED USER) ---");
    // -----------------------------------------------------------------------
    const stamp = Date.now();
    const email = `technexus-looptest-${stamp}@example.com`;
    const password = `Ll1!${stamp}llll`;

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
    });
    check("throwaway user created", !createErr && Boolean(created.user), createErr?.message);
    if (!created?.user) return;
    createdUserIds.push(created.user.id);
    const userId = created.user.id;

    const auth = createClient(URL_, ANON, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: session } = await auth.auth.signInWithPassword({ email, password });
    if (!session.session) {
      check("signed in", false);
      return;
    }
    const userStore = new SupabaseStore(asUser(session.session.access_token), admin);

    // The three Phase 9 signals, recorded exactly as the API records them.
    await userStore.recordEvent(userId, null, "SEMICONDUCTORS", "topic", "NVIDIA");
    await userStore.recordEvent(userId, null, "ROBOTICS", "topic", "evt_live_probe");
    await userStore.recordEvent(userId, null, "AI", "ask", null);

    const events = await userStore.listEvents(userId, 50);
    check("all three interactions persisted", events.length === 3, `${events.length}`);
    check("an entity view is stored with its tag as subject",
      events.some((e) => e.event === "topic" && e.subject === "NVIDIA"));
    check("an event view is stored with its event id as subject",
      events.some((e) => e.event === "topic" && e.subject === "evt_live_probe"));
    check("the AI interaction stores no question text",
      events.find((e) => e.event === "ask")?.subject === null);
    check("no article id was invented",
      events.every((e) => e.article_id === null));

    // The loop closes: those interactions must move the affinity model.
    const result = computeAffinity({ events });
    await userStore.replaceAffinity(userId, [...result.categories, ...result.tags]);
    const affinity = await userStore.listAffinity(userId, 50);
    check("the interactions reached the stored affinity profile",
      affinity.length > 0, affinity.map((a) => `${a.topic}:${a.score}`).join(" "));
    check("every category the server resolved is represented",
      ["SEMICONDUCTORS", "ROBOTICS", "AI"].every((c) =>
        affinity.some((a) => a.topic === c)),
      affinity.map((a) => a.topic).join(", "));

    // Isolation: this user's rows must be invisible to anyone else.
    const { data: leaked } = await anon
      .from("reading_history").select("*").eq("user_id", userId);
    check("the throwaway user's interactions are invisible to anon",
      (leaked ?? []).length === 0);

    const { count: afterCount } = await admin
      .from("reading_history").select("*", { count: "exact", head: true });
    check("the real user's history was not written to",
      (afterCount ?? 0) === (beforeCount ?? 0) + 3,
      `${beforeCount} → ${afterCount} (+3 from the throwaway user)`);
  }

  console.log(`\n${passed}/${passed + failed} checks passed.`);
  if (failed) console.log(`Failed: ${failures.join(" | ")}`);
}

async function cleanup() {
  if (!SERVICE || createdUserIds.length === 0) return;
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  for (const id of createdUserIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    console.log(error ? `     cleanup FAILED for ${id}: ${error.message}` : `     cleaned up ${id}`);
  }
}

main()
  .catch((err) => {
    console.error("\nUnexpected error:", (err as Error).message);
    failed++;
  })
  .finally(async () => {
    console.log("\n--- CLEANUP ---");
    await cleanup();
    process.exit(failed > 0 ? 1 : 0);
  });
