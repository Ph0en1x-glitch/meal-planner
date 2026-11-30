-- Hardening after the backend review: account-only family features, invite throttling and revocation,
-- created_by FK, sequence privileges, foreign-key indexes.

-- Failed accept_invite attempts (unknown or expired code), for throttling code guessing.
-- No client privileges: only the SECURITY DEFINER RPCs read and write it.
create table public.invite_attempts (
  user_id uuid not null references auth.users on delete cascade,
  at timestamptz not null default now()
);

create index invite_attempts_user_at_idx on public.invite_attempts (user_id, at);

alter table public.invite_attempts enable row level security;
revoke all on public.invite_attempts from anon, authenticated;

-- Family features need a full account (spec §7): anonymous users can neither invite nor join.
create or replace function public.create_invite() returns text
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
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'account_required'; end if;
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

-- accept_invite now returns a status object instead of raising for an unknown or expired code:
-- a raise would roll back the invite_attempts row that the throttle depends on.
--   {"status": "joined", "household_id": "<uuid>"}
--   {"status": "invite_not_found"} | {"status": "invite_expired"}
-- It still raises not_authenticated, account_required and too_many_attempts.
drop function public.accept_invite(text);

create function public.accept_invite(p_code text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_code text := upper(btrim(p_code));
  old_h uuid;
  inv public.household_invites;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'account_required'; end if;
  -- Locks the caller's membership row, which also serializes this user's concurrent attempts,
  -- so the count below sees attempts committed by a call that held the lock before us.
  select household_id into old_h from public.household_members where user_id = uid for update;
  if (select count(*) from public.invite_attempts
      where user_id = uid and at > now() - interval '1 hour') >= 10 then
    raise exception 'too_many_attempts';
  end if;
  delete from public.invite_attempts where user_id = uid and at <= now() - interval '1 hour';

  select * into inv from public.household_invites where code = v_code;
  if not found then
    insert into public.invite_attempts (user_id) values (uid);
    return jsonb_build_object('status', 'invite_not_found');
  end if;
  -- Serialize with other joins/leaves on the same households (in id order to avoid deadlocks).
  perform 1 from public.households where id in (old_h, inv.household_id) order by id for update;
  -- The invite's household may have been dropped while we waited for the lock.
  select * into inv from public.household_invites where code = v_code;
  if not found then
    insert into public.invite_attempts (user_id) values (uid);
    return jsonb_build_object('status', 'invite_not_found');
  end if;
  if inv.expires_at <= now() then
    insert into public.invite_attempts (user_id) values (uid);
    return jsonb_build_object('status', 'invite_expired');
  end if;
  if inv.household_id = old_h then
    return jsonb_build_object('status', 'joined', 'household_id', old_h);
  end if;

  delete from public.household_members where user_id = uid;
  insert into public.household_members (household_id, user_id) values (inv.household_id, uid);
  update public.households set mode = 'family' where id = inv.household_id;
  return jsonb_build_object('status', 'joined', 'household_id', inv.household_id);
end $$;

-- Deletes every invite of the caller's household (e.g. after a code leaked); returns how many.
create function public.revoke_invites() returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h uuid;
  n integer;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  h := public.my_household_id();
  if h is null then raise exception 'no_household'; end if;
  delete from public.household_invites where household_id = h;
  get diagnostics n = row_count;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['accept_invite(text)', 'revoke_invites()']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- created_by now follows the user: deleting the creator keeps the invite with created_by null.
update public.household_invites i set created_by = null
  where created_by is not null and not exists (select 1 from auth.users u where u.id = i.created_by);
alter table public.household_invites
  add constraint household_invites_created_by_fkey
  foreign key (created_by) references auth.users on delete set null;

-- Clients never need the identity sequence (inserts go through the identity default).
revoke all on sequence public.shopping_list_items_id_seq from anon, authenticated;

-- Indexes for foreign keys (cascading/restricting deletes of products and recipes) and lookups.
create index if not exists plan_slots_recipe_idx on public.plan_slots (recipe_id);
create index if not exists shopping_list_items_product_idx on public.shopping_list_items (product_id);
create index if not exists shopping_list_items_household_idx on public.shopping_list_items (household_id);
create index if not exists pantry_items_product_idx on public.pantry_items (product_id);

-- PostgREST picks up the new accept_invite signature and revoke_invites.
notify pgrst, 'reload schema';
