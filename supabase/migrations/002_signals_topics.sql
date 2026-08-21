-- ============================================================================
-- TECH//NEXUS migration 002 — materialized signals + topics projection
--
-- Purely additive and idempotent. Brings two tables that the schema always
-- declared but nothing wrote into actual use:
--
--   technology_signals  now written once per ingestion run instead of being
--                       recomputed on every dashboard request
--   topics              now holds a projection of the curated knowledge graph
--                       in src/lib/knowledge/graph.ts, which stays the source
--                       of truth and is re-upserted on every run
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/migrations/002_signals_topics.sql
-- Fresh installs do not need this: supabase/schema.sql already contains it.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- technology_signals — distinguish "new" from "unchanged"
--
-- Without prior_count, a topic with no mentions in the preceding window was
-- reported as a synthetic percentage. On a young corpus that made almost every
-- row read "+99%", which measured nothing. Storing the prior window's count
-- lets the UI say NEW instead of inventing a ratio.
-- ---------------------------------------------------------------------------
alter table public.technology_signals
  add column if not exists prior_count integer not null default 0;

-- Pruning stale topics keys off this column, so it must always be populated.
alter table public.technology_signals
  alter column computed_at set default now();

create index if not exists technology_signals_count_idx
  on public.technology_signals (count desc);

-- ---------------------------------------------------------------------------
-- topics — no shape change, but make sure the table exists on installs that
-- predate it, since the ingestion run now upserts into it every pass.
-- ---------------------------------------------------------------------------
create table if not exists public.topics (
  id          text primary key,
  label       text not null,
  category    text not null,
  parent_id   text references public.topics (id) on delete set null,
  description text,
  keywords    text[] not null default '{}'
);

create index if not exists topics_parent_idx on public.topics (parent_id);

alter table public.topics             enable row level security;
alter table public.technology_signals enable row level security;

-- Both join the world-readable corpus tables; only the service role writes them.
drop policy if exists "topics_read_all" on public.topics;
create policy "topics_read_all" on public.topics for select using (true);

drop policy if exists "technology_signals_read_all" on public.technology_signals;
create policy "technology_signals_read_all" on public.technology_signals
  for select using (true);

commit;
