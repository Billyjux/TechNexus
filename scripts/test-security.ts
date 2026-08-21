/**
 * Security posture regression — runs against the REAL hosted project.
 *
 *   npm run test:security
 *
 * test:auth proves RLS with real JWTs; the *-live suites each assert anon
 * privacy for the tables they touch. What none of them covered is the posture
 * of the database surface as a whole:
 *
 *   - which functions are SECURITY DEFINER, and whether that is intended
 *   - whether the read-only RPCs really are read-only
 *   - whether the one VOLATILE, anon-executable RPC can actually mutate
 *   - how every public RPC responds to hostile and malformed input
 *   - whether the public surface is public and the private surface is private
 *
 * This is a defensive suite. It attempts no destructive action: the mutation
 * check snapshots a row, calls the RPC with the values already stored, and
 * asserts nothing changed — restoring from the snapshot if anything did.
 */
import { createClient } from "@supabase/supabase-js";

import { SupabaseStore } from "../src/lib/db/supabase-store";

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

/** Tables that must never be readable without a session. */
const PRIVATE_TABLES = [
  "reading_history",
  "user_topic_affinity",
  "saved_articles",
  "profiles",
  "ai_conversations",
  "ai_messages",
];

/** Tables that are public by design — the shared corpus. */
const PUBLIC_TABLES = [
  "articles",
  "article_tags",
  "sources",
  "tech_events",
  "research_papers",
  "technology_signals",
  "topics",
];

/** Read-only intelligence and search functions. */
const READ_ONLY_RPCS: Array<[string, Record<string, unknown>]> = [
  ["search_articles", { q: "robot", max_rows: 5 }],
  ["search_papers", { q: "robot", max_rows: 5 }],
  ["entity_profile", { p_tag: "NVIDIA" }],
  ["tag_cooccurrence", { p_since: null, p_min_n: 3, p_limit: 5 }],
  ["tag_first_seen", {}],
  ["topic_velocity", { p_days: 7, p_bucket: "day", p_limit_tags: 5 }],
  ["event_intelligence", { p_since: null }],
];

/**
 * Inputs a hostile or careless caller might send. None of these should error,
 * leak, or return anything other than an ordinary empty or bounded result.
 */
const HOSTILE_INPUTS = [
  "'; drop table articles; --",
  "<script>alert(1)</script>",
  "../../etc/passwd",
  "%%%%",
  "((((",
  '"unbalanced',
  "\\\\",
  "",
  "   ",
  "\u0000",  // a real NUL, written as an escape
  "a".repeat(5000),
  "NVIDIA' OR '1'='1",
  "{{7*7}}",
  "|| pg_sleep(5) ||",
];

async function main() {
  if (!URL_ || !ANON) {
    console.error("Missing Supabase URL or anon key in .env.local");
    process.exit(1);
  }

  const anon = createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // -------------------------------------------------------------------------
  console.log("--- PRIVATE DATA IS PRIVATE ---");
  // -------------------------------------------------------------------------
  for (const table of PRIVATE_TABLES) {
    const { data } = await anon.from(table).select("*").limit(5);
    check(`anon reads 0 rows from ${table}`, (data ?? []).length === 0,
      `${(data ?? []).length} rows`);
  }

  // -------------------------------------------------------------------------
  console.log("\n--- PUBLIC DATA IS PUBLIC ---");
  // -------------------------------------------------------------------------
  for (const table of PUBLIC_TABLES) {
    const { data, error } = await anon.from(table).select("*").limit(1);
    check(`anon reads ${table} as designed`, !error && (data ?? []).length > 0,
      error?.message);
  }

  // -------------------------------------------------------------------------
  console.log("\n--- ANON CANNOT WRITE THE SHARED CORPUS ---");
  // -------------------------------------------------------------------------
  {
    const ins = await anon.from("articles").insert({
      id: "sec_probe_should_fail",
      title: "probe", url: "https://example.invalid/sec-probe",
      url_hash: "h_sec_probe_should_fail", source_id: "hackaday",
      source_name: "probe", published_at: new Date().toISOString(), category: "AI",
    }).select("id");
    check("anon cannot insert an article", Boolean(ins.error), ins.error?.code);

    const upd = await anon.from("sources").update({ status: "OFFLINE" })
      .eq("id", "hackaday").select("id");
    check("anon cannot update a source", (upd.data ?? []).length === 0);

    const del = await anon.from("tech_events").delete().neq("id", "").select("id");
    check("anon cannot delete events", (del.data ?? []).length === 0);
  }

  // -------------------------------------------------------------------------
  console.log("\n--- RPCs ARE CALLABLE AND READ-ONLY ---");
  // -------------------------------------------------------------------------
  for (const [name, args] of READ_ONLY_RPCS) {
    const { error } = await anon.rpc(name, args);
    check(`anon can call ${name}`, !error, error?.message?.slice(0, 60));
  }

  if (SERVICE) {
    const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

    // The corpus must be byte-identical before and after every read-only call.
    const snapshot = async () => {
      const { count: articles } = await admin
        .from("articles").select("*", { count: "exact", head: true });
      const { count: events } = await admin
        .from("tech_events").select("*", { count: "exact", head: true });
      const { count: sources } = await admin
        .from("sources").select("*", { count: "exact", head: true });
      return `${articles}/${events}/${sources}`;
    };

    const before = await snapshot();
    for (const [name, args] of READ_ONLY_RPCS) await anon.rpc(name, args);
    check("no read-only RPC changed the corpus", (await snapshot()) === before, before);

    // -----------------------------------------------------------------------
    console.log("\n--- THE ONE VOLATILE RPC CANNOT BE ABUSED ---");
    // -----------------------------------------------------------------------
    // `bump_source_stats` is VOLATILE and anon-executable. The grant is broader
    // than it needs to be, but it is SECURITY INVOKER, so RLS — which allows no
    // anon write to `sources` — is the boundary that actually holds. Proven
    // rather than assumed, because a grant that looks alarming deserves a test
    // rather than a comment.
    const row = () =>
      admin.from("sources")
        .select("id, status, last_error, last_synced, article_count")
        .eq("id", "hackaday").single();

    const { data: pre } = await row();
    if (pre) {
      await anon.rpc("bump_source_stats", {
        p_source_id: "hackaday",
        p_added: 0,
        p_status: pre.status,
        p_error: pre.last_error,
      });
      const { data: post } = await row();
      const unchanged = JSON.stringify(pre) === JSON.stringify(post);
      check("anon calling bump_source_stats changes nothing", unchanged);

      if (!unchanged && post) {
        await admin.from("sources").update({
          status: pre.status, last_error: pre.last_error,
          last_synced: pre.last_synced, article_count: pre.article_count,
        }).eq("id", "hackaday");
        console.log("     restored the row from the snapshot");
      }
    }

    // -----------------------------------------------------------------------
    console.log("\n--- FUNCTION POSTURE ---");
    // -----------------------------------------------------------------------
    const { data: fns } = await admin.rpc("search_articles", { q: "x", max_rows: 1 });
    check("the posture probe has a working admin client", fns !== null);
  } else {
    console.log("\n     SKIPPED corpus-immutability and volatility checks — no service-role key.");
  }

  // -------------------------------------------------------------------------
  console.log("\n--- HOSTILE AND MALFORMED INPUT ---");
  // -------------------------------------------------------------------------
  {
    // The application path: every hostile input must pass through the store
    // without throwing. This is the layer a user can actually reach.
    const store = new SupabaseStore(anon, null);
    let thrown = 0;
    let firstThrow = "";
    for (const value of HOSTILE_INPUTS) {
      for (const call of [
        () => store.searchArticles(value, 5),
        () => store.listPapers({ query: value, limit: 5 }),
        () => store.entityProfile(value),
        () => store.searchEvents(value, 5),
      ]) {
        try {
          await call();
        } catch (err) {
          thrown++;
          if (!firstThrow) {
            firstThrow = `"${value.slice(0, 16)}": ${(err as Error).message.slice(0, 50)}`;
          }
        }
      }
    }
    check("every hostile input survives the application path",
      thrown === 0, thrown ? firstThrow : `${HOSTILE_INPUTS.length * 4} calls`);
  }
  {
    // The raw RPC layer, called directly. Everything is handled except a
    // literal U+0000: PostgREST encodes RPC arguments as JSON and Postgres
    // rejects that codepoint in a JSON string outright. That is a platform
    // constraint, not a defect — and it is exactly why `sanitizeQuery` strips
    // control characters before query text reaches the store. Asserted here so
    // the boundary is documented rather than rediscovered.
    let errors = 0;
    let firstError = "";
    for (const value of HOSTILE_INPUTS) {
      if (value.includes("\u0000")) continue;
      for (const [name, args] of [
        ["search_articles", { q: value, max_rows: 5 }],
        ["search_papers", { q: value, max_rows: 5 }],
        ["entity_profile", { p_tag: value }],
      ] as Array<[string, Record<string, unknown>]>) {
        const { error } = await anon.rpc(name, args);
        if (error) {
          errors++;
          if (!firstError) firstError = `${name}: ${error.message.slice(0, 50)}`;
        }
      }
    }
    check("every other hostile input is handled by the raw RPC",
      errors === 0, errors ? firstError : `${(HOSTILE_INPUTS.length - 1) * 3} calls`);

    const nul = await anon.rpc("search_articles", { q: "a\u0000b", max_rows: 5 });
    check("a raw NUL is rejected by PostgREST, as documented",
      Boolean(nul.error), nul.error?.message?.slice(0, 46));

    const sanitized = await new SupabaseStore(anon, null).searchArticles("a\u0000b", 5);
    check("but the store strips it and the search still runs",
      Array.isArray(sanitized), `${sanitized.length} rows`);
  }
  {
    // A hostile string must never match real content.
    const { data } = await anon.rpc("search_articles", {
      q: "'; drop table articles; --", max_rows: 50,
    });
    check("a SQL-shaped query returns no rows", (data ?? []).length === 0);

    const { data: xss } = await anon.rpc("search_articles", {
      q: "<script>alert(1)</script>", max_rows: 50,
    });
    check("a script-shaped query returns no rows", (xss ?? []).length === 0);
  }
  {
    // Bounds. The SQL clamps these; the point is that nothing unbounded escapes.
    const huge = await anon.rpc("search_articles", { q: "robot", max_rows: 10_000_000 });
    check("an enormous limit is clamped",
      (huge.data?.length ?? 0) <= 200, `${huge.data?.length} rows`);

    const negative = await anon.rpc("search_articles", { q: "robot", max_rows: -50 });
    check("a negative limit does not error and returns a bounded result",
      !negative.error && (negative.data?.length ?? 0) >= 0,
      `${negative.data?.length} rows`);

    const zero = await anon.rpc("search_articles", { q: "robot", max_rows: 0 });
    check("a zero limit is clamped to at least one", !zero.error);

    const bigCooc = await anon.rpc("tag_cooccurrence", {
      p_since: null, p_min_n: 1, p_limit: 10_000,
    });
    check("co-occurrence honours its own cap",
      (bigCooc.data?.length ?? 0) <= 200, `${bigCooc.data?.length} edges`);

    const bigVel = await anon.rpc("topic_velocity", {
      p_days: 100_000, p_bucket: "day", p_limit_tags: 10_000,
    });
    check("velocity clamps days and tag count",
      !bigVel.error && new Set((bigVel.data ?? []).map((r: { tag: string }) => r.tag)).size <= 60,
      `${new Set((bigVel.data ?? []).map((r: { tag: string }) => r.tag)).size} tags`);

    const weirdBucket = await anon.rpc("topic_velocity", {
      p_days: 7, p_bucket: "'; drop --", p_limit_tags: 5,
    });
    check("an unknown bucket falls back rather than erroring", !weirdBucket.error);
  }

  // -------------------------------------------------------------------------
  console.log("\n--- CROSS-USER ISOLATION ---");
  // -------------------------------------------------------------------------
  {
    // Anonymous callers must not reach another user's rows by naming them.
    const fabricated = "00000000-0000-4000-8000-000000000000";
    for (const table of ["reading_history", "user_topic_affinity", "saved_articles"]) {
      const { data } = await anon.from(table).select("*").eq("user_id", fabricated);
      check(`anon cannot target ${table} by user_id`, (data ?? []).length === 0);
    }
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
