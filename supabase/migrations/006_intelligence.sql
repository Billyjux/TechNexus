-- ============================================================================
-- TECH//NEXUS migration 006 — technology intelligence
--
-- Additive and idempotent. No column is dropped, no row is deleted, and no new
-- table is created: everything the intelligence page needs is already recorded
-- in `articles` and `article_tags`. What was missing was a way to aggregate it.
--
-- 1. technology_signals gains two window totals
--    `count` alone cannot distinguish a topic growing from the whole corpus
--    growing. On a feed that is still backfilling, that difference is the whole
--    story: most of the corpus is a few days old, so every topic shows enormous
--    raw momentum while topics whose coverage is actually collapsing still read
--    as flat. Recording the denominators makes share of voice derivable.
--
--    Nullable on purpose. A snapshot written before this migration has no
--    totals, and that must read as "unmeasurable" rather than as zero — the
--    same reasoning that put `prior_count` on this table.
--
-- 2. Three read-only aggregation functions
--    PostgREST cannot GROUP BY, and pulling every article_tags row into Node to
--    aggregate would move a growing table over the wire on each page view.
--    These follow the existing `search_articles` / `bump_source_stats` pattern:
--    plain SQL, STABLE, security invoker so RLS still applies.
--
--    All three read only world-readable corpus tables, so they are safe for
--    anon and authenticated alike. None of them accepts a topic name as text
--    that is interpolated anywhere — arguments are bound parameters only.
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/migrations/006_intelligence.sql
-- Fresh installs do not need this: supabase/schema.sql already contains it.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Window totals for share of voice
-- ---------------------------------------------------------------------------
alter table public.technology_signals
  add column if not exists window_total integer;

alter table public.technology_signals
  add column if not exists prior_window_total integer;

-- ---------------------------------------------------------------------------
-- 2a. topic_velocity — per-bucket mention counts for a tag over time
--
-- The time series the corpus can already answer for. `articles.published_at`
-- plus `article_tags` reconstruct the full history for as long as articles are
-- retained, so no snapshot table is needed to know how a topic moved.
--
-- Returns one row per bucket per tag, including the bucket's overall article
-- total so the caller can compute share without a second round trip.
-- ---------------------------------------------------------------------------
create or replace function public.topic_velocity(
  p_days integer default 21,
  p_bucket text default 'day',
  p_limit_tags integer default 12
)
returns table (
  bucket_start  timestamptz,
  tag           text,
  mentions      bigint,
  bucket_total  bigint
)
language sql
stable
as $$
  with bounds as (
    select now() - (greatest(1, least(p_days, 365)) || ' days')::interval as since,
           case when p_bucket = 'week' then 'week' else 'day' end as unit
  ),
  scoped as (
    select a.id,
           date_trunc((select unit from bounds), a.published_at) as bucket_start
      from public.articles a, bounds
     where a.published_at >= bounds.since
  ),
  totals as (
    select bucket_start, count(*) as bucket_total
      from scoped
     group by bucket_start
  ),
  -- Rank tags by total volume in the period so the series covers the topics
  -- worth charting rather than the long tail of one-offs.
  top_tags as (
    select t.tag
      from public.article_tags t
      join scoped s on s.id = t.article_id
     group by t.tag
     order by count(*) desc
     limit greatest(1, least(p_limit_tags, 60))
  )
  select s.bucket_start,
         t.tag,
         count(*)::bigint as mentions,
         max(tot.bucket_total)::bigint as bucket_total
    from public.article_tags t
    join scoped s on s.id = t.article_id
    join top_tags tt on tt.tag = t.tag
    join totals tot on tot.bucket_start = s.bucket_start
   group by s.bucket_start, t.tag
   order by s.bucket_start, mentions desc;
$$;

-- ---------------------------------------------------------------------------
-- 2b. tag_cooccurrence — which technologies appear together
--
-- `a.tag < b.tag` yields each unordered pair once. This is the relationship
-- graph the intelligence page draws, and it needs no edge table: the edges are
-- already implied by shared articles.
--
-- `sample_article_ids` is returned with every edge so a relationship is always
-- traceable to the articles that produced it.
-- ---------------------------------------------------------------------------
create or replace function public.tag_cooccurrence(
  p_since timestamptz default null,
  p_min_n integer default 3,
  p_limit integer default 40
)
returns table (
  tag_a              text,
  tag_b              text,
  pair_count         bigint,
  sample_article_ids text[]
)
language sql
stable
as $$
  select a.tag as tag_a,
         b.tag as tag_b,
         count(*)::bigint as pair_count,
         (array_agg(ar.id order by ar.importance_score desc))[1:5] as sample_article_ids
    from public.article_tags a
    join public.article_tags b
      on b.article_id = a.article_id and a.tag < b.tag
    join public.articles ar on ar.id = a.article_id
   where p_since is null or ar.published_at >= p_since
   group by a.tag, b.tag
  having count(*) >= greatest(1, p_min_n)
   order by pair_count desc, tag_a
   limit greatest(1, least(p_limit, 200));
$$;

-- ---------------------------------------------------------------------------
-- 2c. tag_first_seen — when each technology first and last appeared
--
-- Emergence, measured rather than guessed. A tag whose first article is recent
-- is genuinely new *to this corpus*, which is a weaker claim than "new to the
-- world" and is the only one the data supports. The caller states the window so
-- the distinction stays visible.
-- ---------------------------------------------------------------------------
create or replace function public.tag_first_seen()
returns table (
  tag                text,
  first_seen_at      timestamptz,
  last_seen_at       timestamptz,
  total_mentions     bigint,
  sample_article_ids text[]
)
language sql
stable
as $$
  select t.tag,
         min(a.published_at) as first_seen_at,
         max(a.published_at) as last_seen_at,
         count(*)::bigint as total_mentions,
         (array_agg(a.id order by a.published_at desc))[1:5] as sample_article_ids
    from public.article_tags t
    join public.articles a on a.id = t.article_id
   group by t.tag
   order by first_seen_at desc;
$$;

-- ---------------------------------------------------------------------------
-- Grants. Migration 003 established that this project states privileges
-- explicitly rather than relying on Supabase's implicit defaults, so a
-- self-hosted database behaves the same way.
-- ---------------------------------------------------------------------------
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant execute on function public.topic_velocity(integer, text, integer) to %I', r);
      execute format('grant execute on function public.tag_cooccurrence(timestamptz, integer, integer) to %I', r);
      execute format('grant execute on function public.tag_first_seen() to %I', r);
    end if;
  end loop;
end $$;

commit;
