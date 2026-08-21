-- ============================================================================
-- TECH//NEXUS migration 001 — X integration + event clustering
--
-- Purely additive: no column is dropped, no column changes meaning, and every
-- statement is idempotent. Existing rows keep working — pre-existing sources
-- and articles default to source_type = 'RSS' and are then reclassified by the
-- statements at the end.
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/migrations/001_x_integration.sql
-- Fresh installs do not need this: supabase/schema.sql already contains it all.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Enums
--
-- ALTER TYPE ... ADD VALUE must run OUTSIDE a transaction block and outside a
-- PL/pgSQL block carrying an EXCEPTION clause (which opens a subtransaction),
-- so these two statements come first, on their own. IF NOT EXISTS already makes
-- them idempotent, so no wrapper is needed.
-- ---------------------------------------------------------------------------
alter type source_status add value if not exists 'RATE_LIMITED';
alter type source_status add value if not exists 'NOT_CONFIGURED';

begin;

do $$ begin
  create type source_type as enum ('RSS', 'WEBSITE', 'X', 'ARXIV', 'API');
exception when duplicate_object then null; end $$;

do $$ begin
  create type event_verification as enum ('EARLY_SIGNAL', 'CORROBORATED', 'CONFIRMED');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 2. sources — X account columns
-- ---------------------------------------------------------------------------
alter table public.sources
  add column if not exists source_type    source_type not null default 'RSS',
  add column if not exists priority       boolean     not null default false,
  add column if not exists x_user_id      text,
  add column if not exists x_username     text,
  add column if not exists x_display_name text,
  add column if not exists x_profile_url  text,
  add column if not exists x_verified     boolean;

-- X accounts have no RSS endpoint.
alter table public.sources alter column rss_url drop not null;

do $$ begin
  alter table public.sources add constraint sources_x_user_id_key unique (x_user_id);
exception when duplicate_table or duplicate_object then null; end $$;

create index if not exists sources_type_idx on public.sources (source_type, enabled);
create unique index if not exists sources_x_username_idx
  on public.sources (lower(x_username)) where x_username is not null;

-- ---------------------------------------------------------------------------
-- 3. tech_events — cross-source story clusters
-- ---------------------------------------------------------------------------
create table if not exists public.tech_events (
  id               text primary key,
  title            text not null,
  summary          text,
  category         text not null,
  tags             text[] not null default '{}',
  first_seen_at    timestamptz not null,
  last_update_at   timestamptz not null,
  member_count     integer not null default 0,
  source_types     text[] not null default '{}',
  verification     event_verification not null default 'EARLY_SIGNAL',
  importance_score integer not null default 50,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists tech_events_updated_idx    on public.tech_events (last_update_at desc);
create index if not exists tech_events_importance_idx on public.tech_events (importance_score desc);

-- ---------------------------------------------------------------------------
-- 4. articles — source type, X payload, event link
-- ---------------------------------------------------------------------------
alter table public.articles
  add column if not exists source_type source_type not null default 'RSS',
  add column if not exists metadata    jsonb       not null default '{}'::jsonb,
  add column if not exists event_id    text;

do $$ begin
  alter table public.articles
    add constraint articles_event_fk
    foreign key (event_id) references public.tech_events (id) on delete set null;
exception when duplicate_object then null; end $$;

create index if not exists articles_type_idx  on public.articles (source_type, published_at desc);
create index if not exists articles_event_idx on public.articles (event_id) where event_id is not null;

-- ---------------------------------------------------------------------------
-- 5. RLS — tech_events joins the world-readable corpus tables
-- ---------------------------------------------------------------------------
alter table public.tech_events enable row level security;

drop policy if exists "tech_events_read_all" on public.tech_events;
create policy "tech_events_read_all" on public.tech_events for select using (true);

drop trigger if exists tech_events_touch on public.tech_events;
create trigger tech_events_touch before update on public.tech_events
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Backfill — classify the sources that existed before this migration
--
-- Everything defaulted to 'RSS' above; these two statements promote arXiv feeds
-- and first-party vendor/lab blogs so the [ARXIV] and [COMPANY] indicators and
-- the event-verification rules work on historical rows too.
-- ---------------------------------------------------------------------------
update public.sources
   set source_type = 'ARXIV'
 where id like 'arxiv-%' and source_type = 'RSS';

update public.sources
   set source_type = 'WEBSITE'
 where source_type = 'RSS'
   and id in (
     'nvidia-blog', 'nvidia-developer', 'arduino-blog', 'st-blog', 'arm-newsroom',
     'raspberrypi', 'adafruit', 'zephyr-project', 'openai-news', 'google-research',
     'berkeley-bair', 'mit-news-robotics', 'mit-news-ee', 'ros-discourse'
   );

-- Propagate the source's type onto its existing articles.
update public.articles a
   set source_type = s.source_type
  from public.sources s
 where a.source_id = s.id
   and a.source_type is distinct from s.source_type;

commit;
