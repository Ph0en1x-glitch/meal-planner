-- App support: member display names, who checked a shopping-list item.
-- Clients get update on household_members.display_name (own row only) and no grant on checked_by (a trigger sets it).

alter table public.household_members add column display_name text;

-- Trims the name; a name that is blank after trimming becomes '' and fails the length check below.
create function public.household_members_normalize() returns trigger
  language plpgsql set search_path = ''
  as $$ begin new.display_name := btrim(new.display_name); return new; end $$;

create trigger household_members_normalize before insert or update of display_name on public.household_members
  for each row execute function public.household_members_normalize();

alter table public.household_members
  add constraint household_members_display_name_check
  check (display_name is null or char_length(display_name) between 1 and 40);

grant update (display_name) on public.household_members to authenticated;
create policy household_members_update_self on public.household_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.household_member_list()
  returns table (user_id uuid, display_name text, is_me boolean, joined_at timestamptz)
  language sql stable security definer set search_path = ''
  as $$
    select m.user_id, m.display_name, m.user_id = (select auth.uid()), m.joined_at
    from public.household_members m
    where m.household_id = (select public.my_household_id())
    order by m.joined_at, m.user_id
  $$;
revoke execute on function public.household_member_list() from public, anon;
grant execute on function public.household_member_list() to authenticated;

alter table public.shopping_list_items add column checked_by uuid references auth.users on delete set null;

create function public.shopping_list_items_set_checked_by() returns trigger
  language plpgsql set search_path = ''
  as $$
  begin
    if new.checked is distinct from old.checked then
      new.checked_by := case when new.checked then (select auth.uid()) else null end;
    end if;
    return new;
  end $$;
create trigger shopping_list_items_checked_by before update on public.shopping_list_items
  for each row execute function public.shopping_list_items_set_checked_by();

-- table-level insert (0003) covers the new column, so insert is normalized too: checked_by cannot be forged.
create function public.shopping_list_items_init_checked_by() returns trigger
  language plpgsql set search_path = ''
  as $$ begin new.checked_by := case when new.checked then (select auth.uid()) end; return new; end $$;
create trigger shopping_list_items_checked_by_insert before insert on public.shopping_list_items
  for each row execute function public.shopping_list_items_init_checked_by();

notify pgrst, 'reload schema';
