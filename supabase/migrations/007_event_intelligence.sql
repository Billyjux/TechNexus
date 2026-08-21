-- ============================================================================
-- TECH//NEXUS migration 007 — event intelligence aggregation
--
-- Additive and idempotent. No table is created, no column is added, no row is
-- deleted. `tech_events` plus `articles.event_id` already hold everything the
-- event intelligence surface needs; what was missing was a way to read it
-- without one query per event.
--
-- event_intelligence(p_since)
--   One row per event with the member-derived figures the index page shows:
--   how many articles, how many distinct feeds, how many distinct source types,
--   the publication span, and how many members arrived in the corpus at or
--   after p_since.
--
--   Without it the events index is an N+1: fetch N events, then fetch each
--   event's members to count sources and detect new arrivals. PostgREST cannot
--   GROUP BY, so this is the same reasoning that justified migration 006's
--   aggregation functions.
--
--   `new_members_since` counts arrivals by `articles.created_at`. That column
--   records when an item entered the corpus, which is the only "when did we
--   learn this" the schema has. It is reported alongside
--   `ingestion_generations` so a caller can tell a genuine development from a
--   backfill: an event whose members all landed in one run cannot evidence
--   change, however the cutoff is chosen, and the application refuses to claim
--   otherwise.
--
-- Read-only, STABLE, security invoker. It touches only `tech_events` and
-- `articles`, both world-readable, so anon may call it.
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/migrations/007_event_intelligence.sql
-- Fresh installs do not need this: supabase/schema.sql already contains it.
-- ============================================================================

begin;

create or replace function public.event_intelligence(
  p_since timestamptz default null
)
returns table (
  event_id              text,
  member_count          bigint,
  distinct_sources      bigint,
  distinct_source_types bigint,
  source_types          text[],
  first_published_at    timestamptz,
  last_published_at     timestamptz,
  first_ingested_at     timestamptz,
  last_ingested_at      timestamptz,
  new_members_since     bigint,
  -- Distinct five-minute buckets of `created_at`. 1 means every member arrived
  -- in a single ingestion run, so no change can be evidenced from this data.
  ingestion_generations bigint,
  top_article_id        text,
  top_article_score     integer
)
language sql
stable
as $$
  select e.id as event_id,
         count(a.id)::bigint                            as member_count,
         count(distinct a.source_id)::bigint            as distinct_sources,
         count(distinct a.source_type)::bigint          as distinct_source_types,
         array_agg(distinct a.source_type::text)        as source_types,
         min(a.published_at)                            as first_published_at,
         max(a.published_at)                            as last_published_at,
         min(a.created_at)                              as first_ingested_at,
         max(a.created_at)                              as last_ingested_at,
         count(a.id) filter (
           where p_since is not null and a.created_at >= p_since
         )::bigint                                      as new_members_since,
         count(distinct floor(extract(epoch from a.created_at) / 300))::bigint
                                                        as ingestion_generations,
         (array_agg(a.id order by a.importance_score desc, a.id))[1]
                                                        as top_article_id,
         max(a.importance_score)                        as top_article_score
    from public.tech_events e
    join public.articles a on a.event_id = e.id
   group by e.id;
$$;

-- Migration 003 established that this project states privileges explicitly
-- rather than relying on Supabase's implicit defaults.
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant execute on function public.event_intelligence(timestamptz) to %I', r);
    end if;
  end loop;
end $$;

commit;
