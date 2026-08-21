-- ============================================================================
-- TECH//NEXUS migration 005 — declared topic stance (FOLLOW / NOT INTERESTED)
--
-- Additive and idempotent. No column is dropped and no row is deleted.
--
-- Following and affinity are the same concept measured two ways: one declared,
-- one observed. Keeping them in one row means the ranker reads one thing, and
-- a followed topic that you have also been reading is a single fact rather than
-- two rows to reconcile.
--
--   stance = 'followed'  the topic is explicitly wanted
--   stance = 'muted'     the topic is explicitly not wanted
--   stance IS NULL       no declaration; the learned score speaks for itself
--
-- Why stance survives decay: the affinity refresh rewrites the whole profile
-- and prunes anything it did not just write, so a topic you follow but have not
-- read would vanish on the next interaction. `stance` is therefore excluded
-- from that prune (see SupabaseStore.replaceAffinity), which means a row may
-- exist with score 0 and a stance set. That is the intended shape: a
-- declaration is not evidence, and it must not be scored as if it were.
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/migrations/005_topic_stance.sql
-- Fresh installs do not need this: supabase/schema.sql already contains it.
-- ============================================================================

begin;

alter table public.user_topic_affinity
  add column if not exists stance text;

-- Constrained rather than free text: the ranker branches on these two values,
-- and a typo silently becoming "no stance" is exactly the class of bug that
-- looks like the feature simply not working.
do $$
begin
  alter table public.user_topic_affinity
    add constraint user_topic_affinity_stance_check
    check (stance is null or stance in ('followed', 'muted'));
exception
  when duplicate_object then null;
end $$;

-- Partial: stance rows are a small minority of the profile, and every read of
-- them is "the topics this user has declared something about".
create index if not exists affinity_user_stance_idx
  on public.user_topic_affinity (user_id, stance)
  where stance is not null;

commit;
