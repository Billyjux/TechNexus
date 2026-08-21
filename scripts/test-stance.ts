/**
 * Declared-stance tests — run against the REAL hosted Supabase project.
 *
 *   npm run test:stance
 *
 * test:schema proves migration 005 against a local Postgres, and test:store
 * proves the DataStore contract against the in-process implementation. Neither
 * can prove the part that actually ships: SupabaseStore talks to PostgREST, and
 * three of its stance behaviours are PostgREST semantics rather than SQL —
 *
 *   - `.is("stance", null)` narrowing the affinity prune,
 *   - `.not("stance", "is", null)` selecting the declared set,
 *   - an upsert that must set `stance` without resetting the learned columns.
 *
 * Those have no local equivalent, and the cost of getting them wrong is a
 * user's follows disappearing on their next click — silently, because the
 * affinity refresh swallows its own errors. So this asserts against real rows
 * read back from the real database, not against status codes.
 *
 * Creates one throwaway user and deletes it again; cleanup runs even on
 * failure. Nothing pre-existing in the project is touched.
 *
 * Requires SUPABASE_SERVICE_ROLE_KEY (to create and delete the test user).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { CATEGORY_IDS } from "../src/lib/categories";
import { SupabaseStore } from "../src/lib/db/supabase-store";
import type { TopicAffinity } from "../src/lib/types";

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

/** A client that makes requests as a specific signed-in user, via their JWT. */
function asUser(accessToken: string): SupabaseClient {
  return createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

const stamp = Date.now();
const EMAIL = `technexus-stancetest-${stamp}@example.com`;
const PASSWORD = `Ss1!${stamp}ssss`;

const createdUserIds: string[] = [];

function row(topic: string, kind: "category" | "tag", score: number): TopicAffinity {
  return {
    topic,
    kind,
    score,
    weight: score / 20,
    interactions: 3,
    last_interaction_at: new Date().toISOString(),
  };
}

async function main() {
  if (!URL_ || !ANON) {
    console.error("Missing Supabase URL or anon key in .env.local");
    process.exit(1);
  }
  if (!SERVICE) {
    console.error("SUPABASE_SERVICE_ROLE_KEY is required to create and delete the test user.");
    process.exit(1);
  }

  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  console.log("--- SETUP ---");
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
  });
  check("throwaway user created", !createErr && Boolean(created.user), createErr?.message ?? EMAIL);
  if (!created?.user) {
    console.log("\nAborting: could not create the test user.");
    return;
  }
  createdUserIds.push(created.user.id);
  const userId = created.user.id;

  const auth = createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: session, error: signInErr } = await auth.auth.signInWithPassword({
    email: EMAIL,
    password: PASSWORD,
  });
  check("signed in with a real JWT", !signInErr && Boolean(session.session), signInErr?.message);
  if (!session.session) {
    console.log("\nAborting: no session.");
    return;
  }

  // The store under test, wired exactly as the app wires it: RLS client for
  // user rows, service-role client for the shared corpus.
  const store = new SupabaseStore(asUser(session.session.access_token), admin);

  // A never-authenticated client, for the isolation assertion. Reusing the
  // client that called signInWithPassword would silently test the signed-in
  // user and look exactly like an RLS hole (see gotcha 4).
  const stranger = createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // -------------------------------------------------------------------------
  console.log("\n--- DECLARING A STANCE ---");
  // -------------------------------------------------------------------------
  await store.setStance(userId, "category", "SENSORS", "followed");

  const declared = await store.listStances(userId);
  check("listStances returns the declaration",
    declared.length === 1 && declared[0].topic === "SENSORS" && declared[0].stance === "followed",
    JSON.stringify(declared));

  // Read the row directly, not through the method that wrote it. A green write
  // and a green read of the same code path can still agree on nothing.
  const { data: raw } = await admin
    .from("user_topic_affinity")
    .select("topic, kind, score, interactions, stance")
    .eq("user_id", userId);
  check("the row actually exists in the table", (raw ?? []).length === 1, `${(raw ?? []).length} row(s)`);
  check("a declaration is stored unscored",
    raw?.[0]?.score === 0 && raw?.[0]?.interactions === 0,
    `score ${raw?.[0]?.score}, interactions ${raw?.[0]?.interactions}`);

  // -------------------------------------------------------------------------
  console.log("\n--- THE UPSERT MUST NOT RESET THE LEARNED COLUMNS ---");
  // -------------------------------------------------------------------------
  await store.replaceAffinity(userId, [row("ROBOTICS", "category", 100)]);
  await store.setStance(userId, "category", "ROBOTICS", "muted");

  const { data: afterStance } = await admin
    .from("user_topic_affinity")
    .select("topic, score, interactions, stance")
    .eq("user_id", userId)
    .eq("topic", "ROBOTICS")
    .single();
  check("declaring a stance leaves the learned score intact",
    afterStance?.score === 100 && afterStance?.interactions === 3,
    `score ${afterStance?.score}, interactions ${afterStance?.interactions}`);
  check("and the stance is recorded", afterStance?.stance === "muted", String(afterStance?.stance));

  // -------------------------------------------------------------------------
  console.log("\n--- THE PRUNE MUST NOT EAT DECLARATIONS ---");
  // -------------------------------------------------------------------------
  // The regression this whole design turns on. SENSORS is followed but has no
  // learned activity, so it is absent from the incoming profile — exactly the
  // row the prune would remove if it were not stance-aware.
  await store.replaceAffinity(userId, [row("ROBOTICS", "category", 100)]);

  const survived = await store.listStances(userId);
  check("a followed-but-unread topic survives an affinity refresh",
    survived.some((s) => s.topic === "SENSORS" && s.stance === "followed"),
    survived.map((s) => `${s.topic}:${s.stance}`).join(", ") || "none");
  check("the stance on a scored topic survives it too",
    survived.some((s) => s.topic === "ROBOTICS" && s.stance === "muted"));

  // An undeclared topic must still be pruned, or the profile would only ever grow.
  await store.replaceAffinity(userId, [row("ROBOTICS", "category", 100), row("FPGA", "category", 40)]);
  await store.replaceAffinity(userId, [row("ROBOTICS", "category", 100)]);
  const remaining = await store.listAffinity(userId, 50);
  check("an undeclared topic is still pruned when it decays out",
    !remaining.some((a) => a.topic === "FPGA"),
    remaining.map((a) => a.topic).join(", "));

  check("listAffinity surfaces the stance alongside the score",
    remaining.find((a) => a.topic === "ROBOTICS")?.stance === "muted");

  // -------------------------------------------------------------------------
  console.log("\n--- A REALISTIC PROFILE, WITH STANCES IN THE PAYLOAD ---");
  // -------------------------------------------------------------------------
  // replaceAffinity now writes a `stance` column on every row it upserts, so
  // the batch this feature ships is not the batch that was tested before it.
  // A full-sized profile containing a topic under BOTH kinds is the shape that
  // produced "ON CONFLICT DO UPDATE command cannot affect row a second time"
  // when the key was wrong — the exact failure the affinity refresh swallows.
  const bulk: TopicAffinity[] = [
    ...CATEGORY_IDS.map((id, i) => row(id, "category", 100 - i * 3)),
    // "AI" and "RESEARCH" are legitimately both a category and a tag.
    ...["AI", "RESEARCH", "STM32", "ROS 2", "FPGA", "LIDAR"].map((t, i) =>
      row(t, "tag", 100 - i * 5),
    ),
  ];
  await store.setStance(userId, "tag", "STM32", "followed");

  let bulkError: string | null = null;
  try {
    await store.replaceAffinity(userId, bulk);
  } catch (err) {
    bulkError = (err as Error).message;
  }
  check("a full profile with both kinds upserts without a conflict",
    bulkError === null, bulkError ?? `${bulk.length} rows`);

  const { count: storedCount } = await admin
    .from("user_topic_affinity")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);
  check("every row actually landed — not just a 2xx response",
    storedCount === bulk.length, `${storedCount} of ${bulk.length} rows`);

  const { data: bothKinds } = await admin
    .from("user_topic_affinity")
    .select("kind, stance")
    .eq("user_id", userId)
    .eq("topic", "AI");
  check("a topic stored under both kinds keeps two distinct rows",
    (bothKinds ?? []).length === 2,
    (bothKinds ?? []).map((r) => r.kind).join(", "));

  const bulkStances = await store.listStances(userId);
  check("a tag stance survives a full-profile refresh",
    bulkStances.some((s) => s.kind === "tag" && s.topic === "STM32" && s.stance === "followed"),
    bulkStances.map((s) => `${s.kind}/${s.topic}`).join(", "));

  // -------------------------------------------------------------------------
  console.log("\n--- CLEARING ---");
  // -------------------------------------------------------------------------
  await store.setStance(userId, "category", "SENSORS", null);
  check("clearing removes it from the declared set",
    !(await store.listStances(userId)).some((s) => s.topic === "SENSORS"));

  // Once cleared, the row is ordinary again and the next refresh may reclaim it.
  await store.replaceAffinity(userId, [row("ROBOTICS", "category", 100)]);
  const afterClear = await store.listAffinity(userId, 50);
  check("a cleared topic is pruned like any other unscored row",
    !afterClear.some((a) => a.topic === "SENSORS"),
    afterClear.map((a) => a.topic).join(", "));

  // -------------------------------------------------------------------------
  console.log("\n--- RLS ---");
  // -------------------------------------------------------------------------
  const { data: strangerRows } = await stranger
    .from("user_topic_affinity")
    .select("topic, stance")
    .eq("user_id", userId);
  check("an anonymous caller reads no declarations",
    (strangerRows ?? []).length === 0, `${(strangerRows ?? []).length} row(s) visible`);

  console.log(`\n${passed}/${passed + failed} checks passed.`);
  if (failed) console.log(`Failed: ${failures.join(" | ")}`);
}

async function cleanup() {
  if (!SERVICE || createdUserIds.length === 0) return;
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  for (const id of createdUserIds) {
    // Deleting the auth user cascades every row it owns.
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
