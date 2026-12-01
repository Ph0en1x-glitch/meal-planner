-- Recipe metadata for the real content catalog. Existing grants and RLS cover new columns (select is table-level).
alter table public.recipes
  add column meal_types text[] not null default '{}'
    check (meal_types <@ array['breakfast','lunch','dinner','snack','dessert']),
  add column cuisine text
    check (cuisine in ('international','slavic','czech','ukrainian'));
