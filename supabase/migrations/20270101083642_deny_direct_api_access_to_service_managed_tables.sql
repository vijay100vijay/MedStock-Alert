-- These tables are accessed only through authenticated server-side functions.
-- RLS stays enabled; explicit deny policies prevent accidental exposure if table
-- grants are ever widened in the future. The service_role bypasses RLS as intended.
create policy deny_direct_api_access on public.device_approval_requests
  for all to anon, authenticated using (false) with check (false);

create policy deny_direct_api_access on public.medstock_active_sessions
  for all to anon, authenticated using (false) with check (false);

create policy deny_direct_api_access on public.medstock_crash_reports
  for all to anon, authenticated using (false) with check (false);

create policy deny_direct_api_access on public.medstock_group_data
  for all to anon, authenticated using (false) with check (false);

create policy deny_direct_api_access on public.medstock_group_join_attempts
  for all to anon, authenticated using (false) with check (false);

create policy deny_direct_api_access on public.medstock_group_members
  for all to anon, authenticated using (false) with check (false);

create policy deny_direct_api_access on public.medstock_groups
  for all to anon, authenticated using (false) with check (false);

create policy deny_direct_api_access on public.trusted_device_sessions
  for all to anon, authenticated using (false) with check (false);
