/**
 * Database foundation test.
 *
 *   npm run test:schema
 *
 * Applies supabase/schema.sql and every migration to a real Postgres instance
 * (PGlite, in-process — no Docker, no cloud project, no credentials), then
 * proves the things that matter about the persistence layer:
 *
 *   - the schema and each migration execute cleanly, and are idempotent
 *   - the sign-up trigger provisions a profile and default preferences
 *   - RLS actually isolates one user's private rows from another's
 *   - anonymous callers can read the shared corpus and nothing private
 *   - every column the app writes exists, with the type the app sends
 *   - the RPCs the repository calls exist and behave
 *   - ingestion is idempotent at the database level (url_hash conflict)
 *
 * A failure here is a real defect in the schema, not a test artefact.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";

import { splitSqlStatements } from "./lib/sql-split";
import {
  AS_ANON,
  AS_SERVICE,
  SUPABASE_GRANTS_SQL,
  SUPABASE_SHIM_SQL,
  asUser,
} from "./lib/supabase-shim";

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

/** Runs a file statement-by-statement so a failure names the offending SQL. */
async function applyFile(db: PGlite, relPath: string, label: string): Promise<boolean> {
  const sql = readFileSync(join(ROOT, relPath), "utf8");
  const statements = splitSqlStatements(sql);
  let executed = 0;

  for (const statement of statements) {
    // Comment-only chunks carry no statement to run.
    if (!statement.sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").trim()) continue;
    try {
      await db.exec(statement.sql);
      executed++;
    } catch (err) {
      const message = (err as Error).message;
      // pgcrypto is unavailable in PGlite; gen_random_uuid() is core since PG13
      // and Supabase ships pgcrypto, so this is a fixture gap, not a defect.
      if (/pgcrypto|could not open extension/i.test(message)) {
        console.log(`     (skipped in fixture: ${statement.sql.slice(0, 48)}…)`);
        continue;
      }
      check(`${label}: statement at line ${statement.line}`, false, message.slice(0, 200));
      console.log(`     SQL: ${statement.sql.slice(0, 240)}`);
      return false;
    }
  }
  check(`${label} applied`, true, `${executed} statements`);
  return true;
}

async function expectDenied(
  db: PGlite,
  label: string,
  run: () => Promise<unknown>,
  mode: "empty" | "error" = "empty",
) {
  try {
    const result = (await run()) as { rows?: unknown[] };
    if (mode === "empty") {
      const rows = result?.rows ?? [];
      check(label, rows.length === 0, `${rows.length} row(s) visible`);
    } else {
      check(label, false, "expected an error, got success");
    }
  } catch (err) {
    // RLS on write surfaces as a policy violation; that is a pass.
    check(label, mode === "error", (err as Error).message.slice(0, 80));
  }
}

async function main() {
  const db = new PGlite();
  await db.waitReady;
  const version = (await db.query<{ v: string }>("select version() as v")).rows[0].v;
  console.log(`Postgres: ${version.split(",")[0]}\n`);

  // --- fixture -------------------------------------------------------------
  console.log("--- SUPABASE FIXTURE ---");
  await db.exec(SUPABASE_SHIM_SQL);
  check("auth schema + roles created", true);

  // --- schema + migrations -------------------------------------------------
  console.log("\n--- SCHEMA ---");
  if (!(await applyFile(db, "supabase/schema.sql", "schema.sql"))) {
    console.log("\nAborting: schema failed to apply.");
    process.exit(1);
  }

  const MIGRATIONS = [
    "supabase/migrations/001_x_integration.sql",
    "supabase/migrations/002_signals_topics.sql",
    "supabase/migrations/003_grants_and_event_integrity.sql",
    "supabase/migrations/004_personalization.sql",
    "supabase/migrations/005_topic_stance.sql",
    "supabase/migrations/006_intelligence.sql",
    "supabase/migrations/007_event_intelligence.sql",
    "supabase/migrations/008_search.sql",
  ];

  console.log("\n--- MIGRATIONS ---");
  for (const [i, path] of MIGRATIONS.entries()) {
    await applyFile(db, path, `migration ${String(i + 1).padStart(3, "0")}`);
  }

  console.log("\n--- IDEMPOTENCY (re-apply everything) ---");
  let idempotent = await applyFile(db, "supabase/schema.sql", "schema.sql re-applied");
  for (const [i, path] of MIGRATIONS.entries()) {
    idempotent =
      (await applyFile(db, path, `migration ${String(i + 1).padStart(3, "0")} re-applied`)) &&
      idempotent;
  }
  check("full stack is idempotent", idempotent);

  await db.exec(SUPABASE_GRANTS_SQL);

  // --- structure -----------------------------------------------------------
  console.log("\n--- STRUCTURE ---");
  const tables = await db.query<{ table_name: string }>(
    `select table_name from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
  );
  const tableNames = tables.rows.map((r) => r.table_name);
  const expected = [
    "ai_cache", "ai_conversations", "ai_messages", "article_tags", "articles",
    "profiles", "projects", "reading_history", "research_papers", "saved_articles",
    "sources", "tech_events", "technology_signals", "topics", "user_preferences",
    "user_topic_affinity",
  ];
  for (const name of expected) {
    check(`table ${name}`, tableNames.includes(name));
  }

  const rlsOff = await db.query<{ tablename: string }>(
    `select tablename from pg_tables
      where schemaname = 'public' and not rowsecurity order by tablename`,
  );
  check(
    "RLS enabled on every public table",
    rlsOff.rows.length === 0,
    rlsOff.rows.length ? `missing on: ${rlsOff.rows.map((r) => r.tablename).join(", ")}` : "",
  );

  const policyCount = await db.query<{ n: number }>(
    "select count(*)::int as n from pg_policies where schemaname = 'public'",
  );
  check("RLS policies declared", policyCount.rows[0].n >= 15, `${policyCount.rows[0].n} policies`);

  // --- sign-up trigger -----------------------------------------------------
  console.log("\n--- SIGN-UP TRIGGER ---");
  const userA = "11111111-1111-4111-8111-111111111111";
  const userB = "22222222-2222-4222-8222-222222222222";
  await db.exec(`
    insert into auth.users (id, email) values
      ('${userA}', 'a@example.invalid'),
      ('${userB}', 'b@example.invalid');
  `);

  const profiles = await db.query<{ id: string; display_name: string }>(
    "select id, display_name from public.profiles order by display_name",
  );
  check("profile provisioned per user", profiles.rows.length === 2,
    profiles.rows.map((p) => p.display_name).join(", "));

  const prefs = await db.query<{ user_id: string; interests: Record<string, number> }>(
    "select user_id, interests from public.user_preferences",
  );
  check("default preferences provisioned", prefs.rows.length === 2);
  check(
    "default interest profile is populated",
    Object.keys(prefs.rows[0]?.interests ?? {}).length === 17,
    `${Object.keys(prefs.rows[0]?.interests ?? {}).length} categories`,
  );

  // --- corpus writes (service role) ---------------------------------------
  console.log("\n--- CORPUS WRITES ---");
  await db.exec(`
    insert into public.sources (id, name, url, rss_url, source_type, category, logo, weight)
    values ('test-src', 'Test Source', 'https://example.invalid', 'https://example.invalid/feed', 'RSS', 'ROBOTICS', 'TST', 0.9);

    insert into public.articles
      (id, title, url, url_hash, source_id, source_name, published_at, description, content,
       category, tags, importance_score, source_type, metadata)
    values
      ('art_1', 'Humanoid joint module with FOC control', 'https://example.invalid/a', 'hash_1',
       'test-src', 'Test Source', now(), 'A description', 'Body text about actuators',
       'ROBOTICS', array['ACTUATORS','FOC'], 82, 'RSS', '{}'::jsonb),
      ('art_2', 'Second article', 'https://example.invalid/b', 'hash_2',
       'test-src', 'Test Source', now(), 'Another', 'More text', 'EMBEDDED', array['STM32'], 60, 'RSS', '{}'::jsonb);
  `);
  check("sources + articles insert", true);

  const generated = await db.query<{ n: number }>(
    `select count(*)::int as n from public.articles where search_vector @@ websearch_to_tsquery('english', 'humanoid')`,
  );
  check("generated search_vector populated", generated.rows[0].n === 1);

  // Ingestion idempotency at the DB level: same url_hash must not duplicate.
  await db.exec(`
    insert into public.articles
      (id, title, url, url_hash, source_id, source_name, published_at, category, source_type)
    values ('art_dupe', 'Duplicate by url_hash', 'https://example.invalid/a', 'hash_1',
            'test-src', 'Test Source', now(), 'ROBOTICS', 'RSS')
    on conflict (url_hash) do nothing;
  `);
  const articleCount = await db.query<{ n: number }>("select count(*)::int as n from public.articles");
  check("duplicate url_hash rejected", articleCount.rows[0].n === 2, `${articleCount.rows[0].n} articles`);

  // Every column the stores write, with the shapes they send.
  await db.exec(`
    insert into public.tech_events
      (id, title, category, tags, first_seen_at, last_update_at, member_count, source_types, verification, importance_score)
    values ('evt_1', 'Test event', 'ROBOTICS', array['ACTUATORS'], now(), now(), 2, array['RSS','WEBSITE'], 'CONFIRMED', 80);

    update public.articles set event_id = 'evt_1' where id = 'art_1';

    insert into public.technology_signals (topic, count, prior_count, momentum, category, sample_article_ids, computed_at)
    values ('ACTUATORS', 12, 3, 300, 'ROBOTICS', array['art_1'], now());

    insert into public.topics (id, label, category, parent_id, description, keywords)
    values ('robotics', 'ROBOTICS', 'ROBOTICS', null, 'Integration discipline', array['robot']);
    insert into public.topics (id, label, category, parent_id, description, keywords)
    values ('motor-control', 'MOTOR CONTROL', 'CONTROL_SYSTEMS', 'robotics', 'Commutation', array['foc']);

    insert into public.research_papers (id, arxiv_id, title, authors, published_at, abstract, topics, url, primary_category)
    values ('pap_1', '2608.00001', 'A paper', array['A. Author'], now(), 'Abstract text', array['Robotics'], 'https://arxiv.org/abs/2608.00001', 'cs.RO');

    insert into public.article_tags (article_id, tag) values ('art_1', 'ACTUATORS');

    insert into public.ai_cache (key, kind, payload, model) values ('k1', 'summary', '"cached"'::jsonb, 'test-model');
  `);
  check("every corpus table accepts the app's row shape", true);

  // --- RPCs ----------------------------------------------------------------
  console.log("\n--- RPCs ---");
  const search = await db.query<{ id: string }>(
    "select id from public.search_articles('humanoid actuator', 10)",
  );
  check("search_articles() returns ranked matches", search.rows.length >= 1,
    `${search.rows.length} row(s)`);

  await db.exec("select public.bump_source_stats('test-src', 5, 'ONLINE'::source_status, null)");
  const bumped = await db.query<{ article_count: number; status: string; last_synced: string | null }>(
    "select article_count, status::text, last_synced from public.sources where id = 'test-src'",
  );
  check("bump_source_stats() increments and stamps",
    bumped.rows[0].article_count === 5 && bumped.rows[0].status === "ONLINE" && bumped.rows[0].last_synced !== null,
    `count=${bumped.rows[0].article_count} status=${bumped.rows[0].status}`);

  // --- RLS: private data isolation ----------------------------------------
  console.log("\n--- RLS: PRIVATE DATA ---");
  await db.exec(AS_SERVICE);
  await db.exec(`
    insert into public.saved_articles (user_id, article_id, folder) values ('${userA}', 'art_1', 'ROBOTS');
    insert into public.reading_history (user_id, article_id, category, event) values ('${userA}', 'art_1', 'ROBOTICS', 'read');
    insert into public.projects (user_id, title, summary) values ('${userA}', 'A project', 'summary');
    insert into public.ai_conversations (id, user_id, article_id, title)
      values ('33333333-3333-4333-8333-333333333333', '${userA}', 'art_1', 'thread');
    insert into public.ai_messages (conversation_id, role, content)
      values ('33333333-3333-4333-8333-333333333333', 'user', 'a private question');
    insert into public.user_topic_affinity (user_id, topic, kind, score, weight, interactions)
      values ('${userA}', 'ROBOTICS', 'category', 92, 4.2, 7);
  `);

  // Owner sees their own rows.
  await db.exec(asUser(userA));
  const ownSaved = await db.query("select * from public.saved_articles");
  check("owner reads own saved_articles", (ownSaved.rows as unknown[]).length === 1);
  const ownPrefs = await db.query("select * from public.user_preferences");
  check("owner reads own preferences", (ownPrefs.rows as unknown[]).length === 1);
  const ownMessages = await db.query("select * from public.ai_messages");
  check("owner reads own ai_messages (via conversation)", (ownMessages.rows as unknown[]).length === 1);
  const ownAffinity = await db.query("select * from public.user_topic_affinity");
  check("owner reads own affinity profile", (ownAffinity.rows as unknown[]).length === 1);

  // The corpus stays readable while signed in.
  const ownArticles = await db.query("select * from public.articles");
  check("owner reads shared corpus", (ownArticles.rows as unknown[]).length === 2);

  // Another user sees none of it.
  await db.exec(AS_SERVICE);
  await db.exec(asUser(userB));
  await expectDenied(db, "other user cannot read saved_articles", () =>
    db.query("select * from public.saved_articles"));
  await expectDenied(db, "other user cannot read reading_history", () =>
    db.query("select * from public.reading_history"));
  await expectDenied(db, "other user cannot read projects", () =>
    db.query("select * from public.projects"));
  await expectDenied(db, "other user cannot read ai_conversations", () =>
    db.query("select * from public.ai_conversations"));
  await expectDenied(db, "other user cannot read ai_messages", () =>
    db.query("select * from public.ai_messages"));
  await expectDenied(db, "other user cannot read user_topic_affinity", () =>
    db.query("select * from public.user_topic_affinity"));
  const bPrefs = await db.query<{ user_id: string }>("select user_id from public.user_preferences");
  check("other user sees only their own preferences",
    bPrefs.rows.length === 1 && bPrefs.rows[0].user_id === userB);

  // Writing into someone else's row must be refused by WITH CHECK.
  await expectDenied(
    db,
    "other user cannot insert rows owned by someone else",
    () => db.query(`insert into public.saved_articles (user_id, article_id, folder)
                    values ('${userA}', 'art_2', 'STOLEN')`),
    "error",
  );

  // --- RLS: anonymous ------------------------------------------------------
  console.log("\n--- RLS: ANONYMOUS ---");
  await db.exec(AS_SERVICE);
  await db.exec(AS_ANON);
  const anonArticles = await db.query("select * from public.articles");
  check("anon reads the shared corpus", (anonArticles.rows as unknown[]).length === 2);
  const anonSources = await db.query("select * from public.sources");
  check("anon reads sources", (anonSources.rows as unknown[]).length === 1);
  const anonTopics = await db.query("select * from public.topics");
  check("anon reads topics", (anonTopics.rows as unknown[]).length === 2);
  const anonSignals = await db.query("select * from public.technology_signals");
  check("anon reads technology_signals", (anonSignals.rows as unknown[]).length === 1);
  const anonEvents = await db.query("select * from public.tech_events");
  check("anon reads tech_events", (anonEvents.rows as unknown[]).length === 1);

  await expectDenied(db, "anon cannot read saved_articles", () =>
    db.query("select * from public.saved_articles"));
  await expectDenied(db, "anon cannot read user_preferences", () =>
    db.query("select * from public.user_preferences"));
  await expectDenied(db, "anon cannot read reading_history", () =>
    db.query("select * from public.reading_history"));
  await expectDenied(db, "anon cannot read projects", () =>
    db.query("select * from public.projects"));
  await expectDenied(db, "anon cannot read ai_messages", () =>
    db.query("select * from public.ai_messages"));
  await expectDenied(db, "anon cannot read profiles", () =>
    db.query("select * from public.profiles"));
  await expectDenied(db, "anon cannot read user_topic_affinity", () =>
    db.query("select * from public.user_topic_affinity"));

  await expectDenied(
    db,
    "anon cannot write to the corpus",
    () => db.query(`insert into public.articles (id, title, url, url_hash, source_id, source_name, published_at, category)
                    values ('anon_x', 'x', 'https://x.invalid', 'hash_anon', 'test-src', 'Test Source', now(), 'AI')`),
    "error",
  );
  await expectDenied(
    db,
    "anon cannot write technology_signals",
    () => db.query(`insert into public.technology_signals (topic, count, category) values ('FAKE', 99, 'AI')`),
    "error",
  );

  // --- grants --------------------------------------------------------------
  console.log("\n--- GRANTS ---");
  await db.exec(AS_SERVICE);
  // Checked by OID rather than by formatted name: pg_tables also lists
  // auth.users, and the planner is free to evaluate has_table_privilege()
  // before the schema filter, which would resolve a bogus "public.users".
  const grantGaps = async (role: string) =>
    (
      await db.query<{ relname: string }>(
        `select c.relname
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind = 'r'
            and not has_table_privilege($1, c.oid, 'SELECT')
          order by c.relname`,
        [role],
      )
    ).rows.map((r) => r.relname);

  const authGaps = await grantGaps("authenticated");
  check("schema grants SELECT on every table to authenticated", authGaps.length === 0,
    authGaps.length ? `missing: ${authGaps.join(", ")}` : "");
  const anonGaps = await grantGaps("anon");
  check("schema grants SELECT on every table to anon (RLS then decides)", anonGaps.length === 0,
    anonGaps.length ? `missing: ${anonGaps.join(", ")}` : "");

  // --- referential integrity ----------------------------------------------
  console.log("\n--- REFERENTIAL INTEGRITY ---");
  await db.exec(AS_SERVICE);
  await db.exec("delete from public.tech_events where id = 'evt_1'");
  const orphaned = await db.query<{ event_id: string | null }>(
    "select event_id from public.articles where id = 'art_1'",
  );
  check("deleting an event nulls article.event_id (not cascade-delete)",
    orphaned.rows[0].event_id === null);

  await db.exec("delete from public.sources where id = 'test-src'");
  const afterSourceDelete = await db.query<{ n: number }>(
    "select count(*)::int as n from public.articles",
  );
  check("deleting a source cascades its articles", afterSourceDelete.rows[0].n === 0);
  const savedAfter = await db.query<{ n: number }>(
    "select count(*)::int as n from public.saved_articles",
  );
  check("saved rows cascade with their article", savedAfter.rows[0].n === 0,
    "documented consequence: purging a source drops its saves");

  // Migration 004's whole purpose: reading_history must NOT cascade away, or
  // removing a source would silently erase the personalization signal.
  const historyAfter = await db.query<{ n: number; article_id: string | null; category: string }>(
    "select count(*)::int as n, max(article_id) as article_id, max(category) as category from public.reading_history",
  );
  check("reading_history survives its article being deleted",
    historyAfter.rows[0].n === 1, `${historyAfter.rows[0].n} row(s)`);
  check("the article reference is nulled, not the row",
    historyAfter.rows[0].article_id === null);
  check("the category signal is retained for affinity",
    historyAfter.rows[0].category === "ROBOTICS", historyAfter.rows[0].category);

  // The new interaction types must be accepted by the widened enum.
  const nonArticleEvents = ["topic", "search", "paper"];
  for (const kind of nonArticleEvents) {
    try {
      await db.exec(
        `insert into public.reading_history (user_id, article_id, category, event, subject)
         values ('${userA}', null, 'ROBOTICS', '${kind}', 'probe-${kind}')`,
      );
      check(`reading_history accepts a '${kind}' interaction with no article`, true);
    } catch (err) {
      check(`reading_history accepts a '${kind}' interaction with no article`, false,
        (err as Error).message.slice(0, 90));
    }
  }

  // --- migration 005: declared stance --------------------------------------
  console.log("");
  console.log("--- DECLARED STANCE ---");
  await db.exec(AS_SERVICE);

  const stanceCol = await db.query<{ n: number }>(
    `select count(*)::int as n from information_schema.columns
      where table_schema = 'public' and table_name = 'user_topic_affinity' and column_name = 'stance'`,
  );
  check("user_topic_affinity has a stance column", stanceCol.rows[0].n === 1);

  // The column is constrained, not free text: the ranker branches on these two
  // values, and a typo silently reading as "no stance" is the exact failure
  // mode that looks like the feature simply not working.
  try {
    await db.exec(
      `insert into public.user_topic_affinity (user_id, topic, kind, stance)
       values ('${userA}', 'GARBAGE', 'category', 'sort-of-interested')`,
    );
    check("an unknown stance value is rejected", false, "the insert succeeded");
  } catch (err) {
    check("an unknown stance value is rejected", /check constraint/i.test((err as Error).message));
  }

  for (const value of ["followed", "muted"]) {
    try {
      await db.exec(
        `insert into public.user_topic_affinity (user_id, topic, kind, stance)
         values ('${userA}', 'PROBE_${value}', 'category', '${value}')`,
      );
      check(`'${value}' is accepted`, true);
    } catch (err) {
      check(`'${value}' is accepted`, false, (err as Error).message.slice(0, 90));
    }
  }

  // A stance may exist with no learned score behind it — that is the whole
  // point of following something you have not read yet.
  const declaredOnly = await db.query<{ score: number; stance: string }>(
    `select score, stance from public.user_topic_affinity where topic = 'PROBE_followed'`,
  );
  check("a stance can exist on an unscored topic",
    declaredOnly.rows[0].score === 0 && declaredOnly.rows[0].stance === "followed",
    `score ${declaredOnly.rows[0].score}`);

  // Null stays legal: clearing a declaration must not require deleting the row.
  try {
    await db.exec(
      `update public.user_topic_affinity set stance = null where topic = 'PROBE_muted'`,
    );
    check("a stance can be cleared back to null", true);
  } catch (err) {
    check("a stance can be cleared back to null", false, (err as Error).message.slice(0, 90));
  }

  const stanceIdx = await db.query<{ n: number }>(
    `select count(*)::int as n from pg_indexes
      where schemaname = 'public' and indexname = 'affinity_user_stance_idx'`,
  );
  check("the partial stance index exists", stanceIdx.rows[0].n === 1);

  // RLS covers the new column exactly as it covers the rest of the row.
  await db.exec(asUser(userB));
  await expectDenied(db, "other user cannot read declared stances", () =>
    db.query("select * from public.user_topic_affinity where stance is not null"));
  await db.exec(AS_SERVICE);

  // --- migration 006: technology intelligence ------------------------------
  console.log("");
  console.log("--- TECHNOLOGY INTELLIGENCE ---");

  const signalCols = await db.query<{ n: number }>(
    `select count(*)::int as n from information_schema.columns
      where table_schema = 'public' and table_name = 'technology_signals'
        and column_name in ('window_total', 'prior_window_total')`,
  );
  check("technology_signals carries both window totals", signalCols.rows[0].n === 2);

  const nullableTotals = await db.query<{ n: number }>(
    `select count(*)::int as n from information_schema.columns
      where table_schema = 'public' and table_name = 'technology_signals'
        and column_name in ('window_total', 'prior_window_total')
        and is_nullable = 'YES'`,
  );
  // Nullable on purpose: a snapshot written before this migration has no
  // totals, and that must read as unmeasurable rather than as zero.
  check("the totals are nullable, so an old snapshot reads as unmeasurable",
    nullableTotals.rows[0].n === 2);

  // A fixture with known answers, so the functions are checked against
  // arithmetic rather than against themselves.
  // A dedicated source: the referential-integrity section above deletes the
  // shared fixture source, which cascades its articles away.
  await db.exec(`
    insert into public.sources (id, name, url, rss_url, source_type, category, logo, weight)
    values ('intel-src', 'Intel Fixture', 'https://e.invalid', 'https://e.invalid/feed',
            'RSS', 'ROBOTICS', 'IVF', 0.9);

    insert into public.articles
      (id, title, url, source_id, source_name, published_at, category, tags,
       importance_score, url_hash, source_type)
    values
      ('iv1', 'A', 'https://e.invalid/iv1', 'intel-src', 'S', now() - interval '1 day',
       'ROBOTICS', '{"ALPHA","BETA"}', 90, 'h_iv1', 'RSS'),
      ('iv2', 'B', 'https://e.invalid/iv2', 'intel-src', 'S', now() - interval '1 day',
       'ROBOTICS', '{"ALPHA","BETA"}', 70, 'h_iv2', 'RSS'),
      ('iv3', 'C', 'https://e.invalid/iv3', 'intel-src', 'S', now() - interval '2 days',
       'ROBOTICS', '{"ALPHA"}', 60, 'h_iv3', 'RSS'),
      ('iv4', 'D', 'https://e.invalid/iv4', 'intel-src', 'S', now() - interval '40 days',
       'ROBOTICS', '{"ALPHA"}', 99, 'h_iv4', 'RSS');
    insert into public.article_tags (article_id, tag) values
      ('iv1','ALPHA'), ('iv1','BETA'),
      ('iv2','ALPHA'), ('iv2','BETA'),
      ('iv3','ALPHA'),
      ('iv4','ALPHA');
  `);

  const velocity = await db.query<{
    bucket_start: string; tag: string; mentions: number; bucket_total: number;
  }>("select * from public.topic_velocity(14, 'day', 60) where tag = 'ALPHA' order by bucket_start");
  check("topic_velocity buckets by day", velocity.rows.length === 2,
    `${velocity.rows.length} bucket(s)`);
  check("mentions are counted per bucket",
    Number(velocity.rows[0].mentions) === 1 && Number(velocity.rows[1].mentions) === 2,
    velocity.rows.map((r) => r.mentions).join(", "));
  check("articles outside the period are excluded",
    velocity.rows.reduce((sum, r) => sum + Number(r.mentions), 0) === 3);
  check("bucket_total is the bucket's whole article count, the share denominator",
    velocity.rows.every((r) => Number(r.bucket_total) >= Number(r.mentions)));

  const weekly = await db.query<{ n: number }>(
    "select count(distinct bucket_start)::int as n from public.topic_velocity(14, 'week', 60)",
  );
  check("weekly bucketing collapses the series", weekly.rows[0].n <= 3, `${weekly.rows[0].n} week(s)`);

  const capped = await db.query<{ n: number }>(
    "select count(distinct tag)::int as n from public.topic_velocity(14, 'day', 1)",
  );
  check("p_limit_tags caps the topics returned", capped.rows[0].n === 1);

  const cooc = await db.query<{ tag_a: string; tag_b: string; pair_count: number; sample_article_ids: string[] }>(
    "select * from public.tag_cooccurrence(now() - interval '14 days', 2, 40)",
  );
  const alphaBeta = cooc.rows.find((r) => r.tag_a === "ALPHA" && r.tag_b === "BETA");
  check("tag_cooccurrence finds the shared pair", alphaBeta !== undefined);
  check("the pair count is the number of shared articles",
    Number(alphaBeta?.pair_count) === 2, String(alphaBeta?.pair_count));
  check("pairs are emitted once, in sorted order",
    cooc.rows.every((r) => r.tag_a < r.tag_b));
  check("samples are ranked by importance so the strongest article leads",
    alphaBeta?.sample_article_ids[0] === "iv1", alphaBeta?.sample_article_ids.join(", "));

  const strict = await db.query(
    "select * from public.tag_cooccurrence(now() - interval '14 days', 999, 40)",
  );
  check("an unreachable threshold returns no rows rather than erroring",
    (strict.rows as unknown[]).length === 0);

  const seen = await db.query<{
    tag: string; first_seen_at: string; last_seen_at: string; total_mentions: number;
  }>("select * from public.tag_first_seen() where tag = 'ALPHA'");
  check("tag_first_seen counts every article carrying the tag",
    Number(seen.rows[0].total_mentions) === 4, String(seen.rows[0]?.total_mentions));
  check("first seen reaches outside the velocity window",
    Date.now() - Date.parse(seen.rows[0].first_seen_at) > 30 * 86400_000,
    seen.rows[0]?.first_seen_at);
  check("last seen is more recent than first seen",
    seen.rows[0].last_seen_at > seen.rows[0].first_seen_at);

  // The functions are read-only; anon must be able to call them, because the
  // corpus they read is world-readable and the page renders before sign-in.
  const volatility = await db.query<{ provolatile: string; proname: string }>(
    `select proname, provolatile from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and proname in ('topic_velocity', 'tag_cooccurrence', 'tag_first_seen')`,
  );
  check("all three intelligence functions exist", volatility.rows.length === 3);
  check("they are declared STABLE, so no write can hide in one",
    volatility.rows.every((r) => r.provolatile === "s"),
    volatility.rows.map((r) => `${r.proname}:${r.provolatile}`).join(", "));

  await db.exec(AS_ANON);
  const anonCall = await db.query<{ n: number }>(
    "select count(*)::int as n from public.tag_first_seen()",
  );
  check("an anonymous caller can run the intelligence functions",
    anonCall.rows[0].n > 0, `${anonCall.rows[0].n} tags`);
  await db.exec(AS_SERVICE);

  // --- migration 007: event intelligence -----------------------------------
  console.log("");
  console.log("--- EVENT INTELLIGENCE RPC ---");

  await db.exec(`
    insert into public.tech_events
      (id, title, category, first_seen_at, last_update_at, member_count,
       source_types, verification, importance_score)
    values ('evt_fx', 'Fixture event', 'ROBOTICS', now() - interval '9 hours',
            now() - interval '3 hours', 2, '{"RSS"}', 'CORROBORATED', 60);

    insert into public.articles
      (id, title, url, source_id, source_name, published_at, created_at, category,
       tags, importance_score, url_hash, source_type, event_id)
    values
      ('ei1', 'First report', 'https://e.invalid/ei1', 'intel-src', 'A',
       now() - interval '9 hours', now() - interval '9 hours', 'ROBOTICS',
       '{"ALPHA"}', 70, 'h_ei1', 'RSS', 'evt_fx'),
      ('ei2', 'Second report', 'https://e.invalid/ei2', 'intel-src', 'A',
       now() - interval '3 hours', now() - interval '1 hour', 'ROBOTICS',
       '{"ALPHA"}', 88, 'h_ei2', 'WEBSITE', 'evt_fx');
  `);

  const ei = await db.query<{
    event_id: string; member_count: number; distinct_sources: number;
    distinct_source_types: number; source_types: string[];
    new_members_since: number; ingestion_generations: number;
    top_article_id: string; top_article_score: number;
  }>("select * from public.event_intelligence(now() - interval '2 hours') where event_id = 'evt_fx'");

  check("event_intelligence returns a row per event", ei.rows.length === 1);
  check("members are counted", Number(ei.rows[0].member_count) === 2);
  check("distinct source types are counted",
    Number(ei.rows[0].distinct_source_types) === 2,
    String(ei.rows[0].distinct_source_types));
  check("both source types are listed",
    ei.rows[0].source_types.includes("WEBSITE") && ei.rows[0].source_types.includes("RSS"),
    ei.rows[0].source_types.join(", "));
  check("arrivals after the cutoff are counted",
    Number(ei.rows[0].new_members_since) === 1, String(ei.rows[0].new_members_since));
  check("distinct ingestion generations are counted",
    Number(ei.rows[0].ingestion_generations) === 2,
    String(ei.rows[0].ingestion_generations));
  check("the strongest member is identified",
    ei.rows[0].top_article_id === "ei2" && Number(ei.rows[0].top_article_score) === 88);

  const eiNull = await db.query<{ new_members_since: number }>(
    "select * from public.event_intelligence(null) where event_id = 'evt_fx'",
  );
  check("a null cutoff claims no new members",
    Number(eiNull.rows[0].new_members_since) === 0);

  const eiVolatile = await db.query<{ provolatile: string }>(
    `select provolatile from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and proname = 'event_intelligence'`,
  );
  check("event_intelligence is STABLE, so no write can hide in it",
    eiVolatile.rows[0]?.provolatile === "s", eiVolatile.rows[0]?.provolatile);

  await db.exec(AS_ANON);
  const eiAnon = await db.query<{ n: number }>(
    "select count(*)::int as n from public.event_intelligence(null)",
  );
  check("an anonymous caller can run it", eiAnon.rows[0].n >= 1, `${eiAnon.rows[0].n} event(s)`);
  await db.exec(AS_SERVICE);

  await db.close();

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
