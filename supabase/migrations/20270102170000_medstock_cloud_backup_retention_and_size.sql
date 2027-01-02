begin;

-- The client stores compressed, encrypted snapshots. Keep an explicit per-object
-- ceiling that matches the app's current 50 MiB safety ceiling.
alter table public.medstock_backup_metadata
  drop constraint if exists medstock_backup_metadata_byte_size_check;
alter table public.medstock_backup_metadata
  add constraint medstock_backup_metadata_byte_size_check
  check (byte_size > 0 and byte_size <= 52428800);

update storage.buckets
set public = false,
    file_size_limit = 52428800,
    allowed_mime_types = array['application/octet-stream']
where id = 'medstock-backups';

-- Keep the existing per-user/type/period unique key. Each new period_key is a
-- 12-hour UTC slot; legacy daily/weekly rows remain readable during migration.

commit;
