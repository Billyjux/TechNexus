/**
 * Repairs `source_type` on sources and articles.
 *
 *   npm run reconcile:source-types
 *
 * Why this exists: `ensureSeedSources` used to omit `source_type` from its
 * write, so every seeded source took the column default of 'RSS' — arXiv feeds
 * and first-party blogs included. `articles.source_type` denormalizes the
 * source's type at ingest, so the mislabelling propagated to the whole corpus.
 *
 * The visible consequence was that event verification could only ever report
 * CORROBORATED: `verificationFor()` upgrades a story to CONFIRMED when a
 * WEBSITE or ARXIV source is present, and no source claimed to be either.
 *
 * `seedSourceType()` in src/lib/sources.ts stays the single source of truth —
 * the registry is deliberately not duplicated into SQL, so this runs through
 * the store rather than as a migration.
 *
 * Idempotent: a second run reports 0 / 0.
 */
import { createClient } from "@supabase/supabase-js";

import { MemoryStore } from "../src/lib/db/memory-store";
import type { DataStore } from "../src/lib/db/store";
import { SupabaseStore } from "../src/lib/db/supabase-store";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Falls through to the memory store, which is a valid target too.
  }
}

async function main() {
  // Constructed directly rather than through getStore(), which pulls in
  // `server-only` and cannot be imported outside the Next runtime.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  let store: DataStore;
  if (url && serviceKey) {
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    store = new SupabaseStore(admin, admin);
    console.log(`Target: Supabase (${new URL(url).host})\n`);
  } else {
    store = new MemoryStore();
    console.log("Target: in-process store (no SUPABASE_SERVICE_ROLE_KEY set)\n");
  }

  await store.ensureSeedSources();

  const first = await store.reconcileSourceTypes();
  console.log(`Repaired ${first.sources} source(s) and ${first.articles} article(s).`);

  // Proving idempotency here rather than trusting it: this script may be run
  // more than once, and a second pass that kept "fixing" rows would mean the
  // comparison against the registry is wrong.
  const second = await store.reconcileSourceTypes();
  console.log(`Second pass: ${second.sources} source(s), ${second.articles} article(s).`);

  if (second.sources !== 0 || second.articles !== 0) {
    console.error("\nNOT IDEMPOTENT — the second pass still changed rows.");
    process.exit(1);
  }

  // Event verification is computed at clustering time from member source
  // types, so correcting the articles does not reach it on its own.
  const events = await store.reconcileEventVerification();
  console.log(`Re-derived verification on ${events} event(s).`);
  const eventsAgain = await store.reconcileEventVerification();
  console.log(`Second pass: ${eventsAgain} event(s).`);
  if (eventsAgain !== 0) {
    console.error("\nNOT IDEMPOTENT — event verification kept changing.");
    process.exit(1);
  }

  const sources = await store.listSources();
  const counts = new Map<string, number>();
  for (const source of sources) {
    counts.set(source.source_type, (counts.get(source.source_type) ?? 0) + 1);
  }
  console.log("\nSource types now:");
  for (const [type, n] of [...counts.entries()].sort()) {
    console.log(`  ${type.padEnd(8)} ${n}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
