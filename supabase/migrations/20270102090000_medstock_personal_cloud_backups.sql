begin;

create schema if not exists medstock_private;
revoke all on schema medstock_private from public, anon, authenticated;

create table if not exists medstock_private.user_backup_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  wrapped_key bytea not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table medstock_private.user_backup_keys enable row level security;
revoke all on medstock_private.user_backup_keys from public, anon, authenticated, service_role;

do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'medstock_backup_master_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'base64'),
      'medstock_backup_master_key',
      'Managed master key used only to wrap per-user MedStock cloud backup keys.',
      null
    );
  end if;
end
$$;

create table if not exists public.medstock_backup_metadata (
  backup_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  backup_type text not null check (backup_type in ('daily','weekly')),
  period_key text not null,
  storage_path text not null unique,
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  byte_size bigint not null check (byte_size > 0 and byte_size <= 8388608),
  schema_version integer not null default 1 check (schema_version = 1),
  created_at timestamptz not null default now(),
  unique (user_id, backup_type, period_key)
);
create index if not exists medstock_backup_metadata_user_created_idx
  on public.medstock_backup_metadata(user_id, created_at desc);
alter table public.medstock_backup_metadata enable row level security;
grant select, insert, update, delete on public.medstock_backup_metadata to authenticated;

drop policy if exists medstock_backup_metadata_select_own on public.medstock_backup_metadata;
create policy medstock_backup_metadata_select_own
  on public.medstock_backup_metadata for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists medstock_backup_metadata_insert_own on public.medstock_backup_metadata;
create policy medstock_backup_metadata_insert_own
  on public.medstock_backup_metadata for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists medstock_backup_metadata_update_own on public.medstock_backup_metadata;
create policy medstock_backup_metadata_update_own
  on public.medstock_backup_metadata for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop policy if exists medstock_backup_metadata_delete_own on public.medstock_backup_metadata;
create policy medstock_backup_metadata_delete_own
  on public.medstock_backup_metadata for delete to authenticated
  using ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('medstock-backups', 'medstock-backups', false, 8388608, array['application/octet-stream'])
on conflict (id) do update
set public = false, file_size_limit = 8388608, allowed_mime_types = array['application/octet-stream'];

drop policy if exists medstock_backup_objects_select_own on storage.objects;
create policy medstock_backup_objects_select_own
  on storage.objects for select to authenticated
  using (bucket_id = 'medstock-backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists medstock_backup_objects_insert_own on storage.objects;
create policy medstock_backup_objects_insert_own
  on storage.objects for insert to authenticated
  with check (bucket_id = 'medstock-backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists medstock_backup_objects_update_own on storage.objects;
create policy medstock_backup_objects_update_own
  on storage.objects for update to authenticated
  using (bucket_id = 'medstock-backups' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'medstock-backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists medstock_backup_objects_delete_own on storage.objects;
create policy medstock_backup_objects_delete_own
  on storage.objects for delete to authenticated
  using (bucket_id = 'medstock-backups' and (storage.foldername(name))[1] = (select auth.uid())::text);

create or replace function public.medstock_get_backup_data_key(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_master text;
  v_wrapped bytea;
  v_key bytea;
begin
  if (select auth.jwt()->>'role') is distinct from 'service_role' then
    raise exception 'Not authorised';
  end if;
  if p_user_id is null then
    raise exception 'User is required';
  end if;
  select decrypted_secret into v_master
  from vault.decrypted_secrets
  where name = 'medstock_backup_master_key';
  if v_master is null or length(v_master) < 32 then
    raise exception 'Managed backup key is unavailable';
  end if;

  select wrapped_key into v_wrapped
  from medstock_private.user_backup_keys
  where user_id = p_user_id
  for update;

  if v_wrapped is null then
    v_key := extensions.gen_random_bytes(32);
    v_wrapped := extensions.pgp_sym_encrypt(encode(v_key, 'base64'), v_master);
    insert into medstock_private.user_backup_keys(user_id, wrapped_key)
    values (p_user_id, v_wrapped)
    on conflict (user_id) do nothing;
    select wrapped_key into v_wrapped
    from medstock_private.user_backup_keys
    where user_id = p_user_id;
  end if;

  v_key := decode(extensions.pgp_sym_decrypt(v_wrapped, v_master), 'base64');
  if octet_length(v_key) <> 32 then
    raise exception 'Managed backup key failed validation';
  end if;
  return encode(v_key, 'base64');
end;
$$;

revoke all on function public.medstock_get_backup_data_key(uuid) from public, anon, authenticated;
grant execute on function public.medstock_get_backup_data_key(uuid) to service_role;

commit;
