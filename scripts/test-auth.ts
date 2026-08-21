/**
 * Authentication test suite — runs against the REAL hosted Supabase project.
 *
 *   npm run test:auth
 *
 * Unlike test:schema (which proves the policies against a local Postgres with a
 * shimmed auth schema), this exercises the genuine article: GoTrue issuing real
 * JWTs, PostgREST enforcing RLS against those JWTs, and the real signup trigger.
 *
 * It creates two throwaway users, asserts what they can and cannot do to each
 * other's rows, and deletes them again. Cleanup runs even on failure. Nothing
 * pre-existing in the project is modified — the only writes are rows owned by
 * the throwaway users, which cascade away with them.
 *
 * Requires SUPABASE_SERVICE_ROLE_KEY (to create and delete the test users).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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
const USER_A = `technexus-authtest-a-${stamp}@example.com`;
const USER_B = `technexus-authtest-b-${stamp}@example.com`;
const PASSWORD_A = `Aa1!${stamp}aaaa`;
const PASSWORD_B = `Bb2!${stamp}bbbb`;

const createdUserIds: string[] = [];

async function main() {
  if (!URL_ || !ANON) {
    console.error("Missing Supabase URL or anon key in .env.local");
    process.exit(1);
  }
  if (!SERVICE) {
    console.error("SUPABASE_SERVICE_ROLE_KEY is required to create and delete test users.");
    process.exit(1);
  }

  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  // Used for auth calls (signUp / signInWithPassword). Those set a session on
  // the client instance, so it is NOT anonymous afterwards.
  const anon = createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // A separate client that never performs an auth call, so it genuinely speaks
  // for an unauthenticated visitor. Reusing `anon` here silently tested the
  // last-signed-in user instead, which looked like an RLS hole when it was not.
  const anonClean = () =>
    createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });

  // =========================================================================
  console.log("--- A. SIGN-UP ---");
  // =========================================================================
  // Created through the Admin API with email_confirm so the run does not depend
  // on the project's confirmation setting or on mail delivery.
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: USER_A,
    password: PASSWORD_A,
    email_confirm: true,
  });
  check("user A created", !createErr && Boolean(created.user), createErr?.message ?? USER_A);
  if (created.user) createdUserIds.push(created.user.id);

  const { data: createdB, error: createErrB } = await admin.auth.admin.createUser({
    email: USER_B,
    password: PASSWORD_B,
    email_confirm: true,
  });
  check("user B created", !createErrB && Boolean(createdB.user), createErrB?.message ?? USER_B);
  if (createdB.user) createdUserIds.push(createdB.user.id);

  const idA = created.user!.id;
  const idB = createdB.user!.id;

  // The on_auth_user_created trigger must have provisioned both side tables.
  const { data: profileA } = await admin
    .from("profiles")
    .select("id, email, display_name")
    .eq("id", idA)
    .maybeSingle();
  check("signup trigger created a profile", Boolean(profileA),
    profileA ? `display_name=${(profileA as { display_name: string }).display_name}` : "no row");

  const { data: prefsA } = await admin
    .from("user_preferences")
    .select("user_id, interests, daily_brief_enabled")
    .eq("user_id", idA)
    .maybeSingle();
  check("signup trigger created default preferences", Boolean(prefsA));
  const interestCount = Object.keys(
    (prefsA as { interests?: Record<string, number> } | null)?.interests ?? {},
  ).length;
  check("default interest profile has all 17 categories", interestCount === 17,
    `${interestCount} categories`);

  // Registering an address that already exists must not silently succeed as new.
  const { data: dupe, error: dupeErr } = await anon.auth.signUp({
    email: USER_A,
    password: PASSWORD_A,
  });
  const obfuscated = !dupeErr && dupe.user !== null && (dupe.user.identities?.length ?? 0) === 0;
  const explicitError = Boolean(dupeErr);
  check(
    "duplicate signup is detectable (error, or empty identities)",
    obfuscated || explicitError,
    explicitError ? `error: ${dupeErr!.message}` : "obfuscated: identities=[]",
  );

  // =========================================================================
  console.log("\n--- B. SIGN-IN ---");
  // =========================================================================
  const { data: signIn, error: signInErr } = await anon.auth.signInWithPassword({
    email: USER_A,
    password: PASSWORD_A,
  });
  check("valid credentials create a session", !signInErr && Boolean(signIn.session),
    signInErr?.message ?? "");
  const sessionA = signIn.session!;
  check("session carries an access token", Boolean(sessionA.access_token));
  check("session carries a refresh token", Boolean(sessionA.refresh_token));
  check("access token is a JWT", sessionA.access_token.split(".").length === 3);

  const { data: badPass, error: badPassErr } = await anon.auth.signInWithPassword({
    email: USER_A,
    password: "wrong-password-entirely",
  });
  check("wrong password is rejected", Boolean(badPassErr) && !badPass.session,
    badPassErr?.message ?? "");
  check("wrong-password error does not leak whether the account exists",
    /invalid login credentials/i.test(badPassErr?.message ?? ""),
    badPassErr?.message ?? "");

  const { error: unknownErr } = await anon.auth.signInWithPassword({
    email: `technexus-nobody-${stamp}@example.com`,
    password: "whatever-password",
  });
  check("unknown email is rejected", Boolean(unknownErr), unknownErr?.message ?? "");
  check("unknown-email error is indistinguishable from wrong-password",
    unknownErr?.message === badPassErr?.message,
    `"${unknownErr?.message}" vs "${badPassErr?.message}"`);

  const { data: signInB } = await anon.auth.signInWithPassword({
    email: USER_B,
    password: PASSWORD_B,
  });
  const sessionB = signInB.session!;
  check("user B can sign in", Boolean(sessionB));

  // =========================================================================
  console.log("\n--- G. USER ISOLATION (real JWTs, real RLS) ---");
  // =========================================================================
  const clientA = asUser(sessionA.access_token);
  const clientB = asUser(sessionB.access_token);

  // Need a real article to reference.
  const { data: articleRow } = await admin.from("articles").select("id, category").limit(1).single();
  const articleId = (articleRow as { id: string }).id;
  const articleCategory = (articleRow as { category: string }).category;

  // --- A writes its own private rows ---------------------------------------
  const { error: saveErr } = await clientA
    .from("saved_articles")
    .insert({ user_id: idA, article_id: articleId, folder: "AUTHTEST" });
  check("A can save an article", !saveErr, saveErr?.message ?? "");

  const { error: histErr } = await clientA
    .from("reading_history")
    .insert({ user_id: idA, article_id: articleId, category: articleCategory, event: "read" });
  check("A can record reading history", !histErr, histErr?.message ?? "");

  const { error: projErr } = await clientA
    .from("projects")
    .insert({ user_id: idA, title: "AUTHTEST project", summary: "isolation probe" })
    .select("id")
    .single();
  check("A can create a project", !projErr, projErr?.message ?? "");

  const { data: convRow, error: convErr } = await clientA
    .from("ai_conversations")
    .insert({ user_id: idA, article_id: articleId, title: "AUTHTEST thread" })
    .select("id")
    .single();
  check("A can open a conversation", !convErr, convErr?.message ?? "");

  const conversationId = (convRow as { id: string } | null)?.id;
  const { error: msgErr } = await clientA
    .from("ai_messages")
    .insert({ conversation_id: conversationId, role: "user", content: "AUTHTEST private message" });
  check("A can post a message in its own conversation", !msgErr, msgErr?.message ?? "");

  const { error: prefErr } = await clientA
    .from("user_preferences")
    .update({ display_name: "AUTHTEST-A" })
    .eq("user_id", idA);
  check("A can update its own preferences", !prefErr, prefErr?.message ?? "");

  // Migration 004 shapes, exercised through real RLS rather than the fixture.
  const { error: topicErr } = await clientA.from("reading_history").insert({
    user_id: idA,
    article_id: null,
    category: "FPGA",
    event: "topic",
    subject: "fpga",
  });
  check("A can record an interaction with no article", !topicErr, topicErr?.message ?? "");

  const { error: affErr } = await clientA.from("user_topic_affinity").insert({
    user_id: idA,
    topic: "ROBOTICS",
    kind: "category",
    score: 92,
    weight: 4.2,
    interactions: 7,
  });
  check("A can write its own affinity profile", !affErr, affErr?.message ?? "");

  // --- A reads its own ------------------------------------------------------
  const ownSaved = await clientA.from("saved_articles").select("*");
  check("A reads its own saved_articles", (ownSaved.data ?? []).length === 1,
    `${(ownSaved.data ?? []).length} row(s)`);

  // --- B must see none of it -----------------------------------------------
  for (const table of [
    "saved_articles",
    "reading_history",
    "projects",
    "ai_conversations",
    "ai_messages",
    "user_topic_affinity",
  ]) {
    const { data, error } = await clientB.from(table).select("*");
    const visible = (data ?? []).length;
    check(`B cannot read A's ${table}`, !error && visible === 0,
      error ? `error: ${error.message}` : `${visible} row(s) visible`);
  }

  const bPrefs = await clientB.from("user_preferences").select("user_id");
  const bPrefRows = (bPrefs.data ?? []) as Array<{ user_id: string }>;
  check("B sees only its own preferences row",
    bPrefRows.length === 1 && bPrefRows[0].user_id === idB,
    `${bPrefRows.length} row(s)`);

  // --- B must not be able to write as A ------------------------------------
  const { error: forgeErr } = await clientB
    .from("saved_articles")
    .insert({ user_id: idA, article_id: articleId, folder: "FORGED" });
  check("B cannot insert a row owned by A", Boolean(forgeErr), forgeErr?.message ?? "no error!");

  const { data: hijack } = await clientB
    .from("projects")
    .update({ title: "HIJACKED" })
    .eq("user_id", idA)
    .select("id");
  check("B cannot update A's projects", (hijack ?? []).length === 0,
    `${(hijack ?? []).length} row(s) affected`);

  const { data: wiped } = await clientB
    .from("saved_articles")
    .delete()
    .eq("user_id", idA)
    .select("id");
  check("B cannot delete A's saved_articles", (wiped ?? []).length === 0,
    `${(wiped ?? []).length} row(s) affected`);

  // Reverse direction, to be sure the isolation is not one-way.
  const { error: forgeErrA } = await clientA
    .from("saved_articles")
    .insert({ user_id: idB, article_id: articleId, folder: "FORGED" });
  check("A cannot insert a row owned by B", Boolean(forgeErrA), forgeErrA?.message ?? "no error!");

  // The affinity profile is the most personal table in the schema.
  const { error: forgeAff } = await clientB.from("user_topic_affinity").insert({
    user_id: idA,
    topic: "FORGED",
    kind: "category",
    score: 100,
  });
  check("B cannot write into A's affinity profile", Boolean(forgeAff),
    forgeAff?.message ?? "no error!");

  // A's rows survived every attempt above.
  const stillThere = await clientA.from("saved_articles").select("*");
  check("A's data survived B's attempts", (stillThere.data ?? []).length === 1);

  // =========================================================================
  console.log("\n--- H. ANONYMOUS ACCESS ---");
  // =========================================================================
  const visitor = anonClean();
  check("the anonymous client carries no session",
    (await visitor.auth.getSession()).data.session === null);

  for (const table of ["articles", "sources", "research_papers", "topics", "technology_signals", "tech_events"]) {
    const { error, count } = await visitor
      .from(table)
      .select("*", { head: true, count: "exact" });
    check(`anon can read public ${table}`, !error, error?.message ?? `${count ?? 0} rows`);
  }
  for (const table of ["saved_articles", "user_preferences", "reading_history", "projects", "ai_messages", "profiles", "ai_conversations", "user_topic_affinity"]) {
    const { data, error } = await visitor.from(table).select("*").limit(5);
    check(`anon cannot read private ${table}`, !error && (data ?? []).length === 0,
      error ? `denied (${error.code})` : `${(data ?? []).length} row(s)`);
  }
  const { error: anonWriteErr } = await visitor
    .from("articles")
    .insert({
      id: `authtest_${stamp}`,
      title: "should never persist",
      url: `https://example.invalid/${stamp}`,
      url_hash: `authtest_${stamp}`,
      source_id: "hackaday",
      source_name: "x",
      published_at: new Date().toISOString(),
      category: "AI",
    });
  check("anon cannot write to the corpus", Boolean(anonWriteErr), anonWriteErr?.message ?? "no error!");

  // =========================================================================
  console.log("\n--- F. TOKEN / SESSION REFRESH ---");
  // =========================================================================
  const refreshClient = createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: refreshed, error: refreshErr } = await refreshClient.auth.refreshSession({
    refresh_token: sessionA.refresh_token,
  });
  check("a valid refresh token yields a new session", !refreshErr && Boolean(refreshed.session),
    refreshErr?.message ?? "");

  const newAccess = refreshed.session?.access_token ?? "";
  check("refresh issues a different access token", Boolean(newAccess) && newAccess !== sessionA.access_token);

  // The refreshed token must actually work against RLS.
  const refreshedClient = asUser(newAccess);
  const afterRefresh = await refreshedClient.from("saved_articles").select("*");
  check("refreshed token still reads A's own data", (afterRefresh.data ?? []).length === 1,
    `${(afterRefresh.data ?? []).length} row(s)`);

  const { error: garbageErr } = await refreshClient.auth.refreshSession({
    refresh_token: "definitely-not-a-real-refresh-token",
  });
  check("an invalid refresh token is rejected", Boolean(garbageErr), garbageErr?.message ?? "no error!");

  const forgedClient = asUser("not.a.jwt");
  const { error: forgedJwtErr } = await forgedClient.from("saved_articles").select("*");
  check("a forged JWT is rejected by PostgREST", Boolean(forgedJwtErr),
    forgedJwtErr?.message ?? "no error!");

  // =========================================================================
  console.log("\n--- E. SIGN-OUT ---");
  // =========================================================================
  // Sign out globally, which is what revokes the refresh token server-side.
  const signOutClient = createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${newAccess}` } },
  });
  const { error: signOutErr } = await signOutClient.auth.admin.signOut(newAccess, "global");
  check("sign-out call succeeds", !signOutErr, signOutErr?.message ?? "");

  const { error: afterSignOutErr } = await refreshClient.auth.refreshSession({
    refresh_token: refreshed.session!.refresh_token,
  });
  check("refresh token is invalid after sign-out", Boolean(afterSignOutErr),
    afterSignOutErr?.message ?? "STILL VALID — session was not revoked");

  // =========================================================================
  console.log("");
  console.log("--- D. PROTECTED ROUTES (HTTP, unauthenticated) ---");
  // =========================================================================
  // Skipped rather than failed when nothing is serving: this suite must stay
  // runnable without a dev server.
  const base = process.env.TEST_BASE_URL || "http://localhost:3000";
  let serverUp = false;
  try {
    const probe = await fetch(base + "/login", { signal: AbortSignal.timeout(4000) });
    serverUp = probe.ok;
  } catch {
    serverUp = false;
  }

  if (!serverUp) {
    console.log("     SKIPPED - nothing serving at " + base + ".");
    console.log("     Start the app and re-run to cover these.");
  } else {
    for (const path of ["/", "/feed", "/saved", "/settings", "/projects", "/sources"]) {
      const res = await fetch(base + path, {
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
      const location = res.headers.get("location") ?? "";
      check(
        path + " redirects an unauthenticated visitor to /login",
        res.status >= 300 && res.status < 400 && location.includes("/login"),
        res.status + " -> " + (location || "(no location)"),
      );
    }

    const loginRes = await fetch(base + "/login", { redirect: "manual" });
    check("/login is reachable while signed out", loginRes.status === 200, String(loginRes.status));

    // API routes are not covered by the layout guard, so each must refuse on
    // its own. A 200 here would mean private data served to an anonymous caller.
    const jsonPost: RequestInit = {
      method: "POST",
      body: "{}",
      headers: { "content-type": "application/json" },
    };
    const endpoints: Array<[string, RequestInit]> = [
      ["/api/search?q=robot", { method: "GET" }],
      ["/api/saved", jsonPost],
      ["/api/preferences", jsonPost],
      ["/api/events", jsonPost],
      ["/api/ai/chat", jsonPost],
      ["/api/x/accounts", { method: "GET" }],
    ];
    for (const [path, init] of endpoints) {
      const res = await fetch(base + path, { ...init, signal: AbortSignal.timeout(8000) });
      const body = await res.text();
      check(path + " refuses an unauthenticated caller", res.status === 401,
        res.status + " " + body.slice(0, 60));
      check(path + " response leaks no credential",
        !/eyJ[A-Za-z0-9_-]{20,}/.test(body) && !/service_role/i.test(body), "");
    }
  }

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
