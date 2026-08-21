-- ============================================================================
-- TECH//NEXUS migration 008 — paper full-text search + entity profiles
--
-- Additive and idempotent. No table is created and no row is deleted.
--
-- 1. research_papers gains the same full-text treatment articles already have
--    Paper search was an ILIKE over title and abstract only: no index, no
--    stemming, and `authors`, `topics` and `arxiv_id` were not searched at all.
--    A weighted generated tsvector plus a GIN index brings it in line with
--    `articles`, which has had exactly this since the first schema.
--
-- 2. entity_profile(p_tag)
--    Everything already known about one tag, in a single row: how many
--    articles, when it first and last appeared, how active it is now, which
--    tags co-occur with it, and which events carry it.
--
--    No entity table exists because none is needed — `article_tags`,
--    `articles` and `tech_events` already hold all of it. What was missing was
--    a way to read it without one query per panel.
--
--    Note what this function deliberately does NOT do: decide whether a tag is
--    an organisation or a technology. That judgement belongs to `tagKind()` in
--    the classifier, which is the single registry, and duplicating the vendor
--    list into SQL is precisely the drift this project has already had to fix
--    once. The function returns co-occurring tags; the caller classifies them.
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/migrations/008_search.sql
-- Fresh installs do not need this: supabase/schema.sql already contains it.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1a. Immutable helper for flattening a text[] into a tsvector
--
-- `array_to_string` is marked STABLE — not because it is non-deterministic for
-- text[], but because a hypothetical element type could have a non-immutable
-- output function. A generated column requires IMMUTABLE, so the operation is
-- wrapped and declared for what it actually is on text[]: deterministic.
--
-- The consequence of that declaration is that changing this function's body
-- would not recompute already-stored vectors. It is written once and left
-- alone; a change in tokenisation means a new column, not an edit here.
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

-- ---------------------------------------------------------------------------
-- Grants. Migration 003 established that privileges are stated explicitly
-- rather than relying on Supabase's implicit defaults.
-- ---------------------------------------------------------------------------
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant execute on function public.tn_text_array_tsvector(text[]) to %I', r);
      execute format('grant execute on function public.search_papers(text, integer) to %I', r);
      execute format('grant execute on function public.entity_profile(text, integer, integer) to %I', r);
    end if;
  end loop;
end $$;

commit;
