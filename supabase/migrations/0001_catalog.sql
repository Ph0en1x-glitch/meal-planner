-- Catalog: shared, read-only reference data.

create function public.is_localized(j jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(j) = 'object'
    and (select coalesce(array_agg(k order by k), '{}') from jsonb_object_keys(j) k) = array['cs','en','ru']
    and jsonb_typeof(j -> 'ru') = 'string' and j ->> 'ru' <> ''
    and jsonb_typeof(j -> 'cs') = 'string' and j ->> 'cs' <> ''
    and jsonb_typeof(j -> 'en') = 'string' and j ->> 'en' <> ''
$$;

create function public.is_localized_array(j jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(j) = 'array'
    and not exists (select 1 from jsonb_array_elements(j) e where not public.is_localized(e))
$$;

create table public.products (
  id text primary key,
  name jsonb not null check (public.is_localized(name)),
  unit text not null check (unit in ('g', 'ml', 'pcs')),
  department text not null,
  protein numeric not null check (protein >= 0),
  fat numeric not null check (fat >= 0),
  carbs numeric not null check (carbs >= 0),
  kcal numeric not null check (kcal >= 0)
);

create table public.product_components (
  product_id text not null references public.products on delete cascade,
  component_id text not null references public.products,
  primary key (product_id, component_id),
  check (product_id <> component_id)
);

create table public.product_packs (
  product_id text not null references public.products on delete cascade,
  size integer not null check (size > 0),
  price_czk numeric not null check (price_czk >= 0),
  source text not null default 'estimate',
  primary key (product_id, size, source)
);

create table public.allergy_groups (
  id text primary key,
  name jsonb not null check (public.is_localized(name))
);

create table public.allergy_group_products (
  group_id text not null references public.allergy_groups on delete cascade,
  product_id text not null references public.products on delete cascade,
  primary key (group_id, product_id)
);

create table public.recipes (
  id text primary key,
  name jsonb not null check (public.is_localized(name)),
  steps jsonb not null check (public.is_localized_array(steps)),
  minutes integer not null check (minutes > 0),
  servings integer not null check (servings > 0),
  kid_friendly boolean not null default false,
  occasions text[] not null default '{}' check (
    occasions <@ array['birthday','guests','holiday','kids_party','romantic_dinner','movie_night','picnic','breakfast_in_bed']
  )
);

create table public.recipe_ingredients (
  recipe_id text not null references public.recipes on delete cascade,
  product_id text not null references public.products,
  quantity numeric not null check (quantity > 0),
  primary key (recipe_id, product_id)
);

create table public.stores (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('store', 'delivery'))
);

insert into public.stores (id, name, kind) values
  ('albert', 'Albert', 'store'), ('billa', 'Billa', 'store'), ('lidl', 'Lidl', 'store'),
  ('kaufland', 'Kaufland', 'store'), ('penny', 'Penny', 'store'), ('tesco', 'Tesco', 'store'),
  ('globus', 'Globus', 'store'), ('rohlik', 'Rohlik', 'delivery'), ('kosik', 'Kosik', 'delivery');

do $$
declare t text;
begin
  foreach t in array array['products','product_components','product_packs','allergy_groups',
    'allergy_group_products','recipes','recipe_ingredients','stores']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('create policy %I on public.%I for select using (true)', t || '_select', t);
  end loop;
end $$;
