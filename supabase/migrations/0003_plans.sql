-- Plans, shopping list, pantry. Members of a household read and write their own household's rows.

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.my_household_id() references public.households on delete cascade,
  created_at timestamptz not null default now(),
  created_on date not null,
  weekly_budget_czk numeric not null,
  total_czk numeric not null,
  over_budget_czk numeric not null,
  warnings text[] not null default '{}',
  leftovers jsonb not null default '[]'
);

create index plans_household_idx on public.plans (household_id, created_on desc);

create table public.plan_slots (
  plan_id uuid not null references public.plans on delete cascade,
  position integer not null check (position >= 0),
  recipe_id text not null references public.recipes,
  occasion text,
  ingredients jsonb not null,
  rejected_recipe_ids text[] not null default '{}',
  primary key (plan_id, position)
);

create table public.shopping_list_items (
  id bigint generated always as identity primary key,
  plan_id uuid not null references public.plans on delete cascade,
  household_id uuid not null references public.households on delete cascade,
  product_id text not null references public.products,
  department text not null,
  needed numeric not null,
  packs jsonb not null,
  cost_czk numeric not null,
  checked boolean not null default false,
  unique (plan_id, product_id)
);

create index shopping_list_items_household_idx on public.shopping_list_items (household_id);

create table public.pantry_items (
  household_id uuid not null default public.my_household_id() references public.households on delete cascade,
  product_id text not null references public.products,
  quantity numeric not null check (quantity >= 0),
  primary key (household_id, product_id)
);

do $$
declare t text;
begin
  foreach t in array array['plans', 'plan_slots', 'shopping_list_items', 'pantry_items']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select, insert, delete on public.plans, public.plan_slots, public.shopping_list_items, public.pantry_items
  to authenticated;
grant update (total_czk, over_budget_czk, warnings, leftovers) on public.plans to authenticated;
grant update (recipe_id, occasion, ingredients, rejected_recipe_ids) on public.plan_slots to authenticated;
grant update (checked) on public.shopping_list_items to authenticated;
grant update (quantity) on public.pantry_items to authenticated;

create policy plans_select on public.plans for select to authenticated
  using (household_id = (select public.my_household_id()));
create policy plans_insert on public.plans for insert to authenticated
  with check (household_id = (select public.my_household_id()));
create policy plans_update on public.plans for update to authenticated
  using (household_id = (select public.my_household_id()))
  with check (household_id = (select public.my_household_id()));
create policy plans_delete on public.plans for delete to authenticated
  using (household_id = (select public.my_household_id()));

create policy plan_slots_select on public.plan_slots for select to authenticated
  using (exists (select 1 from public.plans p
    where p.id = plan_id and p.household_id = (select public.my_household_id())));
create policy plan_slots_insert on public.plan_slots for insert to authenticated
  with check (exists (select 1 from public.plans p
    where p.id = plan_id and p.household_id = (select public.my_household_id())));
create policy plan_slots_update on public.plan_slots for update to authenticated
  using (exists (select 1 from public.plans p
    where p.id = plan_id and p.household_id = (select public.my_household_id())))
  with check (exists (select 1 from public.plans p
    where p.id = plan_id and p.household_id = (select public.my_household_id())));
create policy plan_slots_delete on public.plan_slots for delete to authenticated
  using (exists (select 1 from public.plans p
    where p.id = plan_id and p.household_id = (select public.my_household_id())));

-- Items must belong to the caller's household AND to one of its plans.
create policy shopping_list_items_select on public.shopping_list_items for select to authenticated
  using (household_id = (select public.my_household_id())
    and exists (select 1 from public.plans p
      where p.id = plan_id and p.household_id = (select public.my_household_id())));
create policy shopping_list_items_insert on public.shopping_list_items for insert to authenticated
  with check (household_id = (select public.my_household_id())
    and exists (select 1 from public.plans p
      where p.id = plan_id and p.household_id = (select public.my_household_id())));
create policy shopping_list_items_update on public.shopping_list_items for update to authenticated
  using (household_id = (select public.my_household_id())
    and exists (select 1 from public.plans p
      where p.id = plan_id and p.household_id = (select public.my_household_id())))
  with check (household_id = (select public.my_household_id())
    and exists (select 1 from public.plans p
      where p.id = plan_id and p.household_id = (select public.my_household_id())));
create policy shopping_list_items_delete on public.shopping_list_items for delete to authenticated
  using (household_id = (select public.my_household_id())
    and exists (select 1 from public.plans p
      where p.id = plan_id and p.household_id = (select public.my_household_id())));

create policy pantry_items_select on public.pantry_items for select to authenticated
  using (household_id = (select public.my_household_id()));
create policy pantry_items_insert on public.pantry_items for insert to authenticated
  with check (household_id = (select public.my_household_id()));
create policy pantry_items_update on public.pantry_items for update to authenticated
  using (household_id = (select public.my_household_id()))
  with check (household_id = (select public.my_household_id()));
create policy pantry_items_delete on public.pantry_items for delete to authenticated
  using (household_id = (select public.my_household_id()));

alter publication supabase_realtime add table public.shopping_list_items;
