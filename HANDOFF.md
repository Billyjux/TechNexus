# TECH//NEXUS — Project Handoff

Paste this into a new chat to continue work with full context.

**Project root:** `C:\learn\TECHNEXUS` · **Platform:** Windows 11, PowerShell + Git Bash
**Status:** Phases 1–3 complete and verified. Phase 4 is next.

---

## 1. What this is

A personal technology intelligence dashboard for an **electrical engineering student teaching
himself embedded systems and working toward robotics**. It aggregates ~35 live RSS/Atom feeds into
one ranked feed, classifies and scores every item, clusters cross-source stories into events, and
layers an AI assistant that answers questions using only the articles actually collected.

Aesthetic: **Bloomberg terminal × cyberpunk engineering lab**. Dark, dense, monospace metadata,
1px hairlines, sharp corners, neon accents used only for live/interactive state. Explicitly *not*
a generic SaaS dashboard.

Core loop:
```
OPEN → SEE WHAT HAPPENED → READ AN ARTICLE → ASK THE AI
     → LEARN THE CONCEPTS → TURN IT INTO A PROJECT
```

---

## 2. Stack

- **Next.js 16.3.1** (App Router, Turbopack, React 19.2.8, TypeScript)
- **Tailwind CSS v4** — design system entirely in `src/app/globals.css`
- **Supabase** — Postgres + Auth + RLS (hosted project `tech-nexus`, ref `xogyadycoxftcbhutxuw`, eu-west-1, PG17)
- **PGlite** (`@electric-sql/pglite`) — real Postgres in-process, used to test schema + RLS with no cloud
- **tsx** — runs the TypeScript test/utility scripts
- 16 prod deps, 10 dev deps, 113 source files

---

## 3. Architecture — the load-bearing decisions

```
RSS/Atom + X ──► INGESTION (fetch → parse → normalize → classify → tag → score → dedupe)
                      │
                      ▼
              DataStore interface ──┬── SupabaseStore (Postgres + RLS)
                                    └── MemoryStore   (in-process fallback)
                      │
       ┌──────────────┼───────────────┬──────────────────┐
       ▼              ▼               ▼                  ▼
  INTELLIGENCE    AI LAYER        KNOWLEDGE          NEXT.JS APP
  signals         AIProvider ──┬─ OpenAICompatible   server: all data,
  ranking                      └─ Heuristic (local)  AI, secrets
  affinity                                           client: chat, filters
  events (clustering)
```

**Two interfaces with two implementations each — this is the spine of the whole thing:**

- **`DataStore`** (49 methods, full parity both sides). Feature code never imports Supabase
  directly. Without credentials the app transparently uses `MemoryStore`, so a clean checkout is
  fully functional including real RSS ingestion.
- **`AIProvider`**. `HeuristicProvider` satisfies the same contract with no network using
  extractive summarisation + the curated knowledge graph + real corpus statistics. Output is
  always labelled **HEURISTIC** — it never pretends to be a model.

**Other decisions worth not re-litigating:**

- **Classification is rule-based, not AI.** Runs on every ingested item, so it must be free,
  instant, and unaffected by an API being down. AI refines *summaries*, never categorisation.
- **Retrieval is two-stage, not vector search.** Lexical shortlist from the DB, then LLM
  re-ranking over ~40 candidates. No embeddings. Cost per question stays flat as the corpus grows.
- **X posts live in the `articles` table** with `source_type = 'X'` and the post envelope in
  `metadata` jsonb. No parallel table — so dedupe, search, saving, ranking and the AI panel all
  work on them unchanged.
- **Server-only secrets.** Service-role key and AI key are never referenced from a client
  component. The AI panel sends an article *id*, never article text, so prompt context cannot be
  injected from the browser.
- **Graceful degradation everywhere.** Missing Supabase → memory store. Missing AI key →
  heuristic engine. Missing X token → NOT CONFIGURED. Status is reported honestly; never a green
  light for an unconfigured subsystem.

---

## 4. Current verified state

| Thing | Value |
|---|---|
| Live corpus | ~610 articles, 188 papers, 39 sources, 6 events, 12 signals, 23 topics |
| Feeds | 35/37 online (2 shipped `enabled: false` behind Cloudflare) |
| Classification | all 17 categories populated, **0 untagged, 0 undated** |
| Ingestion idempotency | second pass adds **0** (verified on real Postgres) |
| Auth | email+password, RLS verified with real JWTs both directions |
| X integration | fully built, **intentionally dormant** — no `X_BEARER_TOKEN` |
| Users | one real account (`gitbilly257@gmail.com`); all test users deleted |

---

## 5. Commands

```bash
npm run dev              # localhost:3000
npm run lint             # eslint
npm run typecheck        # tsc --noEmit --incremental false  (see gotcha #1)
npm run build

npm run test:affinity    # 26/26  personalization: decay, weighting, snapshots (offline)
npm run test:store       # 31/31  DataStore contract (offline)
npm run test:schema      # 77/77  schema+migrations on real Postgres via PGlite, asserts RLS
npm run test:x           # 47/47  X provider against a mock X API
npm run test:auth        # 79/79  auth + RLS against the LIVE Supabase project
npm run test:ingest      # live-feed pipeline regression (network)

npm run verify:feeds     # HTTP-check every seeded RSS endpoint
npm run ingest           # one-shot ingestion into Supabase
npm run check:supabase   # setup diagnostic; masks key values, safe to paste
npm run confirm:user     # confirm a stuck account without the email
```

`test:auth` creates two throwaway users and deletes them in a `finally` block.

---

## 6. Database

15 tables, RLS on all of them, 4 migrations. Fresh installs need only `supabase/schema.sql`;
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
| `004_personalization` | `user_topic_affinity`; `reading_history` nullable article + SET NULL + `subject`; topic/search/paper enum values |

**Triggers:** `on_auth_user_created` provisions a profile + a 17-category default interest profile
on sign-up. `updated_at` maintenance on 5 tables.
**RPCs:** `search_articles(q, max_rows)`, `bump_source_stats(...)`.

---

## 7. Environment (`.env.local`, gitignored)

Every variable is optional; each turns on a subsystem.

```env
NEXT_PUBLIC_SUPABASE_URL=          # persistence + auth
NEXT_PUBLIC_SUPABASE_ANON_KEY=     # safe in browser — RLS governs access
SUPABASE_SERVICE_ROLE_KEY=         # SERVER ONLY, bypasses RLS, required for ingestion writes
AI_API_KEY=                        # absent ⇒ heuristic mode
AI_MODEL=  AI_BASE_URL=            # any OpenAI-compatible endpoint
INGEST_SECRET=                     # bearer token for scheduled /api/ingest
X_BEARER_TOKEN=                    # INTENTIONALLY UNSET — see constraints
```

---

## 8. Layout

```
supabase/schema.sql + migrations/
scripts/          verify-feeds, test-{ingest,x,schema,store,auth,affinity},
                  ingest-once, check-supabase, confirm-user, mock-x-server,
                  lib/{sql-split,supabase-shim}
src/
  proxy.ts        Supabase session refresh (Next 16 renamed middleware → proxy)
  app/
    (app)/        authenticated shell: dashboard, feed, topics, topics/[slug],
                  article/[id], sources, ai, saved, research, research/[id],
                  projects, map, briefing, settings, search, events, events/[id],
                  x, x/[username]
    login/  offline/  error.tsx  not-found.tsx  globals.css
    api/          ingest, search, saved, events, preferences, sources, projects,
                  auth/signout, ai/{article,chat,learn,project,paper,x-analyze},
                  x/accounts
  lib/
    db/           store.ts (interface) + memory-store + supabase-store
    ai/           provider, openai-compatible, heuristic, prompts, rate-limit
    ingest/       index, parser, classify, score
    intelligence/ signals, ranking, affinity, record, events (clustering)
    knowledge/    graph.ts — 24 curated technology nodes
    x/            provider, api-v2, normalize, watchlist
    categories, sources, types, env, auth, api, utils, nav, system-status
  components/     ui/, article/, x/, dashboard/, layout/, settings/, saved/,
                  research/, projects/, auth/
```

---

## 9. Phases done

### Phase 1 — Database foundation ✅
Built `test:schema` using PGlite (real Postgres, no cloud) with a shimmed `auth` schema,
`auth.uid()` and the anon/authenticated/service_role roles. Found and fixed: **missing grants**
(schema relied on Supabase's implicit default privileges, unusable self-hosted) and **stale event
assignments** (re-clustering left articles pointing at events that had dropped them, and orphaned
events with no members).

### Phase 2 — Authentication ✅
Audited everything, assumed nothing. Fixed: **`signUp` treated three distinct outcomes as one** —
with confirmation off it returns a live session (user was told to sign in *again*), and an
already-registered address returns a user with an **empty `identities` array** rather than an
error (user was told a new account was created). Added `friendlyAuthError()` and fixed
`refresh()`-before-`push()` ordering. Verified in a real browser: sign-in, hard reload,
cross-route nav, **full server-process restart**, logout, and `/login`-while-authenticated.

### Phase 3 — Personalization ✅
Affinity engine with 21-day half-life decay over categories and technology tags, materialized per
user, recomputed on write. Signal capture broadened to topic opens, paper opens and searches.
Fixed: **`reading_history` was destroying its own signal** (`CASCADE` erased history when a source
was removed) and **the affinity primary key was wrong** — see gotcha #3.

---

## 10. Gotchas that cost real time — read these

1. **`tsc --incremental` silently served stale results twice**, hiding real type errors including
   a genuinely broken file. `typecheck` now runs with `--incremental false`. Don't undo this.

2. **`SET LOCAL ROLE` outside a transaction is a no-op.** In the first RLS test run this left the
   session as superuser, which *bypasses RLS*, so every isolation assertion passed vacuously. Use
   `SET ROLE`. Green checkmarks are not proof.

3. **Green tests + `200` responses ≠ working.** The affinity primary key `(user_id, topic)` was
   wrong because a topic can be both a category *and* a tag (`AI`, `RESEARCH`). Every write failed
   with `ON CONFLICT DO UPDATE command cannot affect row a second time` — caught only by reading
   the live table and finding **0 rows where 11 were expected**. Key is now `(user_id, kind, topic)`.
   **Check the data, not just the status code.**

4. **A Supabase client used for `signInWithPassword` is no longer anonymous.** Reusing it for
   "anon cannot read X" assertions silently tests the last-signed-in user. Looked exactly like an
   RLS hole. Use a dedicated never-authenticated client.

5. **`ALTER TYPE ... ADD VALUE`** must run outside a transaction *and* outside a PL/pgSQL block
   with an `EXCEPTION` clause (that opens a subtransaction). `IF NOT EXISTS` already makes it
   idempotent.

6. **Bash heredocs in this environment mangle backslashes and backticks.** Python patch scripts
   with regex escaping or template literals get silently corrupted. Use the Write/Edit tools for
   content containing `\` or `` ` ``.

7. **Next 16 allows only one dev server per project directory** — a second refuses even on another
   port. Use `next start` on a different port for parallel testing.

8. **PostgREST filters must never be built from arbitrary text.** Both the signals and affinity
   pruning key on a run timestamp (`.lt("updated_at", runStamp)`) rather than a `NOT IN` list of
   topic names.

9. **`pg_tables` includes `auth.users`.** Privilege checks must go by OID, or the planner can
   evaluate `has_table_privilege` before the schema filter and resolve a bogus `public.users`.

---

## 11. Hard constraints — do not violate

- **Do not add X API credentials.** Keep `X = NOT CONFIGURED` until explicitly provided. The
  integration is complete and dormant; it activates on `X_BEARER_TOKEN` alone.
- **Do not disable RLS.** Do not replace Supabase Auth with custom auth.
- **Do not put service-role credentials in client code.**
- **Do not redesign the UI** or replace working architecture because another approach is
  theoretically better. Prefer incremental changes.
- **Do not weaken tests to make them pass. Do not fabricate results.**
- Migrations must be **additive and idempotent**; never destroy data.
- If something can't genuinely be verified locally, **say so and name the smallest real
  verification needed** — don't claim it works.

**Working rhythm the user expects:** work in phases, verify each before moving on, and at the end
of every phase report: (1) what changed (2) files changed (3) migrations (4) tests run (5) results
(6) remaining limitations (7) exact next step. **Stop after each phase.**

---

## 12. Known limitations

**Personalization:** affinity refresh is best-effort and silent on failure (this is how gotcha #3
hid); it rescans up to 1000 events per interaction; tag affinity still needs the article in the
corpus window; half-life and interaction weights are judgement, not measurement.

**AI:** heuristic mode is honest but not equivalent; retrieval is LLM re-ranking, not embeddings;
in-process rate limiting means multi-instance hosting multiplies the effective limit; the live AI
provider path has never been exercised (no key configured).

**Data:** articles are feed excerpts, not full text; `article_tags` is written but not yet read;
`ai_cache` honours `expires_at` on read but never deletes expired rows; deleting a source cascades
to its articles and its saves (history now survives).

**Other:** images render as plain lazy `<img>` (a wildcard `remotePatterns` would make the
optimizer an open proxy); push notifications are architecture-only; event clustering is
lexical + link-based, not semantic; no component-level test runner or UI tests; access-token
expiry was verified mechanically but never observed in real time.

---

## 13. Next: Phase 4 — Follow topics

Add FOLLOW / UNFOLLOW / NOT INTERESTED and have feed ranking respect them.

**The agreed opening move:** add a `stance` column (`'followed' | 'muted' | null`) to
`user_topic_affinity` rather than creating a second table. Following and affinity are the same
concept measured two ways — one declared, one observed — so keeping them in one row means the
ranker reads one thing. `FOLLOW` sets a floor under the learned score, `NOT INTERESTED` sets a
ceiling, and both survive decay because they're explicit rather than derived.

That needs migration `005`, store methods, ranker changes, UI affordances on topic/category/tag
surfaces, and tests.

### Remaining roadmap after that

5 Technology intelligence page · 6 Event intelligence · 7 TECH//AI context awareness ·
8 Learning mode · 9 Project generator · 10 Daily briefing · 11 Search · 12 Source management ·
13 Ingestion scheduler · 14 AI cost control · 15 Observability · 16 PWA/offline · 17 UI polish ·
18 Testing

---

## 14. First thing to do in a new chat

```bash
cd C:\learn\TECHNEXUS
npm run check:supabase     # confirms the DB connection is live
npm run lint && npm run typecheck && npm run build
npm run test:affinity && npm run test:store && npm run test:schema && npm run test:x
```

Expect: lint/typecheck/build clean, and 26/26 · 31/31 · 77/77 · 47/47.
`npm run test:auth` (79/79) additionally needs the live project and writes throwaway users.
