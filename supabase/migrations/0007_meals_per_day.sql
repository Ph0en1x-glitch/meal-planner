-- Meals per day: the household's meal set, and week slots (day, meal, kind) on plans.
-- Existing plans become cook-only week plans: every slot becomes kind = 'cook' with day = position % 7 and
-- meal = dinner (positions 0..6), lunch (7..13) or breakfast (14..20); starts_on = created_on, meal_types stays
-- the '{dinner}' default (readers add the meals a plan's rows have), min_cooks 0, servings and cook_position null.
-- plan_slots.recipe_id stays NOT NULL: a leftover stores its cook's recipe.
-- Clients get no update grant on the new plan / plan_slots columns; only household_profile.meal_types is client-writable.

create function public.valid_meal_types(t text[]) returns boolean
  language sql immutable parallel safe set search_path = ''
  as $$ select t is not null and cardinality(t) >= 1
    and t <@ array['breakfast', 'lunch', 'snack', 'dinner']
    and cardinality(array(select distinct unnest(t))) = cardinality(t) $$;

grant execute on function public.valid_meal_types(text[]) to anon, authenticated, service_role;

alter table public.household_profile
  add column meal_types text[] not null default '{dinner}',
  add constraint household_profile_meal_types_check check (public.valid_meal_types(meal_types));
grant update (meal_types) on public.household_profile to authenticated;
-- 4 cooks cover the 7 dinners of the default meal set (a cook feeds its own day and the next).
alter table public.household_profile alter column cooks_per_week set default 4;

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
-- Old plans had one cook per position (up to 21, cooks_per_week <= 21) and no day grid: positions 0..6 become
-- dinners on days 0..6, 7..13 lunches, 14..20 breakfasts.
do $$ begin
  if exists (select 1 from public.plan_slots where position >= 21) then
    raise exception 'plan_slots has position >= 21; cannot map legacy slots onto the week grid';
  end if;
end $$;
update public.plan_slots
  set day = position % 7, meal = (array['dinner', 'lunch', 'breakfast'])[position / 7 + 1], kind = 'cook';
alter table public.plan_slots
  alter column day set not null,
  alter column meal set not null,
  alter column kind set not null,
  add constraint plan_slots_day_check check (day between 0 and 6),
  add constraint plan_slots_meal_check check (meal in ('breakfast', 'lunch', 'snack', 'dinner')),
  add constraint plan_slots_kind_check check (kind in ('cook', 'leftover', 'quick')),
  add constraint plan_slots_leftover_check check ((kind = 'leftover') = (cook_position is not null));
create unique index plan_slots_day_meal_idx on public.plan_slots (plan_id, day, meal);
