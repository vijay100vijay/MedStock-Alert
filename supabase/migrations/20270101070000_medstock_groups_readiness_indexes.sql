-- MedStock Groups server-readiness and lookup indexes.
-- The application uses medstock_groups / medstock_group_members; no legacy ms_group
-- table is required. Group data remains service-role-only with RLS enabled.
create index if not exists medstock_group_data_group_updated_idx
  on public.medstock_group_data (group_id, updated_at desc);
create index if not exists medstock_group_members_group_status_created_idx
  on public.medstock_group_members (group_id, status, created_at asc);
create index if not exists medstock_group_join_attempts_user_time_idx
  on public.medstock_group_join_attempts (user_id, attempted_at desc);

notify pgrst, 'reload schema';
