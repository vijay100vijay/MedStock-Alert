-- Google-only authentication and organisation-level RLS hardening.
-- Requires the original MedStock Cloud schema migration first.

create schema if not exists private;

create or replace function private.is_google_authenticated()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'provider' = 'google', false);
$function$;

revoke all on function private.is_google_authenticated() from public, anon, authenticated;

create or replace function private.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_google_authenticated()
     and exists (
       select 1 from public.organization_members m
       where m.org_id = p_org_id and m.user_id = (select auth.uid())
     );
$function$;

create or replace function private.can_manage_org(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_google_authenticated()
     and exists (
       select 1 from public.organization_members m
       where m.org_id = p_org_id
         and m.user_id = (select auth.uid())
         and m.role in ('owner','admin')
     );
$function$;

create or replace function private.can_write_inventory(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_google_authenticated()
     and exists (
       select 1 from public.organization_members m
       where m.org_id = p_org_id
         and m.user_id = (select auth.uid())
         and m.role in ('owner','admin','pharmacist','inventory_manager')
     );
$function$;

create or replace function public.create_organisation(p_name text)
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

create or replace function public.accept_organisation_invite(p_invite_code text)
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
  where i.invite_code_hash = encode(extensions.digest(trim(coalesce(p_invite_code,'')),'sha256'),'hex')
    and i.used_at is null
    and i.expires_at > now()
    and lower(i.email) = v_email
  for update;

  if not found then
    raise exception 'Invitation is invalid, expired, already used, or belongs to another email address.';
  end if;

  insert into public.organization_members(org_id,user_id,role)
  values (v_invite.org_id,auth.uid(),v_invite.role)
  on conflict(org_id,user_id) do update set role=excluded.role;

  update public.organization_invites
  set used_at=now(),used_by=auth.uid()
  where id=v_invite.id;

  select name into v_name from public.organizations where id=v_invite.org_id;

  return jsonb_build_object('org_id',v_invite.org_id,'name',v_name,'role',v_invite.role);
end;
$function$;

drop policy if exists member_read_memberships on public.organization_members;
create policy member_read_memberships
on public.organization_members
for select
to authenticated
using (
  private.is_google_authenticated()
  and (
    user_id = (select auth.uid())
    or private.can_manage_org(org_id)
  )
);

revoke all on function public.verify_medstock_scheduler_secret(text) from public, anon, authenticated;
grant execute on function public.verify_medstock_scheduler_secret(text) to service_role;
