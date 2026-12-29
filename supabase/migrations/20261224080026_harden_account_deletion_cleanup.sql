-- Ensure all organisations created by the account are handled and invitations
-- created/used by the account are removed before Auth deletion.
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
    select distinct o.id
    from public.organizations o
    left join public.organization_members m on m.org_id = o.id
    where o.created_by = p_user_id
       or (m.user_id = p_user_id and m.role = 'owner')
    order by o.id
  loop
    select m.user_id into v_next_owner
    from public.organization_members m
    where m.org_id = v_org_id and m.user_id <> p_user_id
    order by
      case m.role
        when 'owner' then 0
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

  delete from public.organization_notifications where user_id = p_user_id;
  delete from public.organization_invites where created_by = p_user_id or used_by = p_user_id;
  delete from public.organization_members where user_id = p_user_id;

  return jsonb_build_object(
    'ownership_transferred', v_transferred,
    'empty_organisations_deleted', v_deleted
  );
end;
$function$;

revoke all on function public.prepare_medstock_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_medstock_account_deletion(uuid) to service_role;
