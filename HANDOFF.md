# TECH//NEXUS — Project Handoff

Paste this into a new chat to continue work with full context.

**Project root:** `C:\learn\TECHNEXUS` · **Platform:** Windows 11, PowerShell + Git Bash
**Repository:** https://github.com/Billyjux/TechNexus
**Status:** All 10 phases complete and verified. The build is feature-complete.

---

## 1. What this is

A personal technology intelligence dashboard for an **electrical engineering student teaching
himself embedded systems and working toward robotics**. It aggregates ~35 live RSS/Atom feeds into
one ranked feed, classifies and scores every item, clusters cross-source stories into events,
derives technology and organisation intelligence from the corpus, and layers an AI assistant that
answers using only the articles actually collected.

Aesthetic: **Bloomberg terminal × cyberpunk engineering lab**. Dark, dense, monospace metadata,
1px hairlines, sharp corners, neon accents used only for live/interactive state. Explicitly *not*
a generic SaaS dashboard.

The loop the product is built around, and which Phase 9 closed end to end:

```
INGEST → CLASSIFY → INTELLIGENCE → DISCOVERY → INTERACTION → AFFINITY → FOR YOU
```

---

## 2. Stack

- **Next.js 16.3.1** (App Router, Turbopack, React 19.2.8, TypeScript)
- **Tailwind CSS v4** — design system entirely in `src/app/globals.css`
- **Supabase** — Postgres + Auth + RLS (hosted project `tech-nexus`, ref `xogyadycoxftcbhutxuw`, eu-west-1, PG17)
- **PGlite** (`@electric-sql/pglite`) — real Postgres in-process, used to test schema + RLS with no cloud
- **tsx** — runs the TypeScript test/utility scripts
- **Docker** — self-hosted deployment with a cron sidecar

---

## 3. Architecture — the load-bearing decisions

```
RSS/Atom + X ──► INGESTION (fetch → parse → normalize → classify → tag → score → dedupe)
                      │
                      ▼
              DataStore interface ──┬── SupabaseStore (Postgres + RLS)
                                    └── MemoryStore   (in-process)
                      │
       ┌──────────────┼───────────────┬──────────────────┬────────────────┐
       ▼              ▼               ▼                  ▼                ▼
  INTELLIGENCE    AI LAYER        DISCOVERY          PERSONALIZATION   NEXT.JS APP
  signals         AIProvider ──┬─ entity profiles    affinity          server: data,
  events          └─ Heuristic  technology pages     stance            AI, secrets
  velocity                      organization pages   ranking           client: chat,
  co-occurrence                 typed search         diversity         filters, trackers
```

**Two interfaces with two implementations each — the spine of the whole thing:**

- **`DataStore`** (62 methods, exact parity both sides). Feature code never imports Supabase
  directly. Without credentials the app transparently uses `MemoryStore`, so a clean checkout is
  fully functional including real RSS ingestion.
- **`AIProvider`**. `HeuristicProvider` satisfies the same contract with no network using
  extractive summarisation + the curated knowledge graph + real corpus statistics. Output is
  always labelled **HEURISTIC** — it never pretends to be a model.

**Single sources of truth — do not duplicate these:**

| Concept | Lives in |
|---|---|
| Is a tag an organisation? | `tagKind()` / `ORG_TAG_NAMES` in `lib/ingest/classify.ts` |
| Where does a tag chip link? | `tagHref()` in `lib/search.ts`, rendered by `<TagLink>` |
| Which category does a signal belong to? | `dominantCategory()` in `lib/categories.ts` |
| How is an event verified? | `verificationFor()` in `lib/intelligence/events.ts` |
| What is a source's type? | `seedSourceType()` in `lib/sources.ts` |

**Other decisions worth not re-litigating:**

- **Classification is rule-based, not AI.** Runs on every ingested item, so it must be free,
  instant, and unaffected by an API being down. AI refines *summaries*, never categorisation.
- **Retrieval is two-stage, not vector search.** Lexical shortlist, then re-ranking. No embeddings.
- **No intelligence tables.** Technology and event intelligence are *derived* at request time from
  `articles` + `article_tags` + `tech_events`. A snapshot table would be a second copy of the truth.
- **X posts live in the `articles` table** with `source_type = 'X'`. No parallel table.
- **Server-only secrets.** The service-role key and AI key are never referenced from a client
  component.
- **Graceful degradation everywhere.** Missing Supabase → memory store. Missing AI key → heuristic
  engine. Missing X token → NOT CONFIGURED. Never a green light for an unconfigured subsystem.

---

## 4. Current verified state

| Thing | Value |
|---|---|
| Live corpus | 647 articles, 1,135 tag rows, 82 tags, 188 papers, 39 sources, 6 events, 12 signals, 23 topics |
| Sources | 35/39 ONLINE, 2 DEGRADED, 2 IDLE (shipped `enabled: false` behind Cloudflare) |
| Ingestion generations | 5 |
| Personalization | 24 affinity rows, 12 interactions, 1 followed topic, 0 muted |
| Automated checks | **768** across 15 suites |
| Store parity | 62/62 methods, zero divergence |
| Migrations | 8, all mirrored in `schema.sql` |
| Data integrity | 14/14 checks clean (no orphans, no duplicate hashes, no bad counts) |
| X integration | fully built, **intentionally dormant** — no `X_BEARER_TOKEN` |
| Users | one real account (`gitbilly257@gmail.com`) |

---

## 5. Commands

```bash
npm run dev              # localhost:3000
npm run lint             # eslint
npm run typecheck        # tsc --noEmit --incremental false  (see gotcha #1)
npm run build

# --- offline suites -------------------------------------------------------
npm run test:affinity      #  86  ranking, factors, diversity, monoculture regression
npm run test:signals       #  28  share of voice, momentum inversions
npm run test:search        #  64  entity resolution, tag routing, autocomplete
npm run test:loop          #  40  canonical links, batch reads, interaction wiring
npm run test:events        #  73  clustering, participants, timeline, change detection
npm run test:store         #  58  DataStore contract
npm run test:schema        # 122  schema + 8 migrations on real Postgres via PGlite
npm run test:x             #  47  X provider against a mock X API

# --- live suites (hit the real Supabase project) --------------------------
npm run test:stance        #  18  stance persistence through affinity refresh
npm run test:intelligence  #  33  technology RPCs vs independent recomputation
npm run test:events-live   #  22  event intelligence vs independent recomputation
npm run test:search-live   #  30  paper FTS + entity profiles vs recomputation
npm run test:loop-live     #  27  discovery→interaction→affinity, isolated user
npm run test:security      #  41  RLS posture, hostile input, anon privacy
npm run test:auth          #  79  auth + RLS with real JWTs (19 checks need a dev server)

# --- utilities ------------------------------------------------------------
npm run verify:feeds           # HTTP-check every seeded RSS endpoint
npm run ingest                 # one-shot ingestion into Supabase
npm run check:supabase         # setup diagnostic; masks key values, safe to paste
npm run confirm:user           # confirm a stuck account without the email
npm run reconcile:source-types # repair source_type drift from the registry
```

Live suites that create data use throwaway users deleted in a `finally` block. `test:loop-live`
additionally asserts the **real** user's history was not written to.

---

## 6. Database

15 tables, RLS on all of them, 8 migrations. Fresh installs need only `supabase/schema.sql`;
existing databases apply migrations in order.

**Shared corpus** (world-readable, service-role write): `sources`, `articles`, `article_tags`,
`topics`, `research_papers`, `technology_signals`, `tech_events`, `ai_cache`

**Per-user** (owner-only RLS, `auth.uid() = user_id`): `profiles`, `saved_articles`,
`reading_history`, `projects`, `ai_conversations`, `ai_messages`, `user_preferences`,
`user_topic_affinity`

| Migration | What it does |
|---|---|
| `001_x_integration` | source types, X columns, `tech_events`, article `metadata`/`event_id` |
| `002_signals_topics` | `prior_count` on signals; brings `topics` into use |
| `003_grants_and_event_integrity` | explicit role grants (portability); event membership index |
| `004_personalization` | `user_topic_affinity`; `reading_history` nullable article + SET NULL |
| `005_topic_stance` | `stance` column — FOLLOW / NOT INTERESTED, exempt from decay pruning |
| `006_intelligence` | window totals on signals; `topic_velocity`, `tag_cooccurrence`, `tag_first_seen` |
| `007_event_intelligence` | `event_intelligence(p_since)` aggregate |
| `008_search` | paper tsvector + GIN, `search_papers`, `entity_profile` |

**Functions:** `search_articles`, `search_papers`, `entity_profile`, `topic_velocity`,
`tag_cooccurrence`, `tag_first_seen`, `event_intelligence` (all STABLE, security invoker),
`bump_source_stats` (volatile), `tn_text_array_tsvector` (immutable helper), `handle_new_user`
(the only SECURITY DEFINER — the signup trigger).

---

## 7. Environment (`.env.local`, gitignored)

Every variable is optional; each turns on a subsystem.

```env
NEXT_PUBLIC_SUPABASE_URL=          # persistence + auth — INLINED AT BUILD TIME
NEXT_PUBLIC_SUPABASE_ANON_KEY=     # safe in browser — RLS governs access
SUPABASE_SERVICE_ROLE_KEY=         # SERVER ONLY, bypasses RLS, required for ingestion writes
AI_API_KEY=                        # absent ⇒ heuristic mode
AI_MODEL=  AI_BASE_URL=            # any OpenAI-compatible endpoint
INGEST_SECRET=                     # bearer token for scheduled /api/ingest (CRON_SECRET also read)
X_BEARER_TOKEN=                    # INTENTIONALLY UNSET — see constraints
APP_PORT=  INGEST_SCHEDULE=        # docker compose only
```

---

## 8. Deployment

**Self-hosted (current):**

```bash
docker compose --env-file .env.local up -d --build
```

App plus a cron sidecar calling `/api/ingest` on `INGEST_SCHEDULE` (default every 3 hours).
Image ~306 MB: standalone output, non-root user, no source or dev dependencies.

**Vercel:** `vercel.json` carries a 3-hourly cron and function budgets. Hobby caps scheduled jobs
at once per day, so either use a daily schedule or drive ingestion from GitHub Actions.

---

## 9. Layout

```
supabase/schema.sql + migrations/ (8)
Dockerfile · docker-compose.yml · .dockerignore
scripts/          15 test suites + verify-feeds, ingest-once, check-supabase,
                  confirm-user, reconcile-source-types, mock-x-server (manual utility)
src/
  proxy.ts        Supabase session refresh (Next 16 renamed middleware → proxy)
  app/
    (app)/        dashboard, feed, topics, topics/[slug], article/[id], sources, ai,
                  saved, research, research/[id], projects, map, briefing, settings,
                  search, events, events/[id], intelligence, technology/[tag],
                  organization/[tag], x, x/[username]
    login/  offline/  error.tsx  not-found.tsx  globals.css
    api/          ingest, search, saved, events, preferences, sources, projects, stance,
                  auth/signout, ai/{article,chat,learn,project,paper,x-analyze}, x/accounts
  lib/
    db/           store.ts (interface) + memory-store + supabase-store
    ai/           provider, openai-compatible, heuristic, prompts, rate-limit
    ingest/       index, parser, classify (tagKind/ORG_TAGS), score
    intelligence/ signals, ranking, affinity, record, events, event-intelligence,
                  technology, for-you
    knowledge/    graph.ts — 23 curated technology nodes
    search.ts     entity resolution, tagHref, suggestions, sanitizeQuery
    entity.ts     shared entity page loader
    categories (dominantCategory), sources, types, env, auth, api, utils, nav, system-status
  components/     ui/ (incl. tag-link), article/ (incl. ranking-reasons), x/, dashboard/,
                  entity/, layout/, settings/, saved/, research/, projects/, auth/
```

---

## 10. The ten phases

| # | Phase | Outcome |
|---|---|---|
| 1 | Database foundation | Found missing grants + stale event assignments via PGlite |
| 2 | Authentication | Fixed `signUp` conflating three outcomes; verified across restarts |
| 3 | Personalization | Affinity with 21-day half-life; fixed a wrong primary key |
| 4 | Topic stance | FOLLOW/NOT INTERESTED; stance survives the affinity prune |
| 5 | Technology intelligence | Share of voice — raw momentum got direction *wrong* on 4 of 15 topics |
| 6 | Event intelligence | Found `source_type` never written: 4 of 6 events were mis-verified |
| 7 | FOR YOU 2.0 | Broke a measured monoculture (8/8 → 4 categories); fixed a 400-cap |
| 8 | Search & entity discovery | Paper FTS, entity profiles; fixed "TI" matching inside "ar**ti**cles" |
| 9 | Closed the loop | 14 orphaned tag links wired; entity/event/AI interactions captured |
| 10 | Hardening | Security posture proven; fixed NUL breaking search silently |

---

## 11. Gotchas that cost real time — read these

1. **`tsc --incremental` silently served stale results twice**, hiding real type errors. `typecheck`
   runs with `--incremental false`. Don't undo this.
2. **`SET LOCAL ROLE` outside a transaction is a no-op**, leaving the session superuser, which
   *bypasses RLS* — every isolation assertion passed vacuously. Use `SET ROLE`.
3. **Green tests + `200` responses ≠ working.** The affinity primary key was wrong; every write
   failed and only reading the live table revealed 0 rows where 11 were expected.
   **Check the data, not just the status code.**
4. **A Supabase client used for `signInWithPassword` is no longer anonymous.** Use a dedicated
   never-authenticated client for "anon cannot read X" assertions.
5. **`ALTER TYPE ... ADD VALUE`** must run outside a transaction *and* outside a PL/pgSQL block
   with an `EXCEPTION` clause.
6. **Bash heredocs in this environment mangle backslashes.** `\n` and `\u0000` in a Python heredoc
   become literal control bytes in the output file — this happened four separate times and once
   left a NUL in committed source, making grep treat the file as binary and silently skip it.
   **Use the Write/Edit tools for content containing `\` or backticks.**
7. **Next 16 allows only one dev server per project directory.** Use a different port for a
   container, or `next start`.
8. **PostgREST filters must never be built from arbitrary text.** Prune on a run timestamp, and
   filter small tables in memory rather than pushing user text into `.or()`.
9. **`pg_tables` includes `auth.users`.** Privilege checks must go by OID.
10. **`NEXT_PUBLIC_*` are inlined at `next build`, not read at runtime.** In Docker they must be
    build args, or the image starts fine and silently falls back to the in-process store.
11. **`array_to_string` is STABLE, so it cannot go in a generated column.** Wrap it in an
    IMMUTABLE function — and never edit that function's body, since stored vectors won't recompute.
12. **PostgREST cannot carry `U+0000` in JSON.** A NUL in a search query failed the RPC and fell
    through to a fallback that returned nothing — search appeared to work and found nothing.
    `sanitizeQuery()` strips control characters at the store boundary.

---

## 12. Known limitations

**Corpus shape:** 5 ingestion generations, but 608 of 647 articles arrived in the first backfill.
**Momentum still fires on 57% of articles** because of that shape — the formula is correct and was
deliberately *not* retuned; it sharpens as real history accumulates.

**Events:** 6 events, 14 clustered articles (2.2%), all still from one ingestion generation, so
"WHAT'S NEW" honestly reports that no change can be established. Clustering is lexical + link-based,
not semantic. Event ids derive from the earliest member's `url_hash`, so purging that member
changes the event's identity.

**Personalization:** 12 interactions is thin. No negative signal except explicit MUTE — unsaving
records nothing. Diversity caps are judgement, expressed as rules rather than tunable weights.

**Search:** no fuzzy or prefix matching — `nvid` returns nothing (would need `pg_trgm`). English
stemming only. Entity resolution is exact-or-unambiguous-containment.

**Other:** in-process ingest concurrency guard (multi-instance hosting could overlap); in-process
AI rate limiting; images render as plain lazy `<img>`; push notifications are architecture-only;
`ai_cache` honours `expires_at` on read but never deletes expired rows; no component-level test
runner.

---

## 13. Future work — explicitly out of scope for the ten phases

Documented, not implemented: `pg_trgm` fuzzy search · embeddings/vector retrieval · narrowing the
`bump_source_stats` EXECUTE grant to `service_role` · a column projection on `getArticles` so list
views don't ship full `content` · multi-instance-safe ingest locking · constant-time secret
comparison · revisiting momentum once real longitudinal history exists · negative feedback signals.

---

## 14. First thing to do in a new chat

```bash
cd C:\learn\TECHNEXUS
npm run check:supabase     # confirms the DB connection is live
npm run lint && npm run typecheck && npm run build
```

Then run the suites listed in §5. Expect **768** checks total. `test:auth` reports 60/60 without a
dev server (19 HTTP checks self-skip) and 79/79 with one.

**Working rhythm the user expects:** work in phases, verify each before moving on, and report:
(1) what changed (2) files changed (3) migrations (4) tests run (5) results (6) remaining
limitations (7) exact next step. **Do not claim something works without verifying it.**
