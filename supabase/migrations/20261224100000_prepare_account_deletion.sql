-- Server-only account cleanup used immediately before Supabase Auth deletes a user.
-- Ownership is transferred to an existing member when possible. Empty organisations
-- are removed so no orphaned organisation records remain.
create or replace function public.prepare_medstock_account_deletion(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org_id uuid;
  v_next_owner uuid;
  v_transferred integer := 0;
  v_deleted integer := 0;
begin
  if p_user_id is null then
    raise exception 'A user id is required.';
  end if;

  for v_org_id in
    select m.org_id
    from public.organization_members m
    where m.user_id = p_user_id and m.role = 'owner'
    order by m.org_id
  loop
    select m.user_id into v_next_owner
    from public.organization_members m
    where m.org_id = v_org_id and m.user_id <> p_user_id
    order by
      case m.role
        when 'admin' then 1
        when 'pharmacist' then 2
        when 'inventory_manager' then 3
        else 4
      end,
      m.joined_at asc,
      m.user_id asc
    limit 1;

    if v_next_owner is null then
      delete from public.organizations where id = v_org_id;
      v_deleted := v_deleted + 1;
    else
      update public.organization_members
      set role = 'owner'
      where org_id = v_org_id and user_id = v_next_owner;

      update public.organizations
      set created_by = v_next_owner, updated_at = now()
      where id = v_org_id;

      v_transferred := v_transferred + 1;
    end if;
  end loop;

  -- Remove account-specific notification rows before deleting the Auth user.
  delete from public.organization_notifications where user_id = p_user_id;
  delete from public.organization_members where user_id = p_user_id;

  return jsonb_build_object(
    'ownership_transferred', v_transferred,
    'empty_organisations_deleted', v_deleted
  );
end;
$function$;

revoke all on function public.prepare_medstock_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_medstock_account_deletion(uuid) to service_role;
