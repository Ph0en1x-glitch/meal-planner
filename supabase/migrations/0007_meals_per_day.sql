-- Meals per day: the household's meal set, and week slots (day, meal, kind) on plans.
-- Existing plans become one-dinner-per-day cook plans: day = position, meal = 'dinner', kind = 'cook'.
-- plan_slots.recipe_id stays NOT NULL: a leftover stores its cook's recipe.
-- Clients get no update grant on the new plan / plan_slots columns; only household_profile.meal_types is client-writable.

create function public.valid_meal_types(t text[]) returns boolean
  language sql immutable parallel safe
  as $$ select t is not null and cardinality(t) >= 1
    and t <@ array['breakfast', 'lunch', 'snack', 'dinner']
    and cardinality(array(select distinct unnest(t))) = cardinality(t) $$;

alter table public.household_profile
  add column meal_types text[] not null default '{dinner}',
  add constraint household_profile_meal_types_check check (public.valid_meal_types(meal_types));
grant update (meal_types) on public.household_profile to authenticated;

alter table public.plans
  add column starts_on date,
  add column meal_types text[] not null default '{dinner}' check (public.valid_meal_types(meal_types)),
  add column min_cooks integer not null default 0;
update public.plans set starts_on = created_on;
alter table public.plans alter column starts_on set not null;

alter table public.plan_slots
  add column day integer,
  add column meal text,
  add column kind text,
  add column cook_position integer,
  add column servings numeric;
update public.plan_slots set day = position, meal = 'dinner', kind = 'cook';
alter table public.plan_slots
  alter column day set not null,
  alter column meal set not null,
  alter column kind set not null,
  add constraint plan_slots_day_check check (day between 0 and 6),
  add constraint plan_slots_meal_check check (meal in ('breakfast', 'lunch', 'snack', 'dinner')),
  add constraint plan_slots_kind_check check (kind in ('cook', 'leftover', 'quick')),
  add constraint plan_slots_leftover_check check ((kind = 'leftover') = (cook_position is not null));
create unique index plan_slots_day_meal_idx on public.plan_slots (plan_id, day, meal);
