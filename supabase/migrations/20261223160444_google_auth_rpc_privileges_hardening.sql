
grant usage on schema private to authenticated;
grant execute on function private.is_org_member(uuid) to authenticated;
grant execute on function private.can_manage_org(uuid) to authenticated;
grant execute on function private.can_write_inventory(uuid) to authenticated;

revoke all on function public.create_organisation(text) from public, anon;
grant execute on function public.create_organisation(text) to authenticated;

revoke all on function public.create_organisation_invite(uuid,text,text) from public, anon;
grant execute on function public.create_organisation_invite(uuid,text,text) to authenticated;

revoke all on function public.accept_organisation_invite(text) from public, anon;
grant execute on function public.accept_organisation_invite(text) to authenticated;

revoke all on function public.save_inventory_snapshot(uuid,jsonb,bigint) from public, anon;
grant execute on function public.save_inventory_snapshot(uuid,jsonb,bigint) to authenticated;

revoke all on function public.verify_medstock_scheduler_secret(text) from public, anon, authenticated;
grant execute on function public.verify_medstock_scheduler_secret(text) to service_role;
