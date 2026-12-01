-- Retired recipes: dropped from the content catalog but still referenced by plan_slots, so they cannot be deleted.
-- The catalog import sets retired = true on them (and false on every recipe in the content); the planner skips them.
-- Existing grants and RLS cover the new column (select is table-level).
alter table public.recipes add column retired boolean not null default false;
