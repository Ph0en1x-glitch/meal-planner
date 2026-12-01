-- Recipe photos: recipes.photo_path (file name inside the public recipe-photos bucket, set by the catalog import
-- from content/photos/manifest.json) and the two storage buckets.
-- Existing grants and RLS cover the new column (select is table-level; clients have no write grants on recipes).

alter table public.recipes
  add column photo_path text,
  add constraint recipes_photo_path_check check (photo_path ~ '^[a-z0-9_]+\.webp$');

-- recipe-photos is public (served by URL); photo-originals is private. No policies on storage.objects for
-- anon or authenticated: clients cannot insert, update or delete, and service_role bypasses RLS.
-- The local test harness has no storage schema, so the inserts are guarded.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public)
      values ('recipe-photos', 'recipe-photos', true), ('photo-originals', 'photo-originals', false)
      on conflict do nothing;
  end if;
end $$;
