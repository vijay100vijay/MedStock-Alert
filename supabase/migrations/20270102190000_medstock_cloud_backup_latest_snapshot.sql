begin;

alter table public.medstock_backup_metadata
  add column if not exists storage_backend text not null default 'supabase';

alter table public.medstock_backup_metadata
  drop constraint if exists medstock_backup_metadata_storage_backend_check;

alter table public.medstock_backup_metadata
  add constraint medstock_backup_metadata_storage_backend_check
  check (storage_backend in ('supabase','r2'));

-- The latest working snapshot is a single replaceable encrypted object at
-- {user_id}/latest/current.msbak. The 30 immutable daily objects remain separate.
-- Existing storage policies already scope every object to the first user-id path segment.

commit;
