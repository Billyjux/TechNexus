/**
 * Supabase connection check.
 *
 *   npm run check:supabase
 *
 * Reads .env.local and reports, step by step, how far the setup has got:
 * variables present, project reachable, schema applied, RLS actually denying
 * anonymous reads, service role able to write, users created. Prints the next
 * action for whatever is incomplete.
 *
 * Key values are never printed — only whether they are set, their length and a
 * masked prefix, which is enough to catch a truncated paste without exposing
 * the credential.
 */
import { createClient } from "@supabase/supabase-js";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Absent file is fine; the checks below report what is missing.
  }
}

const ok = (s: string) => `OK   ${s}`;
const bad = (s: string) => `FAIL ${s}`;
const warn = (s: string) => `WARN ${s}`;

const nextSteps: string[] = [];

function mask(value: string): string {
  if (!value) return "(empty)";
  if (value.length < 12) return `(${value.length} chars — looks truncated)`;
  return `${value.slice(0, 6)}...${value.slice(-4)} (${value.length} chars)`;
}

/** PostgREST reports a missing table as PGRST205; Postgres as 42P01. */
function isMissingTable(error: { message?: string; code?: string }): boolean {
  const message = error.message ?? "";
  return (
    /does not exist|schema cache|PGRST205|42P01/i.test(message) ||
    error.code === "42P01" ||
    error.code === "PGRST205"
  );
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  console.log("--- ENVIRONMENT ---");
  if (!url) {
    console.log(bad("NEXT_PUBLIC_SUPABASE_URL is not set"));
    nextSteps.push("Set NEXT_PUBLIC_SUPABASE_URL (Project Settings > API > Project URL)");
  } else if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url.replace(/\/$/, ""))) {
    console.log(warn(`NEXT_PUBLIC_SUPABASE_URL looks unusual: ${url}`));
    console.log("     expected the form https://<project-ref>.supabase.co");
  } else {
    console.log(ok(`NEXT_PUBLIC_SUPABASE_URL — ${url}`));
  }

  console.log(
    anon
      ? ok(`NEXT_PUBLIC_SUPABASE_ANON_KEY — ${mask(anon)}`)
      : bad("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set"),
  );
  if (!anon) {
    nextSteps.push("Set NEXT_PUBLIC_SUPABASE_ANON_KEY (Project Settings > API > anon / public)");
  }

  console.log(
    service
      ? ok(`SUPABASE_SERVICE_ROLE_KEY — ${mask(service)}`)
      : warn("SUPABASE_SERVICE_ROLE_KEY is not set — ingestion would be read-only"),
  );
  if (!service) {
    nextSteps.push(
      "Set SUPABASE_SERVICE_ROLE_KEY (Project Settings > API > service_role) to enable ingestion",
    );
  }

  if (!url || !anon) {
    console.log("\nCannot continue without a project URL and an anon key.");
    return report();
  }

  // --- reachability --------------------------------------------------------
  console.log("\n--- PROJECT REACHABLE ---");
  const client = createClient(url, anon, { auth: { persistSession: false } });
  const { error: reachErr } = await client.from("sources").select("id").limit(1);

  if (reachErr) {
    if (isMissingTable(reachErr)) {
      console.log(ok("project reachable — credentials accepted"));
      console.log(bad("schema not applied — table `sources` was not found"));
      nextSteps.push(
        "Apply the schema: Supabase dashboard > SQL Editor > New query > paste supabase/schema.sql > Run",
      );
    } else if (/Invalid API key|JWT|apikey/i.test(reachErr.message)) {
      console.log(bad(`credentials rejected — ${reachErr.message}`));
      nextSteps.push("Re-copy the anon key; it may have been truncated on paste");
    } else {
      console.log(bad(`could not reach the project — ${reachErr.message}`));
      nextSteps.push("Check the project URL, and that the project is not paused");
    }
    return report();
  }
  console.log(ok("project reachable and schema applied"));

  // --- schema completeness -------------------------------------------------
  console.log("\n--- SCHEMA ---");
  const expected = [
    "sources", "articles", "tech_events", "topics", "technology_signals",
    "research_papers", "saved_articles", "reading_history", "projects",
    "ai_conversations", "ai_messages", "ai_cache", "user_preferences",
    "profiles", "article_tags",
  ];
  const missing: string[] = [];
  for (const table of expected) {
    const { error } = await client.from(table).select("*", { head: true, count: "exact" });
    // An RLS denial still proves the table exists; only absence counts as missing.
    if (error && isMissingTable(error)) missing.push(table);
  }
  if (missing.length) {
    console.log(bad(`missing tables: ${missing.join(", ")}`));
    nextSteps.push("Re-run supabase/schema.sql — some tables were not created");
  } else {
    console.log(ok(`all ${expected.length} tables present`));
  }

  // Columns added by later migrations. Their absence means a migration is due.
  const { error: priorErr } = await client.from("technology_signals").select("prior_count").limit(1);
  if (priorErr && /column|prior_count/i.test(priorErr.message)) {
    console.log(bad("technology_signals.prior_count missing — migration 002 not applied"));
    nextSteps.push("Apply supabase/migrations/002_signals_topics.sql");
  } else {
    console.log(ok("migration-added columns present"));
  }

  const { count: sourceCount } = await client
    .from("sources")
    .select("id", { head: true, count: "exact" });
  const { count: articleCount } = await client
    .from("articles")
    .select("id", { head: true, count: "exact" });
  console.log(ok(`corpus: ${sourceCount ?? 0} sources, ${articleCount ?? 0} articles`));

  // --- RLS spot check ------------------------------------------------------
  console.log("\n--- RLS (as an anonymous caller) ---");
  let rlsHole = false;
  for (const table of ["saved_articles", "user_preferences", "reading_history", "projects", "ai_messages"]) {
    const { data, error } = await client.from(table).select("*").limit(1);
    if (error) {
      console.log(ok(`${table} — denied (${error.code ?? "error"})`));
    } else if ((data ?? []).length === 0) {
      console.log(ok(`${table} — 0 rows visible`));
    } else {
      rlsHole = true;
      console.log(bad(`${table} — anon read ${data!.length} row(s); RLS is NOT protecting this`));
    }
  }
  if (rlsHole) {
    nextSteps.unshift("URGENT: private tables are readable anonymously — re-run supabase/schema.sql");
  }

  // --- service role --------------------------------------------------------
  if (service) {
    console.log("\n--- SERVICE ROLE ---");
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const PROBE = "__technexus_connectivity_probe";
    const { error: writeErr } = await admin.from("sources").upsert(
      {
        id: PROBE,
        name: "connectivity probe",
        url: "https://example.invalid",
        rss_url: null,
        source_type: "RSS",
        category: "ENGINEERING",
        logo: "PRB",
        enabled: false,
        weight: 0.1,
      },
      { onConflict: "id" },
    );

    if (writeErr) {
      console.log(bad(`service role cannot write — ${writeErr.message}`));
      nextSteps.push("Re-copy the service_role key; corpus writes are being rejected");
    } else {
      console.log(ok("service role can write the shared corpus"));
      const { error: cleanErr } = await admin.from("sources").delete().eq("id", PROBE);
      console.log(cleanErr ? warn(`probe row left behind: ${cleanErr.message}`) : ok("probe row removed"));
    }

    const { count: userCount, error: profileErr } = await admin
      .from("profiles")
      .select("id", { head: true, count: "exact" });
    if (!profileErr) {
      console.log(ok(`registered users: ${userCount ?? 0}`));
      if ((userCount ?? 0) === 0) {
        nextSteps.push("Create your first user: npm run dev, open /login, choose REGISTER");
      }
    }
  }

  if ((articleCount ?? 0) === 0) {
    nextSteps.push("Populate the corpus: npm run dev, then press SYNC in the top bar");
  }

  report();
}

function report() {
  console.log("\n" + "=".repeat(72));
  if (nextSteps.length === 0) {
    console.log("SETUP COMPLETE.");
    console.log("Run `npm run dev` — Settings > SYSTEM CONFIGURATION should read");
    console.log("DATA STORE: SUPABASE POSTGRES.");
  } else {
    console.log("NEXT STEPS");
    nextSteps.forEach((step, i) => console.log(`  ${i + 1}. ${step}`));
  }
  console.log("=".repeat(72));
}

main().catch((err) => {
  console.error("\nUnexpected error:", (err as Error).message);
  process.exit(1);
});
