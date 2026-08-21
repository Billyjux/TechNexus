# TECH//NEXUS

**Personal technology intelligence system** — one dashboard for robotics, embedded systems,
electronics, AI, semiconductors, control, and engineering research, with an AI assistant that
answers questions using the articles it has actually collected.

Built for an electrical engineering student teaching himself embedded systems and working toward
robotics. Ranking, categorisation, learning guides and project generation are all tuned for that.

---

## Table of contents

1. [What it does](#1-what-it-does)
2. [Architecture overview](#2-architecture-overview)
3. [Folder structure](#3-folder-structure)
4. [Database schema](#4-database-schema)
5. [Environment variables](#5-environment-variables)
6. [API reference](#6-api-reference)
7. [Running locally](#7-running-locally)
7b. [Switching from memory mode to Supabase](#7b-switching-from-memory-mode-to-supabase)
8. [Deploying to Vercel](#8-deploying-to-vercel)
9. [Adding a news source](#9-adding-a-news-source)
9b. [X intelligence](#9b-x-formerly-twitter-intelligence)
10. [Changing the AI provider](#10-changing-the-ai-provider)
11. [Cost control](#11-cost-control)
12. [Security model](#12-security-model)
13. [Verification](#13-verification)
14. [Known limitations](#14-known-limitations)

---

## 1. What it does

The core loop:

```
OPEN TECH//NEXUS → SEE WHAT HAPPENED → READ AN ARTICLE → ASK THE AI
     → LEARN THE ENGINEERING CONCEPTS → TURN IT INTO A PROJECT
```

| Page | What it gives you |
|---|---|
| **Dashboard** | System status, TOP HEADLINES, FOR YOU feed, technology signals, category volume, interest profile, latest research |
| **Live Feed** | Whole corpus, filterable by category / source / tag / query, sortable by time or signal |
| **Topics** | The 17 categories, each with live counts and its own learning nodes |
| **Sources** | Feed health monitor — last sync, article counts, verbatim errors, per-source re-sync and disable |
| **TECH//AI** | Questions across every collected article, answered with the retrieved sources listed |
| **Saved** | Folder-organised archive (ROBOTS, EMBEDDED, AI, PROJECT IDEAS, LEARNING, RESEARCH + your own) |
| **Research** | arXiv papers with four AI explanation modes (summary / mathematics / beginner / engineering) |
| **Projects** | Articles converted into buildable projects with components, skills and ordered steps |
| **Tech Map** | Interactive knowledge graph from ARTIFICIAL INTELLIGENCE down to STM32, with live articles attached to each node |
| **Briefing** | Daily brief (top 5, why it matters, what to learn) and the weekly intelligence report |
| **Settings** | Interest profile, notification categories, and a full read-only system readout |

Every article carries a **SIGNAL score (0–100)** computed at ingestion from recency, source
authority, technical substance, category priority and detected technology entities.

**It runs with zero configuration.** With no Supabase and no AI key it uses an in-process store and
a deterministic local analysis engine, and says so in SYSTEM STATUS rather than faking green
lights. Adding credentials upgrades subsystems independently.

---

## 2. Architecture overview

```
                          ┌──────────────────────────────────────────┐
   RSS / Atom  ─────────► │  INGESTION ENGINE   src/lib/ingest       │
   35 live feeds          │  fetch → parse → normalize → classify    │
                          │  → tag → score → dedupe → store          │
                          └────────────────────┬─────────────────────┘
                                               ▼
   ┌───────────────────────────────────────────────────────────────────┐
   │  DATA LAYER   src/lib/db                                          │
   │  DataStore interface ── SupabaseStore  (Postgres + RLS)           │
   │                      └─ MemoryStore    (in-process fallback)      │
   └───────────────────────────────┬───────────────────────────────────┘
                                   ▼
   ┌──────────────────────┐  ┌──────────────────────┐  ┌───────────────┐
   │ INTELLIGENCE         │  │ AI LAYER             │  │ KNOWLEDGE     │
   │ signals · ranking    │  │ AIProvider interface │  │ GRAPH         │
   │ (pure functions)     │  │  ├ OpenAICompatible  │  │ 24 curated    │
   │                      │  │  └ Heuristic (local) │  │ tech nodes    │
   └──────────────────────┘  └──────────────────────┘  └───────────────┘
                                   ▼
   ┌───────────────────────────────────────────────────────────────────┐
   │  NEXT.JS APP ROUTER — server components + route handlers          │
   │  Server: all data access, all AI calls, all secrets               │
   │  Client: chat panels, filters, toggles, command palette           │
   └───────────────────────────────────────────────────────────────────┘
```

**Key decisions**

- **`DataStore` interface, two implementations.** Feature code never imports Supabase directly.
  Without credentials the app transparently uses `MemoryStore`, which is what makes a clean
  checkout fully functional — including real RSS ingestion.
- **`AIProvider` interface, two implementations.** `HeuristicProvider` satisfies the same contract
  with no network access using extractive summarisation, the knowledge graph, and real corpus
  statistics. Its output is always labelled HEURISTIC.
- **Classification is rule-based, not AI.** It runs on every ingested item, so it must be free and
  instant, and must not break when an API is unreachable. The AI layer refines *summaries*, never
  categorisation.
- **Retrieval is two-stage, not vector search.** A lexical shortlist from the database, then LLM
  re-ranking over ~40 candidates. No embedding infrastructure, and cost per question stays flat as
  the corpus grows.
- **Server-only secrets.** The service-role key and AI key are never referenced from a client
  component. The AI panel sends an article *id*, never article text, so the prompt context cannot
  be injected from the browser.

---

## 3. Folder structure

```
TECHNEXUS/
├── supabase/
│   └── schema.sql                  # tables, indexes, RLS policies, triggers, RPCs
├── scripts/
│   ├── verify-feeds.mjs            # reachability check for every seeded feed
│   ├── test-ingest.ts              # end-to-end pipeline test against live feeds
│   └── ingest-once.ts              # CLI ingestion (Supabase or in-process)
├── public/
│   ├── manifest.webmanifest        # PWA manifest
│   ├── sw.js                       # service worker: offline shell + push scaffolding
│   └── icon.svg / icon-192.png / icon-512.png
└── src/
    ├── proxy.ts                    # Supabase session refresh (Next 16 `proxy`)
    ├── app/
    │   ├── layout.tsx              # fonts, PWA metadata, SW registration
    │   ├── globals.css             # the entire cyberpunk design system
    │   ├── error.tsx / not-found.tsx / offline/
    │   ├── login/
    │   ├── (app)/                  # authenticated shell (sidebar + top bar + mobile nav)
    │   │   ├── page.tsx            # dashboard
    │   │   ├── feed/ · topics/ · topics/[slug]/ · article/[id]/
    │   │   ├── sources/ · ai/ · saved/ · research/ · research/[id]/
    │   │   └── projects/ · map/ · briefing/ · settings/ · search/
    │   └── api/
    │       ├── ingest/             # RSS sync (session or INGEST_SECRET bearer)
    │       ├── search/ · saved/ · events/ · preferences/ · sources/ · projects/
    │       ├── auth/signout/
    │       └── ai/{article,chat,learn,project,paper}/
    ├── components/
    │   ├── ui/primitives.tsx       # Panel, Chip, SignalMeter, StatusDot, DataRow…
    │   ├── ui/states.tsx           # empty / error / loading states
    │   ├── layout/                 # sidebar, top bar, mobile nav, app shell, page header
    │   ├── article/                # card, AI panel, learn+project tools, markdown renderer
    │   ├── ai/corpus-chat.tsx · dashboard/ · sources/ · saved/ · projects/
    │   ├── research/ · settings/ · auth/
    │   └── command-palette.tsx     # CTRL+K
    └── lib/
        ├── types.ts                # domain model (mirrors the SQL schema 1:1)
        ├── categories.ts           # the 17 categories + classifier keywords
        ├── sources.ts              # feed registry
        ├── env.ts · auth.ts · api.ts · nav.ts · folders.ts · utils.ts
        ├── system-status.ts
        ├── db/                     # store.ts (interface), supabase-store, memory-store
        ├── ingest/                 # parser, classify, score, index (orchestrator)
        ├── ai/                     # provider, openai-compatible, heuristic, prompts,
        │                           # rate-limit, index (caching + retrieval)
        ├── intelligence/           # signals.ts, ranking.ts
        ├── knowledge/graph.ts      # curated technology graph
        └── seed/demo-articles.ts   # clearly-labelled demo corpus
```

---

## 4. Database schema

Full DDL in [`supabase/schema.sql`](supabase/schema.sql). Column names match `src/lib/types.ts`
exactly, so the repository needs no mapping layer.

| Table | Purpose | Access |
|---|---|---|
| `profiles` | 1:1 with `auth.users` | Owner only |
| `sources` | Feed registry + health | Public read, service-role write |
| `articles` | Normalized corpus (+ generated `search_vector`) | Public read, service-role write |
| `article_tags` | Normalized tag index for trending queries | Public read |
| `topics` | Projection of the curated knowledge graph, re-upserted every ingestion run | Public read, service-role write |
| `research_papers` | arXiv-derived records | Public read, service-role write |
| `saved_articles` | Archive with folders | Owner only |
| `reading_history` | read / ask / save / learn / project events | Owner only |
| `ai_conversations`, `ai_messages` | Chat threads | Owner only (messages inherit via conversation) |
| `ai_cache` | Memoized generations keyed by kind + subject + model | Public read, service-role write |
| `projects` | Generated engineering projects | Owner only |
| `technology_signals` | Materialized trending snapshot, rewritten each ingestion run | Public read, service-role write |
| `user_topic_affinity` | Learned technology interest, recomputed when an interaction is recorded | Owner only |
| `user_preferences` | Interest profile, notification opt-ins | Owner only |

**Indexes** cover every access path used by the app: `published_at DESC`,
`(category, published_at DESC)`, `(source_id, published_at DESC)`,
`(importance_score DESC, published_at DESC)`, GIN on `tags` and on the generated
`search_vector`, plus per-user indexes on saved/history/projects.

**Row Level Security** is enabled on all 14 tables. Shared corpus tables are world-readable and
writable only by the service role (which bypasses RLS). Every user-scoped table uses
`auth.uid() = user_id` for both `USING` and `WITH CHECK`.

**Triggers**: `updated_at` maintenance, and `on_auth_user_created` which provisions a profile and a
default interest profile on sign-up.

**RPCs**: `search_articles(q, max_rows)` for ranked full-text search, and `bump_source_stats(...)`
for atomic post-sync counters.

**Migrations** live in `supabase/migrations/` and are additive and idempotent. Fresh installs need
only `schema.sql`; existing databases apply them in order:

```bash
psql "$DATABASE_URL" -f supabase/migrations/001_x_integration.sql
psql "$DATABASE_URL" -f supabase/migrations/002_signals_topics.sql
```

**What the ingestion run writes**, beyond articles and papers: it clusters the last 7 days into
`tech_events`, rewrites the `technology_signals` snapshot (pruning topics that stopped trending by
comparing `computed_at` against the run timestamp), and re-upserts the knowledge graph into
`topics`. Signals are therefore computed once per sync rather than on every dashboard request; the
dashboard falls back to computing them on the fly only before the first sync has run.

---

## 5. Environment variables

Copy `.env.example` → `.env.local`. **Every variable is optional**; each one turns on a subsystem.

| Variable | Required for | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Persistence, auth | Also accepts `SUPABASE_URL` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Persistence, auth | Safe in the browser; RLS governs access |
| `SUPABASE_SERVICE_ROLE_KEY` | Ingestion writes | **Server only.** Bypasses RLS |
| `AI_API_KEY` | Live AI analysis | Absent ⇒ heuristic mode |
| `AI_MODEL` | — | Default `gpt-4o-mini` |
| `AI_BASE_URL` | — | Default `https://api.openai.com/v1` |
| `AI_PROVIDER` | — | Label + dispatch key |
| `AI_MAX_CONTEXT_CHARS` | — | Default `6000` |
| `AI_MAX_OUTPUT_TOKENS` | — | Default `900` |
| `AI_RATE_LIMIT_PER_HOUR` | — | Default `60` per user |
| `INGEST_SECRET` | Scheduled sync | `CRON_SECRET` is accepted too (Vercel Cron) |
| `X_BEARER_TOKEN` | X intelligence | **Server only.** App-only OAuth 2.0 bearer. Absent ⇒ X reports NOT CONFIGURED |
| `X_API_BASE_URL` | — | Default `https://api.x.com`. Override only for a mock/proxy |
| `X_SYNC_COOLDOWN_MINUTES` | — | Default `15`. Minimum gap between syncs of one account |
| `X_MAX_POSTS_PER_ACCOUNT` | — | Default `20`. API accepts 5–100 |
| `X_ACCOUNTS_PER_RUN` | — | Default `8`. Accounts polled per run, oldest-synced first |

`X_BEARER_TOKEN` is the **only** X credential the app reads. Consumer key/secret, client
id/secret and user access tokens are deliberately not used: everything TECH//NEXUS does with X is
public, read-only monitoring, which app-only auth covers. Nothing in the app can post, follow, or
act on your behalf.

---

## 6. API reference

All routes validate input with Zod, require a session (except the scheduler path on `/api/ingest`),
and return `{ error }` with a safe message on failure. AI routes are rate limited per user.

| Method | Route | Body / Query | Returns |
|---|---|---|---|
| `POST` | `/api/ingest` | `?source=id,id` optional | Full `IngestReport` |
| `GET` | `/api/ingest` | Bearer `INGEST_SECRET` | Same (for cron providers that only issue GET) |
| `GET` | `/api/search` | `?q=&limit=` | Trimmed article hits |
| `POST` | `/api/saved` | `{article_id, saved, folder}` | `{saved}` |
| `POST` | `/api/events` | `{article_id, event}` | `{recorded}` |
| `POST` | `/api/preferences` | Partial preferences | `{preferences}` |
| `POST` | `/api/sources` | `{source_id, enabled}` | `{source_id, enabled}` |
| `PATCH`/`DELETE` | `/api/projects` | `{project_id, …}` | `{project}` / `{deleted}` |
| `POST` | `/api/ai/article` | `{article_id, question, history}` | `{content, citations, live}` |
| `POST` | `/api/ai/chat` | `{question, history}` | `{content, sources[], live}` |
| `POST` | `/api/ai/learn` | `{article_id}` | `{guide, live}` |
| `POST` | `/api/ai/project` | `{article_id, commit}` | `{blueprint, project, live}` |
| `POST` | `/api/ai/paper` | `{paper_id, mode}` | `{content, mode, live}` |
| `GET` | `/api/x/accounts` | — | `{accounts[], configured, rate_limit}` |
| `POST` | `/api/x/accounts` | `{username, category, priority}` | `{account, resolved}` — verifies the handle via the X API first |
| `PATCH` | `/api/x/accounts` | `{source_id, enabled?, priority?, category?}` | `{account}` |
| `DELETE` | `/api/x/accounts` | `{source_id}` | `{removed}` |
| `POST` | `/api/ai/x-analyze` | `{article_id, mode}` | `{analysis, live}` — `significance` \| `thread` |

---

## 7. Running locally

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. On first load the dashboard triggers one background ingestion pass
across all enabled feeds (~15 s, ~600 articles). The demo seed is discarded the moment real
articles arrive, so demo and live records are never mixed.

**With persistence and AI:**

```bash
cp .env.example .env.local     # fill in Supabase + AI values
# apply the schema:
psql "$DATABASE_URL" -f supabase/schema.sql
#   …or paste supabase/schema.sql into the Supabase SQL editor
npm run dev
```

**Useful commands**

```bash
npm run verify:feeds    # HTTP-check every seeded RSS endpoint
npm run check:supabase  # report how far Supabase setup has got (masks key values)
npm run confirm:user    # confirm a stuck account without waiting for the email
npm run test:auth       # auth + RLS against the REAL hosted project (creates/deletes test users)
npm run test:affinity   # personalization: decay, weighting, snapshot semantics (offline)
npm run test:schema     # apply schema + migrations to real Postgres, assert RLS (no cloud needed)
npm run test:store      # DataStore contract: dedupe, event assignment, signal snapshots
npm run test:x          # X provider + normalization + clustering against a mock X API
npm run test:ingest     # full pipeline against live feeds, prints classification + signal
npm run ingest          # one-shot ingestion into Supabase (needs the service-role key)
npm run typecheck       # tsc --noEmit --incremental false
npm run lint            # eslint
npm run build           # production build
```

---

## 7b. Switching from memory mode to Supabase

The app runs with no database at all: an in-process store backs every feature so a clean checkout
works immediately. That store dies with the server process. This section moves it to Postgres.

### 1. Create the Supabase project

1. Sign in at [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**.
2. Pick an organisation, name the project, choose a region near you, and set a database password
   (store it — it is the `postgres` user's password and is not shown again).
3. Wait for provisioning to finish (~2 minutes).

### 2. Set environment variables

**Settings → API** gives you the first two; **Settings → API → service_role** the third.

```bash
cp .env.example .env.local
```

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon public key>
SUPABASE_SERVICE_ROLE_KEY=<service_role secret key>
```

The anon key is safe in the browser — RLS is what governs access, and section 5 explains why.
The service-role key bypasses RLS: it is read only by server code, never prefixed
`NEXT_PUBLIC_`, and must be marked sensitive in any hosting dashboard.

### 3. Apply the schema and migrations

A new project needs only `schema.sql` — it already contains everything the migrations add:

```bash
psql "postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres" \
  -f supabase/schema.sql
```

No `psql`? Paste the file into **SQL Editor → New query** and run it.

An **existing** database applies the migrations in order instead. Each is additive and idempotent,
so re-running one is safe and nothing is destroyed:

```bash
psql "$DATABASE_URL" -f supabase/migrations/001_x_integration.sql
psql "$DATABASE_URL" -f supabase/migrations/002_signals_topics.sql
psql "$DATABASE_URL" -f supabase/migrations/003_grants_and_event_integrity.sql
psql "$DATABASE_URL" -f supabase/migrations/004_personalization.sql
```

Verify locally before touching your project — this applies both paths to a real Postgres and
asserts the result:

```bash
npm run test:schema
```

### 4. Create the first user

Authentication is email + password. Either:

- **Through the app**: start it, open `/login`, choose **REGISTER**, submit. If your project has
  email confirmation enabled (**Authentication → Providers → Email**), confirm before signing in —
  or turn confirmation off while developing.
- **Through the dashboard**: **Authentication → Users → Add user**, which lets you skip
  confirmation.

Either path fires the `on_auth_user_created` trigger, which provisions a `profiles` row and a
`user_preferences` row seeded with the default 17-category interest profile. No manual step.

### 5. Verify RLS

The fast check is local and needs no project:

```bash
npm run test:schema
```

It asserts, against real Postgres, that a signed-in user reads only their own saved articles,
preferences, history, projects and AI messages; that a second user sees none of it; that an
anonymous caller reads the shared corpus and nothing private; and that neither can write to
corpus tables.

Against your live project, confirm the same two things in the SQL editor:

```sql
-- Every public table must have RLS on. Expect zero rows.
select tablename from pg_tables where schemaname = 'public' and not rowsecurity;

-- Policies should be present on all 15 tables.
select tablename, policyname, cmd from pg_policies
 where schemaname = 'public' order by tablename;
```

Then the end-to-end check: sign in as one user, save an article, sign in as another, and confirm
`/saved` is empty for the second. Supabase's **Advisors → Security** panel will also flag any
table left without RLS.

### 6. Switch over

Restart the dev server. Nothing else changes:

```bash
npm run dev
```

**Settings → SYSTEM CONFIGURATION** is the confirmation — `DATA STORE` reads
`SUPABASE POSTGRES` instead of `IN-PROCESS`, and `SERVICE ROLE` reads
`PRESENT — INGESTION ENABLED`. Press **SYNC** in the top bar (or run `npm run ingest`) to populate
the corpus. Sources are seeded automatically on the first ingestion run.

To go back to memory mode, remove the Supabase variables from `.env.local` and restart. The two
stores implement the same interface, so no feature behaves differently — only durability does.

---

## 8. Deploying to Vercel

1. Push the repo to GitHub and import it at [vercel.com/new](https://vercel.com/new). Framework
   detection picks up Next.js with no extra configuration.
2. Add the environment variables from section 5 in **Settings → Environment Variables**. Mark
   `SUPABASE_SERVICE_ROLE_KEY` and `AI_API_KEY` as sensitive.
3. Apply `supabase/schema.sql` to your Supabase project.
4. In Supabase → **Authentication → URL Configuration**, add your Vercel domain to the redirect
   allow-list.
5. Deploy. `vercel.json` registers a cron on `/api/ingest` every 3 hours and raises the function
   timeout for ingestion (120 s) and AI routes (60 s).

**Cron note:** Vercel's Hobby plan runs cron jobs at most once per day. Either change the schedule
to `0 6 * * *`, upgrade the plan, or drive ingestion externally:

```bash
curl -X POST https://your-app.vercel.app/api/ingest \
  -H "Authorization: Bearer $INGEST_SECRET"
```

The SYNC button in the top bar always works regardless of cron configuration.

---

## 9. Adding a news source

Add an entry to `SOURCE_SEEDS` in [`src/lib/sources.ts`](src/lib/sources.ts):

```ts
{
  id: "my-source",                          // stable; also the primary key
  name: "My Source",
  url: "https://example.com",               // human-facing homepage
  rss_url: "https://example.com/feed/",
  category: "EMBEDDED",                     // default category; the classifier can override
  logo: "MSRC",                             // short mark, ≤4 chars
  enabled: true,
  weight: 0.85,                             // 0–1 authority multiplier on the signal score
}
```

Then:

```bash
npm run verify:feeds     # confirm it returns items
npm run dev              # the registry is upserted on the next ingestion run
```

The seed registry is upserted with `ignoreDuplicates`, so it never overwrites edits you make
through the SOURCES page. Feeds behind bot protection (Cloudflare 403 to non-browser clients) ship
with `enabled: false` rather than being deleted, so they stay visible in SOURCE HEALTH with a
reason — currently `all-about-circuits` and `control-engineering`.

---

## 9b. X (formerly Twitter) intelligence

### Getting a token

1. Sign in at [developer.x.com](https://developer.x.com) and create a Project + App.
2. Open the App → **Keys and tokens** → generate the **Bearer Token**.
3. Put it in `.env.local` as `X_BEARER_TOKEN=…` and restart.

That single credential is everything the app needs. It is app-only OAuth 2.0, read-only, and is
never sent to the browser.

### Adding accounts

Open **X//WATCHLIST** in the sidebar. Type a handle (`@ros_org`, `ros_org`, or a full profile URL)
or press ADD on one of the suggestions. Every add is resolved through `GET /2/users/by/username`
first, and the numeric `x_user_id` from the response is what gets stored — a handle in a config
file proves nothing, because handles get renamed, released and re-registered. Unknown or suspended
handles are rejected with a clear message rather than silently added.

The twelve shipped suggestions are **candidates, not seed data**: nothing is written until the API
confirms the account exists. Edit `X_WATCHLIST_CANDIDATES` in
[`src/lib/x/watchlist.ts`](src/lib/x/watchlist.ts) to change what is offered.

### How posts are treated

Posts flow through the *same* pipeline as RSS — normalize → dedupe → classify → tag → score →
cluster → rank — and land in the same `articles` table with `source_type = 'X'` and the post
envelope in `metadata.x`. There is no parallel X feed to check.

X is an **early-warning channel, never a source of record**. A cluster containing only posts stays
`EARLY_SIGNAL` no matter how many accounts carried it; it becomes `CORROBORATED` when a news
outlet reports it, and `CONFIRMED` only when a first-party blog or a preprint does.

### Quota discipline

The binding constraint is your tier's **monthly post-read cap**, not the 15-minute rate limits.
Four mechanisms, cheapest first:

1. **Cooldown** — an account is never polled twice inside `X_SYNC_COOLDOWN_MINUTES` (no request).
2. **`since_id` cursor** — only posts newer than the newest stored post are requested.
3. **Rotation** — `X_ACCOUNTS_PER_RUN` accounts per run, oldest-synced first, so a large
   watchlist spreads over several runs instead of draining the quota in one.
4. **Local rate-limit gate** — after a 429 the provider refuses locally until the reset time
   passes, rather than spending requests the API will reject.

Reads per run ≈ `X_ACCOUNTS_PER_RUN × X_MAX_POSTS_PER_ACCOUNT`. Nothing polls continuously.

### Swapping the transport

`src/lib/x/provider.ts` defines the contract (`getUser`, `getUserPosts`, `searchPosts`, `getPost`,
`getThread`). `src/lib/x/api-v2.ts` is the only file that knows about HTTP or the X response shape,
and `getXProvider()` in `src/lib/x/index.ts` is the only place that names a concrete class. To swap
implementations, construct a different one there — no feature code changes.

`scripts/mock-x-server.mjs` is a local stand-in speaking the real v2 response shape:

```bash
node scripts/mock-x-server.mjs 3999
# then: X_BEARER_TOKEN=mock-token  X_API_BASE_URL=http://127.0.0.1:3999
```

---

## 10. Changing the AI provider

**Same interface, different endpoint** — for anything OpenAI-compatible, change three variables:

```bash
AI_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=llama-3.3-70b-versatile
AI_API_KEY=gsk_...
```

Verified shapes: OpenAI, Groq, Together, OpenRouter, DeepInfra, Mistral, vLLM, Ollama.

**A genuinely different API** — implement `AIProvider` and register it:

```ts
// src/lib/ai/my-provider.ts
export class MyProvider implements AIProvider {
  readonly name = "my-provider";
  readonly model = "my-model";
  readonly live = true;
  async summarizeArticle(article) { /* … */ }
  async answerArticleQuestion({ article, question, history }) { /* … */ }
  async answerCorpusQuestion({ question, articles, history }) { /* … */ }
  async generateLearningGuide(article) { /* … */ }
  async generateProject(article) { /* … */ }
  async generateDailyBriefing(articles) { /* … */ }
  async generateWeeklyReport(articles) { /* … */ }
  async explainPaper(paper, mode) { /* … */ }
  async semanticSearch(query, candidates) { /* … */ }
}
```

Add a `case "my-provider":` to the switch in
[`src/lib/ai/index.ts`](src/lib/ai/index.ts) and set `AI_PROVIDER=my-provider`. No feature code
changes — every call site depends only on the interface.

---

## 11. Cost control

| Control | Implementation |
|---|---|
| Summaries generated once | Written back to `articles.ai_summary`; never regenerated |
| Guides, projects, briefings, paper explanations cached | `ai_cache`, keyed by kind + subject + **model** so switching models does not serve stale output |
| Daily brief | Generated at most once per calendar day |
| Weekly report | Generated at most once per ISO week |
| Context cap | `AI_MAX_CONTEXT_CHARS` per article, 900 chars per corpus article |
| Retrieval cap | 12 articles per corpus question |
| History cap | 6 turns, enforced on the server |
| Output cap | `AI_MAX_OUTPUT_TOKENS` |
| Rate limit | `AI_RATE_LIMIT_PER_HOUR` per user, fixed window |
| Command palette | Uses lexical search only — never the model, so typing costs nothing |
| Classification & scoring | Rule-based; zero AI cost per ingested article |

---

## 12. Security model

- **Authentication** — Supabase Auth. Credentials go from the browser straight to Supabase; no
  route in this app ever holds a password. `src/proxy.ts` refreshes the session cookie on
  navigation.
- **Authorization** — RLS on all 14 tables. User-scoped tables enforce `auth.uid() = user_id` on
  both read and write; `ai_messages` inherits ownership through its conversation.
- **Secrets** — `SUPABASE_SERVICE_ROLE_KEY` and `AI_API_KEY` are read only in `server-only`
  modules. Only the two `NEXT_PUBLIC_*` values reach the client bundle, and both are safe by design.
- **Prompt-injection surface** — the AI panel sends an article *id*, not text. The server loads the
  article, so a client cannot substitute prompt context.
- **Input validation** — every route handler parses with Zod, caps body size at 64 KB, caps
  free-text length, and clamps numeric ranges. Unknown category keys are dropped rather than
  rejected.
- **Error handling** — internal errors are logged server-side; clients receive short, safe messages.
  Upstream AI error bodies are never forwarded.
- **Rendered AI output** — `Markdownish` parses a small markdown subset into React elements. No
  `dangerouslySetInnerHTML` anywhere in the codebase, so model output cannot inject markup.
- **Rate limiting** — per-user hourly windows on all AI routes; ingestion is serialized with a
  process-level lock.

---

## 13. Verification

Verified on this build:

- `npm run build` — succeeds; 37 routes compiled.
- `npm run typecheck` — clean. (Runs with `--incremental false`: the cached build info silently
  served stale results twice during development, hiding real type errors.)
- `npm run lint` — clean (0 errors, 0 warnings).
- `npm run test:schema` — **65/65** against real Postgres 18 (PGlite, in-process): schema and all
  three migrations apply cleanly and are idempotent under re-application; the sign-up trigger
  provisions a profile and a 17-category interest profile; RLS isolates every user-scoped table
  from a second user and from anonymous callers; anon and authenticated cannot write corpus
  tables; grants reach every table; `search_articles()` and `bump_source_stats()` behave; the
  generated `search_vector` populates; a duplicate `url_hash` is rejected; deleting an event nulls
  `article.event_id` rather than cascading.
- `npm run test:auth` — **74/74** against the REAL hosted Supabase project. Creates two
  throwaway users, exercises them, and deletes them again (cleanup runs even on failure).
  Covers: the signup trigger provisioning a profile and a 17-category interest profile;
  valid sign-in issuing a JWT pair; wrong password and unknown email both returning the same
  "Invalid login credentials" so the response cannot be used to enumerate addresses; RLS
  isolation with genuine GoTrue-issued JWTs in both directions (A cannot read, insert as,
  update or delete B's rows, and vice versa); anonymous access to the six public corpus tables
  and denial on all seven private ones; refresh-token rotation producing a working token;
  forged JWTs rejected by PostgREST; the refresh token becoming invalid after sign-out; every
  protected route 307-redirecting over HTTP; and all six user-facing API routes returning 401
  with no credential in the body.
- `npm run test:affinity` — **26/26** on the personalization engine, with `now` injected so
  decay is asserted exactly rather than approximately: an interaction one half-life old is worth
  0.500 of a fresh one; recent interest beats a larger but stale pile; interactions outside the
  180-day window are ignored; deliberate actions outrank incidental ones; category affinity is
  computed with no articles at all (so purging a source cannot erase it); and a topic that is
  both a category and a technology tag is stored under both — the collision that made the first
  cut of the schema fail.
- `npm run test:store` — **20/20** on the DataStore contract: ingestion idempotency (dedupe keys
  on `url_hash`, not id), event assignment and the clearing of articles dropped by a re-cluster,
  scope of that clear, orphan-event pruning, AI summary survival across reclusters, and
  replace-not-merge semantics for the signals snapshot.
- `npm run test:x` — **47/47** against a mock X API: auth header, `since_id` cursor, expansions,
  metric parsing, t.co stripping, media, 429 → local cooldown without spending a request,
  normalization into an Article, cross-source clustering, verification states.
- `npm run test:ingest` — 32/37 enabled feeds online, 470 articles + 40 papers. Second pass adds 0
  (dedupe confirmed). All 17 categories populated, 0 untagged, 0 undated.
- **Event clustering** — 5 events from live feeds, e.g. a 5-item CONFIRMED cluster spanning
  Adafruit and Raspberry Pi (first-party) plus Electronics Weekly and CNX (news) on one story.
- **Signals** — 12 topics materialized with `computed_at` set, momentum differentiated across
  `×26.0` … `↑125%` rather than collapsing to a single clamped figure, ranked volume-first.
- **Topics projection** — 23 nodes upserted, 0 orphaned parents (so the self-referencing FK holds
  on Supabase).
- **Images** — lead image on the article page, thumbnails in feed rows; lazy-loaded,
  `no-referrer`, 0 broken, hidden below `sm`, and confirmed to self-remove on a simulated load
  failure.
- **X without credentials** — `/x` and the dashboard widget report `NOT CONFIGURED`; adding an
  account returns 503 naming the missing variable; ingestion continues; all pages 200.
- **Responsive** — no horizontal overflow at 375 px, 1280 px or 1512 px. Sidebar hides and bottom
  nav appears below `lg`; the article AI panel docks beside the article at `xl` and stacks below on
  mobile.

Reproduce with `npm run verify:feeds`, `npm run test:x`, `npm run test:ingest`, `npm run build`.

---

## 14. Known limitations

1. **Rate limiting is in-process.** On multi-instance hosting the effective limit is
   `limit × instances`. Move to Redis or Supabase for a hard global cap.
2. **Push notifications are architecture-only.** The service worker handles `push` and
   `notificationclick`, and category preferences are stored, but there is no VAPID key,
   subscription storage or delivery service — nothing is actually sent. Settings says so.
3. **Semantic search is LLM re-ranking, not embeddings.** No `pgvector` index. Good for a corpus of
   thousands; add embeddings before hundreds of thousands.
4. **Articles are feed excerpts.** Most publishers ship a summary, not full text. The reader labels
   this and links to the source; the AI is instructed to say when detail is missing rather than
   invent it.
5. **The in-process store is not durable.** Without Supabase, everything resets when the server
   restarts. It exists so a clean checkout works, not for production.
6. **Two feeds are disabled.** `all-about-circuits` and `control-engineering` return 403 to
   non-browser clients. They remain visible in SOURCE HEALTH with the reason.
7. **Trending momentum needs volume.** Signals compare a 7-day window against the previous one, so
   figures are noisy until a few weeks of history exist. Both counts are shown alongside, a topic
   with no prior window reads `NEW` rather than a fabricated percentage, and growth past +200% is
   rendered as a multiplier (`×6.0`) because percentages stop being readable at that scale.
   Momentum is capped for *ranking* purposes so a five-mention spike cannot outrank a
   forty-mention topic, while the displayed value stays true.
8. **Heuristic mode is honest, not equivalent.** Without `AI_API_KEY` the local engine does real
   extractive summarisation and knowledge-graph lookup, and declines to speculate about
   comparisons or limitations. It is labelled HEURISTIC everywhere.
9. **`generateStaticParams` on `/topics/[slug]`** pre-declares the 17 categories, but the route is
   dynamic because article data is per-request.
10. **X read volume is capped by your access tier, not by this app.** The monthly post-read
    allowance is the real constraint — the Free tier's is small enough that a watchlist of a dozen
    accounts will exhaust it quickly. The cooldown, `since_id` cursor and account rotation are
    tuned to stretch it, but a busy watchlist needs a paid tier. Check current tiers and caps at
    [docs.x.com](https://docs.x.com/x-api/getting-started/pricing) before sizing your watchlist.
11. **X thread retrieval only reaches the last 7 days.** Threads are assembled with the
    `conversation_id:` operator on recent search, which is the documented window. Older threads
    return whatever is still in range; the UI reports the count it actually retrieved rather than
    implying completeness.
12. **Reposts are skipped, replies are excluded.** A repost carries no new text of its own, and
    reply chains are noise in a feed; if the original author is on the watchlist their post is
    ingested from their own timeline anyway.
13. **Event clustering is lexical + link-based, not semantic.** It correlates on shared headline
    tokens, shared organisation tags and hard outbound links. That is deterministic and free, but
    it will miss two write-ups of the same event that share no vocabulary. Clusters need ≥2 items
    from ≥2 distinct sources, so genuinely single-source stories stay unclustered by design.
14. **X engagement metrics depend on your tier.** `impression_count` in particular is not returned
    for every app; the scorer treats missing metrics as zero rather than failing.
15. **Article images are not optimized.** They render as plain lazy `<img>` elements rather than
    through `next/image`. Feed artwork comes from ~25 publisher hosts and the set changes whenever
    a source is added, so the alternatives were a permanently stale `remotePatterns` allowlist or a
    wildcard one — and a wildcard turns the image optimizer into an open proxy that will fetch any
    URL on request. The trade is no server-side resizing. Images are lazy-loaded, sent with
    `referrer-policy: no-referrer`, hidden below the `sm` breakpoint to protect mobile density, and
    remove themselves if the host blocks hotlinking.
16. **Verification is script-based, not a unit-test suite.** `test:schema`, `test:store`,
    `test:x` and `test:ingest` cover the database, the store contract, the X path and the live
    pipeline end to end, but there is no component-level test runner and no UI tests.
17. **The database is verified against PGlite, not a hosted project.** PGlite is real Postgres,
    and the `auth` schema, `auth.uid()` and the anon/authenticated/service_role roles are shimmed
    to match upstream — but a hosted Supabase project also layers on PostgREST, GoTrue and its own
    default privileges. The schema, migrations, policies and triggers are proven; the hosted
    integration itself is not exercised until you point the app at a project.
18. **`article_tags` is written but not yet read.** It exists for tag co-occurrence queries; the
    trending calculation currently derives from `articles.tags` directly.
19. **`ai_cache` rows are never garbage-collected.** `expires_at` is honoured on read, so stale
    entries are never served, but expired rows are not deleted. Bounded in practice (one row per
    article per generation kind per model), not unbounded.
20. **Purging a source cascades to its articles, and saved rows cascade with them.** Removing a
    source therefore drops anything a user had saved from it. This is deliberate — a saved item
    pointing at a deleted article would be worse — but it is a real consequence of removing a
    source rather than disabling it.
