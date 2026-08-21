/**
 * Minimal local stand-in for the parts of a Supabase project that
 * `supabase/schema.sql` depends on but Postgres does not provide by itself.
 *
 * This exists so the schema and its RLS policies can be executed and tested
 * against real Postgres (via PGlite) with no cloud project and no credentials.
 * It mirrors upstream Supabase behaviour closely enough for the policies to be
 * meaningful:
 *
 *   auth.users              the table `profiles` and every user-scoped table
 *                           references, and that `handle_new_user` triggers on
 *   auth.uid()              reads the JWT subject from the request GUC, exactly
 *                           as Supabase defines it
 *   anon / authenticated /  the three roles PostgREST switches into; RLS is only
 *   service_role            meaningful when the session is NOT a superuser
 *
 * Anything not needed by the schema is deliberately absent — this is a test
 * fixture, not a Supabase reimplementation.
 */
export const SUPABASE_SHIM_SQL = `
create schema if not exists auth;

-- Roles PostgREST assumes. NOLOGIN: nothing here ever authenticates for real.
do $$ begin create role anon nologin noinherit; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin noinherit; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin noinherit bypassrls; exception when duplicate_object then null; end $$;

create table if not exists auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now()
);

-- Upstream definition: the subject claim of the request's JWT, or NULL when
-- unauthenticated. Returning NULL is what makes every "auth.uid() = user_id"
-- policy deny anonymous access.
create or replace function auth.uid() returns uuid
language sql stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant select on auth.users to authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
`;

/**
 * Grants matching Supabase's default privileges for the public schema.
 *
 * Supabase configures ALTER DEFAULT PRIVILEGES so every new table in `public`
 * is granted to these roles automatically; plain Postgres does not. Applied
 * after the schema so the roles can reach the tables and RLS — rather than a
 * missing GRANT — is what decides access.
 */
export const SUPABASE_GRANTS_SQL = `
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant all on all functions in schema public to anon, authenticated, service_role;
`;

/**
 * Switches the session to a signed-in user, the way PostgREST does per request.
 *
 * `SET ROLE`, not `SET LOCAL ROLE`: SET LOCAL only lasts for the enclosing
 * transaction and is silently a no-op outside one, which would leave the
 * session as the superuser — and a superuser bypasses RLS entirely, so every
 * isolation assertion would pass vacuously.
 */
export function asUser(userId: string): string {
  return `
    reset role;
    select set_config('request.jwt.claim.sub', '${userId}', false);
    set role authenticated;
  `;
}

/** Switches the session to an unauthenticated visitor. */
export const AS_ANON = `
  reset role;
  select set_config('request.jwt.claim.sub', '', false);
  set role anon;
`;

/** Returns to the owning superuser role (the ingestion engine's equivalent). */
export const AS_SERVICE = `
  reset role;
  select set_config('request.jwt.claim.sub', '', false);
`;
