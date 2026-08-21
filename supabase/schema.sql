-- ============================================================================
-- TECH//NEXUS — Supabase schema
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/schema.sql
-- or paste into the Supabase SQL editor.
--
-- Design notes:
--  * `sources`, `articles` and `research_papers` are shared corpus tables:
--    world-readable, writable only by the service role (the ingestion engine).
--  * Everything keyed by user_id is private and protected by RLS so a user can
--    only ever touch their own rows.
--  * Column names match src/lib/types.ts 1:1 so the repository needs no mapper.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type source_status as enum
    ('ONLINE', 'DEGRADED', 'OFFLINE', 'IDLE', 'RATE_LIMITED', 'NOT_CONFIGURED');
exception when duplicate_object then null; end $$;

-- How a source is fetched, and how its items are labelled in the feed.
do $$ begin
  create type source_type as enum ('RSS', 'WEBSITE', 'X', 'ARXIV', 'API');
exception when duplicate_object then null; end $$;

-- How much independent corroboration an event cluster has.
do $$ begin
  create type event_verification as enum ('EARLY_SIGNAL', 'CORROBORATED', 'CONFIRMED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type project_difficulty as enum ('BEGINNER', 'INTERMEDIATE', 'ADVANCED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type project_status as enum ('IDEA', 'PLANNED', 'BUILDING', 'DONE', 'PARKED');
exception when duplicate_object then null; end $$;

-- read/ask/save/learn/project are article interactions; topic/search/paper are
-- the interest signals that have no article behind them.
do $$ begin
  create type reading_event as enum
    ('read', 'ask', 'save', 'learn', 'project', 'topic', 'search', 'paper');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- profiles — 1:1 with auth.users
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  display_name text,
  avatar_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- sources — RSS/Atom endpoints driving the ingestion engine
-- ---------------------------------------------------------------------------
-- A monitored X account is a source row with source_type = 'X'. That reuses the
-- health monitor, enable/disable, sync bookkeeping and the articles foreign key
-- instead of standing up a parallel registry.
create table if not exists public.sources (
  id            text primary key,
  name          text not null,
  url           text not null,
  rss_url       text,                       -- null for non-RSS source types
  source_type   source_type not null default 'RSS',
  category      text not null,
  logo          text not null default '',
  enabled       boolean not null default true,
  weight        real not null default 0.8,
  priority      boolean not null default false,
  status        source_status not null default 'IDLE',
  last_synced   timestamptz,
  last_error    text,
  article_count integer not null default 0,

  -- X-specific columns; null for every other source type. The spec's
  -- x_last_sync / x_enabled map onto last_synced / enabled above.
  x_user_id      text unique,               -- durable numeric id from the X API
  x_username     text,
  x_display_name text,
  x_profile_url  text,
  x_verified     boolean,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists sources_enabled_idx  on public.sources (enabled);
create index if not exists sources_category_idx on public.sources (category);
create index if not exists sources_type_idx     on public.sources (source_type, enabled);
create unique index if not exists sources_x_username_idx
  on public.sources (lower(x_username)) where x_username is not null;

-- ---------------------------------------------------------------------------
-- articles — normalized corpus
-- ---------------------------------------------------------------------------
create table if not exists public.articles (
  id               text primary key,
  title            text not null,
  url              text not null,
  url_hash         text not null unique,      -- dedupe key (FNV-1a of canonical URL)
  source_id        text not null references public.sources (id) on delete cascade,
  source_name      text not null,
  author           text,
  published_at     timestamptz not null,
  description      text,
  content          text,
  image_url        text,
  category         text not null,
  tags             text[] not null default '{}',
  importance_score integer not null default 50,
  ai_summary       text,
  is_demo          boolean not null default false,
  -- Denormalized from the parent source so the feed can filter without a join.
  source_type      source_type not null default 'RSS',
  -- Type-specific payload; currently the X post envelope (author, metrics,
  -- media, outbound links). Keeps X posts in this table instead of a parallel one.
  metadata         jsonb not null default '{}'::jsonb,
  event_id         text,
  -- Generated tsvector keeps full-text search in the database rather than in app code.
  search_vector    tsvector generated always as (
                     setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
                     setweight(to_tsvector('english', coalesce(description, '')), 'B') ||
                     setweight(to_tsvector('english', coalesce(content, '')), 'C')
                   ) stored,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists articles_published_idx  on public.articles (published_at desc);
create index if not exists articles_category_idx   on public.articles (category, published_at desc);
create index if not exists articles_source_idx     on public.articles (source_id, published_at desc);
create index if not exists articles_importance_idx on public.articles (importance_score desc, published_at desc);
create index if not exists articles_tags_idx       on public.articles using gin (tags);
create index if not exists articles_search_idx     on public.articles using gin (search_vector);
create index if not exists articles_type_idx       on public.articles (source_type, published_at desc);
create index if not exists articles_event_idx      on public.articles (event_id) where event_id is not null;

-- ---------------------------------------------------------------------------
-- tech_events — cross-source story clusters (X + company + news + arXiv)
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

-- Declared after tech_events so the referenced table exists.
do $$ begin
  alter table public.articles
    add constraint articles_event_fk
    foreign key (event_id) references public.tech_events (id) on delete set null;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- article_tags — normalized tag index for trending/co-occurrence queries
-- ---------------------------------------------------------------------------
create table if not exists public.article_tags (
  article_id text not null references public.articles (id) on delete cascade,
  tag        text not null,
  primary key (article_id, tag)
);

create index if not exists article_tags_tag_idx on public.article_tags (tag);

-- ---------------------------------------------------------------------------
-- topics — curated technology nodes powering the TECHNOLOGY MAP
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

-- ---------------------------------------------------------------------------
-- research_papers — arXiv-derived records
-- ---------------------------------------------------------------------------
create table if not exists public.research_papers (
  id               text primary key,
  arxiv_id         text not null unique,
  title            text not null,
  authors          text[] not null default '{}',
  published_at     timestamptz not null,
  abstract         text not null default '',
  topics           text[] not null default '{}',
  url              text not null,
  pdf_url          text,
  ai_summary       text,
  primary_category text not null default 'cs.RO',
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now()
);

create index if not exists research_published_idx on public.research_papers (published_at desc);
create index if not exists research_category_idx  on public.research_papers (primary_category, published_at desc);

-- ---------------------------------------------------------------------------
-- saved_articles
-- ---------------------------------------------------------------------------
create table if not exists public.saved_articles (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  article_id text not null references public.articles (id) on delete cascade,
  folder     text not null default 'UNSORTED',
  note       text,
  created_at timestamptz not null default now(),
  unique (user_id, article_id)
);

create index if not exists saved_user_idx on public.saved_articles (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- reading_history — drives the personalized FOR YOU ranking
-- ---------------------------------------------------------------------------
create table if not exists public.reading_history (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  -- Nullable, and SET NULL rather than CASCADE: removing a source cascades to
  -- its articles, and cascading further would erase the interaction history the
  -- affinity model is built on. The article reference goes; the fact that you
  -- engaged with that category on that date stays.
  article_id text references public.articles (id) on delete set null,
  category   text not null,
  event      reading_event not null default 'read',
  -- Identifier for interactions with no article: a topic id, or a paper id.
  -- Raw search text is deliberately never stored — only the categories a query
  -- matched, which is all the affinity model needs.
  subject    text,
  created_at timestamptz not null default now()
);

create index if not exists reading_user_idx     on public.reading_history (user_id, created_at desc);
create index if not exists reading_category_idx on public.reading_history (user_id, category);
create index if not exists reading_event_idx    on public.reading_history (user_id, event, created_at desc);

-- ---------------------------------------------------------------------------
-- ai_conversations / ai_messages
-- ---------------------------------------------------------------------------
create table if not exists public.ai_conversations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  article_id text references public.articles (id) on delete cascade,  -- null = global assistant
  title      text not null default 'Untitled',
  created_at timestamptz not null default now()
);

create index if not exists ai_conv_user_idx    on public.ai_conversations (user_id, created_at desc);
create index if not exists ai_conv_article_idx on public.ai_conversations (user_id, article_id);

create table if not exists public.ai_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null,
  citations       text[] not null default '{}',
  tokens          integer not null default 0,
  created_at      timestamptz not null default now()
);

create index if not exists ai_msg_conv_idx on public.ai_messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- ai_cache — memoized generations, keyed by (kind, subject, model)
-- Prevents paying twice for the same summary / guide / briefing.
-- ---------------------------------------------------------------------------
create table if not exists public.ai_cache (
  key        text primary key,
  kind       text not null,
  payload    jsonb not null,
  model      text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz
);

create index if not exists ai_cache_kind_idx    on public.ai_cache (kind, created_at desc);
create index if not exists ai_cache_expires_idx on public.ai_cache (expires_at);

-- ---------------------------------------------------------------------------
-- projects — engineering projects generated from articles
-- ---------------------------------------------------------------------------
create table if not exists public.projects (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  title                text not null,
  summary              text not null default '',
  difficulty           project_difficulty not null default 'INTERMEDIATE',
  status               project_status not null default 'IDEA',
  components           text[] not null default '{}',
  skills               text[] not null default '{}',
  steps                text[] not null default '{}',
  estimated_cost       text,
  source_article_id    text references public.articles (id) on delete set null,
  source_article_title text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists projects_user_idx on public.projects (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- technology_signals — materialized trending snapshot
-- ---------------------------------------------------------------------------
create table if not exists public.technology_signals (
  topic              text primary key,
  count              integer not null default 0,
  momentum           real not null default 0,
  -- Mentions in the preceding window. 0 means momentum is unmeasurable rather
  -- than infinite; the UI renders that as NEW instead of a percentage.
  prior_count        integer not null default 0,
  category           text not null,
  sample_article_ids text[] not null default '{}',
  -- Denominators for share of voice: total articles in each window, across
  -- every topic. `count` alone cannot distinguish a topic growing from the
  -- whole corpus growing, and on a backfilling feed that is the whole story.
  -- Nullable because a snapshot written before these existed has no value for
  -- them, and that must read as unmeasurable rather than as zero.
  window_total       integer,
  prior_window_total integer,
  -- Rows are pruned by comparing this against the current run's timestamp, so
  -- topics that stop trending disappear instead of lingering at a stale count.
  computed_at        timestamptz not null default now()
);

create index if not exists technology_signals_count_idx
  on public.technology_signals (count desc);

-- ---------------------------------------------------------------------------
-- user_preferences — interest profile + notification opt-ins
-- ---------------------------------------------------------------------------
create table if not exists public.user_preferences (
  user_id                 uuid primary key references auth.users (id) on delete cascade,
  interests               jsonb not null default '{}'::jsonb,
  notification_categories text[] not null default '{}',
  daily_brief_enabled     boolean not null default true,
  weekly_report_enabled   boolean not null default true,
  display_name            text,
  updated_at              timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- user_topic_affinity — learned interest, materialized per user
--
-- Derived from reading_history with time decay, recomputed when an interaction
-- is recorded so the profile renders without rescanning history. The most
-- personal table here: owner-only, and it models technology interest only.
-- ---------------------------------------------------------------------------
create table if not exists public.user_topic_affinity (
  user_id             uuid not null references auth.users (id) on delete cascade,
  -- A CategoryId ("ROBOTICS") or a technology tag ("STM32").
  topic               text not null,
  kind                text not null default 'category',   -- 'category' | 'tag'
  score               real not null default 0,            -- 0-100, normalized within kind
  weight              real not null default 0,            -- decayed sum before normalization
  interactions        integer not null default 0,
  last_interaction_at timestamptz,
  -- Declared stance: 'followed' | 'muted' | null. The learned score above is
  -- observed behaviour; this is what the user said out loud. Both live in one
  -- row so the ranker reads a single record per topic.
  --
  -- A stance row is exempt from the affinity refresh's prune, so a topic may
  -- carry a stance with score 0 — a declaration is not evidence and is never
  -- scored as if it were.
  stance              text check (stance is null or stance in ('followed', 'muted')),
  updated_at          timestamptz not null default now(),
  -- `kind` is part of the key: a topic can legitimately be both a category and
  -- a technology tag ("AI", "RESEARCH"), and those are separate measurements.
  primary key (user_id, kind, topic)
);

create index if not exists affinity_user_score_idx
  on public.user_topic_affinity (user_id, kind, score desc);

-- Partial: stance rows are a small minority of the profile, and every read of
-- them is "the topics this user has declared something about".
create index if not exists affinity_user_stance_idx
  on public.user_topic_affinity (user_id, stance)
  where stance is not null;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles           enable row level security;
alter table public.sources            enable row level security;
alter table public.articles           enable row level security;
alter table public.article_tags       enable row level security;
alter table public.topics             enable row level security;
alter table public.research_papers    enable row level security;
alter table public.saved_articles     enable row level security;
alter table public.reading_history    enable row level security;
alter table public.ai_conversations   enable row level security;
alter table public.ai_messages        enable row level security;
alter table public.ai_cache           enable row level security;
alter table public.projects           enable row level security;
alter table public.technology_signals enable row level security;
alter table public.user_preferences   enable row level security;
alter table public.user_topic_affinity enable row level security;
alter table public.tech_events        enable row level security;

-- Shared corpus: readable by anyone (including anon), written only by the
-- service role. The service role bypasses RLS, so no write policy is declared.
do $$
declare t text;
begin
  foreach t in array array['sources','articles','article_tags','topics','research_papers','technology_signals','tech_events']
  loop
    execute format('drop policy if exists "%1$s_read_all" on public.%1$I', t);
    execute format('create policy "%1$s_read_all" on public.%1$I for select using (true)', t);
  end loop;
end $$;

-- ai_cache is read-only to clients; only the server (service role) writes it.
drop policy if exists "ai_cache_read_all" on public.ai_cache;
create policy "ai_cache_read_all" on public.ai_cache for select using (true);

-- Profiles: a user sees and edits only their own row.
drop policy if exists "profiles_self_select" on public.profiles;
create policy "profiles_self_select" on public.profiles
  for select using (auth.uid() = id);
drop policy if exists "profiles_self_upsert" on public.profiles;
create policy "profiles_self_upsert" on public.profiles
  for insert with check (auth.uid() = id);
drop policy if exists "profiles_self_update" on public.profiles;
create policy "profiles_self_update" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Per-user tables: full CRUD scoped to the owner.
do $$
declare t text;
begin
  foreach t in array array['saved_articles','reading_history','projects','ai_conversations','user_topic_affinity']
  loop
    execute format('drop policy if exists "%1$s_owner_all" on public.%1$I', t);
    execute format(
      'create policy "%1$s_owner_all" on public.%1$I for all
         using (auth.uid() = user_id) with check (auth.uid() = user_id)', t);
  end loop;
end $$;

drop policy if exists "user_preferences_owner_all" on public.user_preferences;
create policy "user_preferences_owner_all" on public.user_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Messages inherit ownership through their conversation.
drop policy if exists "ai_messages_owner_all" on public.ai_messages;
create policy "ai_messages_owner_all" on public.ai_messages
  for all
  using (exists (
    select 1 from public.ai_conversations c
    where c.id = conversation_id and c.user_id = auth.uid()))
  with check (exists (
    select 1 from public.ai_conversations c
    where c.id = conversation_id and c.user_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- Grants
--
-- A hosted Supabase project configures ALTER DEFAULT PRIVILEGES so every new
-- table in `public` is reachable by these roles automatically, and RLS above is
-- what actually decides access. Stating the grants explicitly costs nothing
-- there and makes the schema work unchanged on self-hosted Postgres, where the
-- default privileges are not configured and every table would otherwise be
-- invisible to PostgREST regardless of policy.
--
-- Guarded on role existence so this is a no-op on a plain Postgres used for
-- testing, where the Supabase roles may not have been created.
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
      -- Cover tables added by later migrations too.
      execute format(
        'alter default privileges in schema public grant all on tables to %I', r);
      execute format(
        'alter default privileges in schema public grant all on sequences to %I', r);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','sources','articles','projects','tech_events']
  loop
    execute format('drop trigger if exists %1$s_touch on public.%1$I', t);
    execute format(
      'create trigger %1$s_touch before update on public.%1$I
       for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- Provision a profile + default preferences whenever a user signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, split_part(coalesce(new.email, 'operator'), '@', 1))
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id, interests)
  values (new.id, '{
    "ROBOTICS": 10, "PHYSICAL_AI": 9, "EMBEDDED": 9, "MICROCONTROLLERS": 9,
    "AI": 8, "CONTROL_SYSTEMS": 8, "ELECTRONICS": 7, "COMPUTER_VISION": 7,
    "SEMICONDUCTORS": 6, "SENSORS": 6, "OPEN_SOURCE": 6, "RESEARCH": 6,
    "AUTOMATION": 5, "FPGA": 5, "ENGINEERING": 4, "IOT": 3, "INDUSTRIAL": 3
  }'::jsonb)
  on conflict (user_id) do nothing;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Full-text search RPC (used by the repository's searchArticles)
-- ---------------------------------------------------------------------------
create or replace function public.search_articles(q text, max_rows integer default 40)
returns setof public.articles
language sql stable as $$
  select *
  from public.articles
  where search_vector @@ websearch_to_tsquery('english', q)
  order by ts_rank(search_vector, websearch_to_tsquery('english', q)) desc,
           published_at desc
  limit greatest(1, least(max_rows, 200));
$$;

-- ---------------------------------------------------------------------------
-- Technology intelligence aggregation RPCs
--
-- PostgREST cannot GROUP BY, and shipping every article_tags row to the client
-- to aggregate would move a growing table over the wire per page view. These
-- are plain SQL, STABLE, security invoker, reading only world-readable corpus
-- tables. No intelligence table exists because none is needed: `articles` and
-- `article_tags` already carry the history these derive.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Event intelligence aggregation RPC
--
-- One row per event with its member-derived figures, so the events index does
-- not have to issue a query per event to count sources or detect new arrivals.
-- Derived entirely from `tech_events` + `articles`; there is no event
-- intelligence table because none is needed.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Search: paper full-text + entity profiles
--
-- `research_papers` gets the same weighted tsvector treatment `articles` has.
-- `entity_profile` returns everything already known about one tag from
-- article_tags + articles + tech_events; there is no entity table because none
-- is needed. It deliberately does not classify a tag as organisation or
-- technology — tagKind() is the single registry for that.
-- ---------------------------------------------------------------------------
create or replace function public.tn_text_array_tsvector(a text[])
returns tsvector
language sql
immutable
as $$
  select to_tsvector('english', coalesce(array_to_string(a, ' '), ''));
$$;

-- ---------------------------------------------------------------------------
-- 1b. research_papers.search_vector
--
-- Weighting mirrors `articles`: the title carries the topic, the abstract
-- elaborates, and the rest is corroborating detail. `arxiv_id` sits at A so
-- pasting an identifier finds the paper directly.
-- ---------------------------------------------------------------------------
alter table public.research_papers
  add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(arxiv_id, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(abstract, '')), 'B') ||
    setweight(public.tn_text_array_tsvector(authors), 'C') ||
    setweight(public.tn_text_array_tsvector(topics), 'D')
  ) stored;

create index if not exists research_search_idx
  on public.research_papers using gin (search_vector);

-- ---------------------------------------------------------------------------
-- 1c. search_papers — the paper twin of search_articles
--
-- Same shape, same clamping, same ordering rule, so the two behave alike.
-- ---------------------------------------------------------------------------
create or replace function public.search_papers(q text, max_rows integer default 40)
returns setof public.research_papers
language sql
stable
as $$
  select *
  from public.research_papers
  where search_vector @@ websearch_to_tsquery('english', q)
  order by ts_rank(search_vector, websearch_to_tsquery('english', q)) desc,
           published_at desc
  limit greatest(1, least(max_rows, 200));
$$;

-- ---------------------------------------------------------------------------
-- 2. entity_profile — everything known about one tag
-- ---------------------------------------------------------------------------
create or replace function public.entity_profile(
  p_tag text,
  p_related_limit integer default 8,
  p_article_limit integer default 8
)
returns table (
  tag                text,
  article_count      bigint,
  first_seen_at      timestamptz,
  last_seen_at       timestamptz,
  articles_7d        bigint,
  articles_prior_7d  bigint,
  categories         text[],
  -- [{"tag": "GPU", "count": 8}, …] — co-occurring tags, strongest first.
  -- Returned unclassified on purpose; tagKind() is the authority on kind.
  related            jsonb,
  -- [{"id": "evt_x", "title": "…", "verification": "CONFIRMED", …}, …]
  events             jsonb,
  top_article_ids    text[]
)
language sql
stable
as $$
  with tagged as (
    select a.*
      from public.article_tags t
      join public.articles a on a.id = t.article_id
     where t.tag = p_tag
  ),
  related_tags as (
    select o.tag, count(*)::bigint as n
      from tagged
      join public.article_tags o on o.article_id = tagged.id and o.tag <> p_tag
     group by o.tag
     order by n desc, o.tag
     limit greatest(1, least(p_related_limit, 50))
  ),
  matching_events as (
    select e.id, e.title, e.verification::text as verification,
           e.member_count, e.importance_score, e.last_update_at
      from public.tech_events e
     where p_tag = any(e.tags)
        or exists (select 1 from tagged where tagged.event_id = e.id)
     order by e.importance_score desc, e.last_update_at desc
     limit 10
  )
  select p_tag as tag,
         (select count(*) from tagged)::bigint as article_count,
         (select min(published_at) from tagged) as first_seen_at,
         (select max(published_at) from tagged) as last_seen_at,
         (select count(*) from tagged
           where published_at >= now() - interval '7 days')::bigint as articles_7d,
         (select count(*) from tagged
           where published_at >= now() - interval '14 days'
             and published_at <  now() - interval '7 days')::bigint as articles_prior_7d,
         (select coalesce(array_agg(distinct category), '{}') from tagged) as categories,
         (select coalesce(jsonb_agg(jsonb_build_object('tag', tag, 'count', n)), '[]'::jsonb)
            from related_tags) as related,
         (select coalesce(jsonb_agg(to_jsonb(matching_events)), '[]'::jsonb)
            from matching_events) as events,
         (select coalesce(array_agg(id order by importance_score desc, published_at desc), '{}')
            from (select id, importance_score, published_at from tagged
                   order by importance_score desc, published_at desc
                   limit greatest(1, least(p_article_limit, 50))) top) as top_article_ids;
$$;

-- Atomic counter used by the ingestion engine after a successful sync.
create or replace function public.bump_source_stats(
  p_source_id text, p_added integer, p_status source_status, p_error text
) returns void language sql as $$
  update public.sources
     set article_count = article_count + greatest(p_added, 0),
         last_synced   = now(),
         status        = p_status,
         last_error    = p_error
   where id = p_source_id;
$$;
