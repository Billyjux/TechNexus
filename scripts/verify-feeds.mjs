/**
 * Reachability check for every seeded RSS endpoint.
 *
 *   node scripts/verify-feeds.mjs
 *
 * Prints one line per source with HTTP status, content type, item count and
 * latency. Anything that is not OK should be flipped to `enabled: false` in
 * src/lib/sources.ts rather than removed, so it stays visible in SOURCE HEALTH.
 */
import { SOURCE_SEEDS } from "../src/lib/sources.ts";

const UA =
  "Mozilla/5.0 (compatible; TECH-NEXUS/1.0; +https://github.com/technexus) FeedReader";

async function check(seed) {
  const started = Date.now();
  try {
    const res = await fetch(seed.rss_url, {
      headers: { "user-agent": UA, accept: "application/rss+xml, application/xml, text/xml, */*" },
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    });
    const body = await res.text();
    const ms = Date.now() - started;
    const items =
      (body.match(/<item[\s>]/g) || []).length + (body.match(/<entry[\s>]/g) || []).length;
    const ok = res.ok && items > 0;
    return {
      id: seed.id,
      ok,
      status: res.status,
      type: (res.headers.get("content-type") || "?").split(";")[0],
      items,
      ms,
      note: ok ? "" : res.ok ? "no <item>/<entry> found" : res.statusText,
    };
  } catch (err) {
    return {
      id: seed.id,
      ok: false,
      status: 0,
      type: "-",
      items: 0,
      ms: Date.now() - started,
      note: err?.name === "TimeoutError" ? "timeout" : String(err?.message || err).slice(0, 60),
    };
  }
}

const results = [];
// Small concurrency so we do not hammer any single host or trip rate limits.
const queue = [...SOURCE_SEEDS];
const workers = Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const seed = queue.shift();
    if (!seed) break;
    results.push(await check(seed));
  }
});
await Promise.all(workers);

results.sort((a, b) => Number(a.ok) - Number(b.ok) || a.id.localeCompare(b.id));
for (const r of results) {
  const mark = r.ok ? "OK  " : "FAIL";
  console.log(
    `${mark} ${r.id.padEnd(26)} ${String(r.status).padStart(3)} ${String(r.items).padStart(4)} items ` +
      `${String(r.ms).padStart(5)}ms ${r.type.padEnd(24)} ${r.note}`,
  );
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} feeds reachable.`);
if (failed.length) console.log(`Failing: ${failed.map((f) => f.id).join(", ")}`);
