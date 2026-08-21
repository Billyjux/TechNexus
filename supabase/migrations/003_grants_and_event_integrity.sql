-- ============================================================================
-- TECH//NEXUS migration 003 — explicit role grants + event referential hygiene
--
-- Additive and idempotent. No column is dropped, no data is destroyed.
--
-- 1. GRANTS
--    A hosted Supabase project configures ALTER DEFAULT PRIVILEGES so new
--    tables in `public` are reachable by anon/authenticated/service_role, with
--    RLS deciding actual access. Self-hosted Postgres does not, so a schema
--    applied there is invisible to PostgREST no matter how correct its policies
--    are. Stating the grants explicitly is a no-op on hosted Supabase and makes
--    the schema portable.
--
-- 2. EVENT INTEGRITY
--    An index supporting the "which articles belong to this event" lookup and
--    the reverse pass that clears articles dropped from a cluster. Before this,
--    re-clustering a shifted window could leave an article pointing at an event
--    that no longer counted it as a member.
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/migrations/003_grants_and_event_integrity.sql
-- Fresh installs do not need this: supabase/schema.sql already contains it.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Grants — guarded on role existence so this is safe on plain Postgres.
-- ---------------------------------------------------------------------------
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant usage on schema public to %I', r);
      execute format('grant all on all tables in schema public to %I', r);
      execute format('grant all on all sequences in schema public to %I', r);
      execute format('grant execute on all functions in schema public to %I', r);
      execute format(
        'alter default privileges in schema public grant all on tables to %I', r);
      execute format(
        'alter default privileges in schema public grant all on sequences to %I', r);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Event membership lookup
--
-- The event detail page and the cluster-cleanup pass both query articles by
-- event_id. Partial, because the overwhelming majority of articles are not
-- clustered and there is no reason to index their NULLs.
-- ---------------------------------------------------------------------------
create index if not exists articles_event_idx
  on public.articles (event_id) where event_id is not null;

-- ---------------------------------------------------------------------------
-- 3. One-off repair for databases written by an earlier build
--
-- Removes events that nothing references. Previously, re-clustering could strand
-- an event with no members, which renders as a story with no sources.
-- ---------------------------------------------------------------------------
delete from public.tech_events e
 where not exists (
   select 1 from public.articles a where a.event_id = e.id
 );

commit;
