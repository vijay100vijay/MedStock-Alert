-- Support membership lists, shared-record lookup and invitation-code rate limiting.
create index if not exists medstock_group_members_group_status_created_idx
  on public.medstock_group_members (group_id,status,created_at);

create index if not exists medstock_group_members_user_status_idx
  on public.medstock_group_members (user_id,status,created_at desc);

create index if not exists medstock_group_data_group_updated_idx
  on public.medstock_group_data (group_id,updated_at desc);

create index if not exists medstock_group_join_attempts_user_time_idx
  on public.medstock_group_join_attempts (user_id,attempted_at desc);
