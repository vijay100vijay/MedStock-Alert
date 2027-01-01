-- The primary key starts with org_id, so it does not cover queries by user_id alone.
create index if not exists organization_members_user_id_idx
  on public.organization_members (user_id);
