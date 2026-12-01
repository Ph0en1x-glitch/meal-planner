-- Hardens the two photo buckets created in 0008: recipe-photos public (and only it), allowed content types and
-- size limits. Guarded like 0008: the local test harness has no storage schema.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    update storage.buckets set public = (id = 'recipe-photos') where id in ('recipe-photos', 'photo-originals');
    update storage.buckets set allowed_mime_types = '{image/webp}', file_size_limit = 1048576
      where id = 'recipe-photos';
    update storage.buckets set allowed_mime_types = '{image/jpeg,image/png,image/webp}', file_size_limit = 10485760
      where id = 'photo-originals';
  end if;
end $$;
