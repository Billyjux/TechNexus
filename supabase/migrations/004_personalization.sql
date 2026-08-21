-- ============================================================================
-- TECH//NEXUS migration 004 — personalization engine
--
-- Additive and idempotent. No column is dropped and no row is deleted.
--
-- 1. reading_history stops losing signal
--    article_id was NOT NULL with ON DELETE CASCADE, so removing a source (which
--    cascades to its articles) silently erased the interaction history derived
--    from it — exactly the data the affinity model is built on. It becomes
--    nullable with ON DELETE SET NULL: the article reference goes, the fact that
--    you engaged with that category on that date stays.
--
-- 2. reading_history can describe non-article interactions
--    Opening a topic, opening a paper and running a search are all interest
--    signals with no article behind them. `subject` carries their identifier.
--
--    Deliberately NOT stored: raw search text. The affinity model only needs the
--    technology categories a query matched, and those are what get recorded.
--    Keeping the query string itself would be personal profiling the feature
--    does not require.
--
-- 3. user_topic_affinity
--    A materialized per-user score over categories and technology tags, so the
--    profile can be displayed without rescanning history on every render.
--    Owner-only RLS: it is the most personal table in the schema.
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/migrations/004_personalization.sql
-- Fresh installs do not need this: supabase/schema.sql already contains it.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Enum values must be added outside a transaction block (and outside a
-- PL/pgSQL block with an EXCEPTION clause, which opens a subtransaction).
-- IF NOT EXISTS already makes these idempotent.
-- ---------------------------------------------------------------------------
alter type reading_event add value if not exists 'topic';
alter type reading_event add value if not exists 'search';
alter type reading_event add value if not exists 'paper';

begin;

-- ---------------------------------------------------------------------------
-- 1 + 2. reading_history
-- ---------------------------------------------------------------------------
alter table public.reading_history alter column article_id drop not null;
alter table public.reading_history add column if not exists subject text;

-- Swap CASCADE for SET NULL. The constraint name is looked up rather than
-- assumed, since it may differ on a database created by an older build.
do $$
declare fk_name text;
begin
  select con.conname into fk_name
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
   where nsp.nspname = 'public'
     and rel.relname = 'reading_history'
     and con.contype = 'f'
     and pg_get_constraintdef(con.oid) like '%articles%';

  if fk_name is not null then
    execute format('alter table public.reading_history drop constraint %I', fk_name);
  end if;

  alter table public.reading_history
    add constraint reading_history_article_id_fkey
    foreign key (article_id) references public.articles (id) on delete set null;
exception
  when duplicate_object then null;
end $$;

-- Affinity reads history by user and recency; this is the access path.
create index if not exists reading_event_idx
  on public.reading_history (user_id, event, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. user_topic_affinity
-- ---------------------------------------------------------------------------
create table if not exists public.user_topic_affinity (
  user_id             uuid not null references auth.users (id) on delete cascade,
  -- A CategoryId ("ROBOTICS") or a technology tag ("STM32").
  topic               text not null,
  -- 'category' | 'tag'
  kind                text not null default 'category',
  -- 0-100, normalized within its kind for display.
  score               real not null default 0,
  -- Decayed sum before normalization; kept so scores stay comparable over time.
  weight              real not null default 0,
  interactions        integer not null default 0,
  last_interaction_at timestamptz,
  updated_at          timestamptz not null default now(),
  -- `kind` is part of the key: a topic can legitimately be both a category and
  -- a technology tag ("AI", "RESEARCH"), and those are two separate
  -- measurements. Keying on (user_id, topic) alone made a single upsert batch
  -- collide with itself.
  primary key (user_id, kind, topic)
);

-- Self-heal a database created by the first cut of this migration, which keyed
-- on (user_id, topic) and could not store a topic under both kinds.
do $$
declare pk_cols text;
begin
  select string_agg(a.attname, ',' order by array_position(con.conkey, a.attnum))
    into pk_cols
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute a on a.attrelid = rel.oid and a.attnum = any(con.conkey)
   where nsp.nspname = 'public'
     and rel.relname = 'user_topic_affinity'
     and con.contype = 'p';

  if pk_cols = 'user_id,topic' then
    alter table public.user_topic_affinity drop constraint user_topic_affinity_pkey;
    alter table public.user_topic_affinity
      add constraint user_topic_affinity_pkey primary key (user_id, kind, topic);
  end if;
end $$;

create index if not exists affinity_user_score_idx
  on public.user_topic_affinity (user_id, kind, score desc);

alter table public.user_topic_affinity enable row level security;

drop policy if exists "user_topic_affinity_owner_all" on public.user_topic_affinity;
create policy "user_topic_affinity_owner_all" on public.user_topic_affinity
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- New table needs the same grants as the rest of public.
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant all on public.user_topic_affinity to %I', r);
    end if;
  end loop;
end $$;

commit;
