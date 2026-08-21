/**
 * One-shot ingestion from the command line.
 *
 *   npm run ingest              # every enabled source
 *   npm run ingest -- hackaday  # specific source ids
 *
 * Writes to Supabase when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set,
 * otherwise to the in-process store (useful only for verifying the pipeline,
 * since that store dies with the process).
 */
import { createClient } from "@supabase/supabase-js";

import { MemoryStore } from "../src/lib/db/memory-store";
import type { DataStore } from "../src/lib/db/store";
import { SupabaseStore } from "../src/lib/db/supabase-store";
import { runIngestion } from "../src/lib/ingest";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Absent env file is fine — fall through to the in-process store.
  }
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  let store: DataStore;
  if (url && serviceKey) {
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    store = new SupabaseStore(admin, admin);
    console.log(`Target: Supabase (${new URL(url).host})`);
  } else {
    store = new MemoryStore();
    console.log("Target: in-process store (no SUPABASE_SERVICE_ROLE_KEY set) — results are not persisted");
  }

  const sourceIds = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  const report = await runIngestion(store, sourceIds.length ? { sourceIds } : {});

  for (const r of report.results) {
    const flag = r.status === "ONLINE" ? "OK  " : r.status === "DEGRADED" ? "WARN" : "FAIL";
    console.log(
      `${flag} ${r.source_id.padEnd(28)} +${String(r.added).padStart(3)} articles ` +
        `${r.papers ? `+${r.papers} papers ` : ""}${r.error ?? ""}`,
    );
  }
  console.log(
    `\n${report.sources_ok}/${report.sources_total} sources online · ` +
      `${report.articles_added} new articles · ${report.papers_added} new papers · ` +
      `${report.duration_ms}ms`,
  );

  if (report.sources_ok === 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
