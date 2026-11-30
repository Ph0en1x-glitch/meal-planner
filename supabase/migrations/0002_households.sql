-- Households, profile, family invites.

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Home',
  mode text not null default 'solo' check (mode in ('solo', 'family')),
  created_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households on delete cascade,
  user_id uuid not null unique references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table public.household_profile (
  household_id uuid primary key references public.households on delete cascade,
  adults integer not null default 1 check (adults >= 0),
  children text[] not null default '{}' check (children <@ array['under3', '3-7', '8-12', '13+']),
  blocked_product_ids text[] not null default '{}',
  blocked_group_ids text[] not null default '{}',
  favorite_product_ids text[] not null default '{}',
  disliked_product_ids text[] not null default '{}',
  favorite_recipe_ids text[] not null default '{}',
  store_ids text[] not null default '{}',
  macro_preference text not null default 'balanced'
    check (macro_preference in ('balanced', 'high_protein', 'low_fat', 'low_carb')),
  kid_mode boolean not null default false,
  weekly_budget_czk numeric not null default 1500 check (weekly_budget_czk >= 0),
  cooks_per_week integer not null default 3 check (cooks_per_week between 0 and 21)
);

create table public.household_invites (
  code text primary key,
  household_id uuid not null references public.households on delete cascade,
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

create index household_invites_household_idx on public.household_invites (household_id);

do $$
declare t text;
begin
  foreach t in array array['households', 'household_members', 'household_profile', 'household_invites']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

create function public.my_household_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select household_id from public.household_members where user_id = auth.uid()
$$;

revoke execute on function public.my_household_id() from public, anon;
grant execute on function public.my_household_id() to authenticated;

grant select on public.households, public.household_members, public.household_profile to authenticated;
grant update (name) on public.households to authenticated;
grant update (adults, children, blocked_product_ids, blocked_group_ids, favorite_product_ids,
  disliked_product_ids, favorite_recipe_ids, store_ids, macro_preference, kid_mode,
  weekly_budget_czk, cooks_per_week) on public.household_profile to authenticated;

create policy households_select on public.households for select to authenticated
  using (id = (select public.my_household_id()));
create policy households_update on public.households for update to authenticated
  using (id = (select public.my_household_id())) with check (id = (select public.my_household_id()));
create policy household_members_select on public.household_members for select to authenticated
  using (household_id = (select public.my_household_id()));
create policy household_profile_select on public.household_profile for select to authenticated
  using (household_id = (select public.my_household_id()));
create policy household_profile_update on public.household_profile for update to authenticated
  using (household_id = (select public.my_household_id()))
  with check (household_id = (select public.my_household_id()));

-- Creates a solo household with a default profile and puts the user in it.
create function public.create_solo_household(p_user uuid) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare h uuid;
begin
  insert into public.households default values returning id into h;
  insert into public.household_profile (household_id) values (h);
  insert into public.household_members (household_id, user_id) values (h, p_user);
  return h;
end $$;

revoke execute on function public.create_solo_household(uuid) from public, anon, authenticated;

-- Drops a household once its last member is gone (leave, join elsewhere, user deletion).
create function public.drop_empty_household() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Lock first, then check in a separate statement so it sees a fresh snapshot.
  perform 1 from public.households where id = old.household_id for update;
  if found and not exists (select 1 from public.household_members where household_id = old.household_id) then
    delete from public.households where id = old.household_id;
  end if;
  return null;
end $$;

revoke execute on function public.drop_empty_household() from public, anon, authenticated;

create trigger on_household_member_deleted after delete on public.household_members
  for each row execute function public.drop_empty_household();

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.create_solo_household(new.id);
  return new;
end $$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.create_invite() returns text
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h uuid;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea;
  c text;
  n integer;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  h := public.my_household_id();
  if h is null then raise exception 'no_household'; end if;
  loop
    bytes := extensions.gen_random_bytes(8);
    c := '';
    for i in 0..7 loop
      -- 256 is a multiple of the 32-character alphabet, so there is no modulo bias.
      c := c || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
    end loop;
    insert into public.household_invites (code, household_id, created_by)
      values (c, h, uid) on conflict (code) do nothing;
    get diagnostics n = row_count;
    exit when n = 1;
  end loop;
  return c;
end $$;

create function public.accept_invite(p_code text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_code text := upper(btrim(p_code));
  old_h uuid;
  inv public.household_invites;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select household_id into old_h from public.household_members where user_id = uid for update;
  select * into inv from public.household_invites where code = v_code;
  if not found then raise exception 'invite_not_found'; end if;
  -- Serialize with other joins/leaves on the same households (in id order to avoid deadlocks).
  perform 1 from public.households where id in (old_h, inv.household_id) order by id for update;
  -- The invite's household may have been dropped while we waited for the lock.
  select * into inv from public.household_invites where code = v_code;
  if not found then raise exception 'invite_not_found'; end if;
  if inv.expires_at <= now() then raise exception 'invite_expired'; end if;
  if inv.household_id = old_h then return old_h; end if;

  delete from public.household_members where user_id = uid;
  insert into public.household_members (household_id, user_id) values (inv.household_id, uid);
  update public.households set mode = 'family' where id = inv.household_id;
  return inv.household_id;
end $$;

create function public.leave_household() returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  old_h uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select household_id into old_h from public.household_members where user_id = uid for update;
  perform 1 from public.households where id = old_h for update;
  delete from public.household_members where user_id = uid;
  return public.create_solo_household(uid);
end $$;

do $$
declare f text;
begin
  foreach f in array array['create_invite()', 'accept_invite(text)', 'leave_household()']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Users that existed before this migration get a solo household too (idempotent).
select public.create_solo_household(u.id) from auth.users u
  where not exists (select 1 from public.household_members m where m.user_id = u.id);
