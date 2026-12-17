-- "What to cook today": one dish of the day per household, with its own shopping list, plus the last dish of each
-- day as planning history. Written only by the `plan` function (as the table owner). Clients read the three tables
-- and update only day_pick_items.checked; checked_by is set by the 0010 trigger functions, so it cannot be forged.

create table public.day_picks (
  household_id uuid primary key references public.households on delete cascade,
  created_at timestamptz not null default now(),
  -- Prague calendar date of the pick.
  picked_on date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  max_minutes integer check (max_minutes in (20, 40)),
  occasion text check (occasion in ('birthday', 'guests', 'holiday', 'kids_party', 'romantic_dinner', 'movie_night',
    'picnic', 'breakfast_in_bed')),
  recipe_id text not null references public.recipes,
  servings numeric not null check (servings >= 0),
  -- Recipes shown in this pick (today_pick, then each reroll), in order.
  seen_recipe_ids text[] not null default '{}',
  total_czk numeric not null,
  warnings text[] not null default '{}',
  -- Constraints given up to find the recipe, in core's relaxation order: recent, then time, then occasion.
  relaxed text[] not null default '{}'
);

create table public.day_pick_items (
  id bigint generated always as identity primary key,
  pick_household_id uuid not null references public.day_picks on delete cascade,
  product_id text not null references public.products,
  department text not null,
  needed numeric not null,
  packs jsonb not null,
  cost_czk numeric not null,
  checked boolean not null default false,
  checked_by uuid references auth.users on delete set null,
  unique (pick_household_id, product_id)
);

-- The last dish shown each day (pick, reroll or undo), so a later pick does not erase it from the 21-day history.
create table public.day_pick_history (
  household_id uuid not null references public.households on delete cascade,
  picked_on date not null,
  recipe_id text not null references public.recipes,
  primary key (household_id, picked_on)
);

-- Foreign keys used by catalog deletes (pick_household_id leads the unique index).
create index day_picks_recipe_idx on public.day_picks (recipe_id);
create index day_pick_items_product_idx on public.day_pick_items (product_id);
create index day_pick_history_recipe_idx on public.day_pick_history (recipe_id);

alter table public.day_picks enable row level security;
alter table public.day_pick_items enable row level security;
alter table public.day_pick_history enable row level security;
revoke all on public.day_picks, public.day_pick_items, public.day_pick_history from anon, authenticated;
revoke all on sequence public.day_pick_items_id_seq from anon, authenticated;

grant select on public.day_picks, public.day_pick_items, public.day_pick_history to authenticated;
grant update (checked) on public.day_pick_items to authenticated;

create policy day_picks_select on public.day_picks for select to authenticated
  using (household_id = (select public.my_household_id()));
create policy day_pick_history_select on public.day_pick_history for select to authenticated
  using (household_id = (select public.my_household_id()));
create policy day_pick_items_select on public.day_pick_items for select to authenticated
  using (pick_household_id = (select public.my_household_id()));
create policy day_pick_items_update on public.day_pick_items for update to authenticated
  using (pick_household_id = (select public.my_household_id()))
  with check (pick_household_id = (select public.my_household_id()));

-- The same functions as shopping_list_items (0010): the checker on check, null on uncheck; on insert the
-- inserter when checked. The function rewrites the items with an upsert that leaves `checked` alone, so a
-- tick and its author survive for a product the new dish still needs.
create trigger day_pick_items_checked_by before update on public.day_pick_items
  for each row execute function public.shopping_list_items_set_checked_by();
create trigger day_pick_items_checked_by_insert before insert on public.day_pick_items
  for each row execute function public.shopping_list_items_init_checked_by();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.day_picks, public.day_pick_items;
  end if;
end $$;

notify pgrst, 'reload schema';
