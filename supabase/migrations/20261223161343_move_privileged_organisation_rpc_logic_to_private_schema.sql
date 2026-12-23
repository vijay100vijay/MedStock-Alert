-- Move privileged organisation operations into the non-exposed private schema.
-- Public RPCs remain SECURITY INVOKER wrappers so PostgREST does not expose SECURITY DEFINER logic.

create or replace function private.create_organisation_impl(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org_id uuid;
  v_name text;
begin
  if auth.uid() is null or not private.is_google_authenticated() then
    raise exception 'Only Google-authenticated users can create an organisation.';
  end if;
  v_name := nullif(trim(p_name),'');
  if v_name is null or length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'Organisation name must contain 2 to 120 characters.';
  end if;
  insert into public.organizations(name,created_by)
  values (v_name,auth.uid())
  returning id into v_org_id;
  insert into public.organization_members(org_id,user_id,role)
  values (v_org_id,auth.uid(),'owner');
  return jsonb_build_object('org_id',v_org_id,'name',v_name,'role','owner');
end;
$function$;

create or replace function private.accept_organisation_invite_impl(p_invite_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_invite public.organization_invites%rowtype;
  v_email text;
  v_name text;
begin
  if auth.uid() is null or not private.is_google_authenticated() then
    raise exception 'Only Google-authenticated users can accept an organisation invitation.';
  end if;
  v_email := lower(coalesce(auth.jwt()->>'email',''));
  select * into v_invite
  from public.organization_invites i
  where i.invite_code_hash=encode(extensions.digest(trim(coalesce(p_invite_code,'')),'sha256'),'hex')
    and i.used_at is null
    and i.expires_at>now()
    and lower(i.email)=v_email
  for update;
  if not found then
    raise exception 'Invitation is invalid, expired, already used, or belongs to another email address.';
  end if;
  insert into public.organization_members(org_id,user_id,role)
  values(v_invite.org_id,auth.uid(),v_invite.role)
  on conflict(org_id,user_id) do update set role=excluded.role;
  update public.organization_invites
  set used_at=now(),used_by=auth.uid()
  where id=v_invite.id;
  select name into v_name from public.organizations where id=v_invite.org_id;
  return jsonb_build_object('org_id',v_invite.org_id,'name',v_name,'role',v_invite.role);
end;
$function$;

create or replace function private.create_organisation_invite_impl(p_org_id uuid,p_email text,p_role text default 'staff')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_code text;
  v_email text;
  v_role text;
begin
  if auth.uid() is null or not private.can_manage_org(p_org_id) then
    raise exception 'Only a Google-authenticated organisation owner or admin can invite employees.';
  end if;
  v_email := lower(trim(coalesce(p_email,'')));
  v_role := lower(trim(coalesce(p_role,'staff')));
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Enter a valid employee email.';
  end if;
  if v_role not in ('admin','pharmacist','inventory_manager','staff') then
    raise exception 'Invalid invitation role.';
  end if;
  if v_role='admin' and not exists(
    select 1 from public.organization_members m
    where m.org_id=p_org_id and m.user_id=auth.uid() and m.role='owner'
  ) then
    raise exception 'Only the owner can invite another admin.';
  end if;
  v_code := encode(extensions.gen_random_bytes(24),'hex');
  insert into public.organization_invites(org_id,email,role,invite_code_hash,created_by)
  values(p_org_id,v_email,v_role,encode(extensions.digest(v_code,'sha256'),'hex'),auth.uid());
  return jsonb_build_object('invite_code',v_code,'email',v_email,'role',v_role,'expires_at',now()+interval '7 days');
end;
$function$;

create or replace function private.save_inventory_snapshot_impl(p_org_id uuid,p_payload jsonb,p_expected_version bigint default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_current bigint;
  v_new bigint;
  v_updated timestamptz;
begin
  if auth.uid() is null or not private.can_write_inventory(p_org_id) then
    raise exception 'You do not have permission to update this organisation inventory.';
  end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' then
    raise exception 'Inventory payload must be a JSON object.';
  end if;
  if octet_length(p_payload::text)>8000000 then
    raise exception 'Inventory snapshot exceeds the 8 MB limit. Export older history before syncing.';
  end if;
  select version into v_current from public.inventory_snapshots where org_id=p_org_id for update;
  if not found then
    if coalesce(p_expected_version,0)<>0 then
      return jsonb_build_object('ok',false,'conflict',true,'current_version',0);
    end if;
    insert into public.inventory_snapshots(org_id,payload,version,updated_by,updated_at)
    values(p_org_id,p_payload,1,auth.uid(),now())
    returning version,updated_at into v_new,v_updated;
  else
    if v_current<>coalesce(p_expected_version,0) then
      return jsonb_build_object('ok',false,'conflict',true,'current_version',v_current);
    end if;
    update public.inventory_snapshots
    set payload=p_payload,version=v_current+1,updated_by=auth.uid(),updated_at=now()
    where org_id=p_org_id
    returning version,updated_at into v_new,v_updated;
  end if;
  return jsonb_build_object('ok',true,'version',v_new,'updated_at',v_updated);
exception when unique_violation then
  select version into v_current from public.inventory_snapshots where org_id=p_org_id;
  return jsonb_build_object('ok',false,'conflict',true,'current_version',coalesce(v_current,0));
end;
$function$;

create or replace function public.create_organisation(p_name text)
returns jsonb
language sql
security invoker
set search_path = ''
as $wrapper$
  select private.create_organisation_impl(p_name);
$wrapper$;

create or replace function public.accept_organisation_invite(p_invite_code text)
returns jsonb
language sql
security invoker
set search_path = ''
as $wrapper$
  select private.accept_organisation_invite_impl(p_invite_code);
$wrapper$;

create or replace function public.create_organisation_invite(p_org_id uuid,p_email text,p_role text default 'staff')
returns jsonb
language sql
security invoker
set search_path = ''
as $wrapper$
  select private.create_organisation_invite_impl(p_org_id,p_email,p_role);
$wrapper$;

create or replace function public.save_inventory_snapshot(p_org_id uuid,p_payload jsonb,p_expected_version bigint default 0)
returns jsonb
language sql
security invoker
set search_path = ''
as $wrapper$
  select private.save_inventory_snapshot_impl(p_org_id,p_payload,p_expected_version);
$wrapper$;

revoke all on function public.create_organisation(text) from public,anon;
revoke all on function public.accept_organisation_invite(text) from public,anon;
revoke all on function public.create_organisation_invite(uuid,text,text) from public,anon;
revoke all on function public.save_inventory_snapshot(uuid,jsonb,bigint) from public,anon;
grant execute on function public.create_organisation(text) to authenticated;
grant execute on function public.accept_organisation_invite(text) to authenticated;
grant execute on function public.create_organisation_invite(uuid,text,text) to authenticated;
grant execute on function public.save_inventory_snapshot(uuid,jsonb,bigint) to authenticated;

grant usage on schema private to authenticated;
grant execute on function private.create_organisation_impl(text) to authenticated;
grant execute on function private.accept_organisation_invite_impl(text) to authenticated;
grant execute on function private.create_organisation_invite_impl(uuid,text,text) to authenticated;
grant execute on function private.save_inventory_snapshot_impl(uuid,jsonb,bigint) to authenticated;
