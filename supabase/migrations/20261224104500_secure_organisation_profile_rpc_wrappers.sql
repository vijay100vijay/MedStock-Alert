create or replace function private.save_user_profile_impl(p_full_name text, p_phone text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_name text;
begin
  if auth.uid() is null or not private.is_google_authenticated() then
    raise exception 'Sign in with a verified Google or email account first.';
  end if;
  v_name := nullif(trim(coalesce(p_full_name,'')),'');
  if v_name is null or length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'Your name must contain 2 to 120 characters.';
  end if;
  insert into public.user_profiles(user_id,full_name,phone,updated_at)
  values(auth.uid(),v_name,nullif(trim(coalesce(p_phone,'')),''),now())
  on conflict(user_id) do update
    set full_name=excluded.full_name, phone=excluded.phone, updated_at=now();
  return jsonb_build_object('ok',true,'full_name',v_name);
end;
$function$;

create or replace function public.save_user_profile(p_full_name text, p_phone text default null)
returns jsonb
language sql
set search_path = ''
as $function$
  select private.save_user_profile_impl(p_full_name,p_phone);
$function$;

create or replace function private.create_organisation_profile_impl(
  p_name text,p_full_name text,p_phone text,p_organization_type text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_org_id uuid; v_name text; v_type text;
begin
  if auth.uid() is null or not private.is_google_authenticated() then
    raise exception 'Sign in with a verified Google or email account first.';
  end if;
  v_name := nullif(trim(coalesce(p_name,'')),'');
  v_type := nullif(trim(coalesce(p_organization_type,'')),'');
  if v_name is null or length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'Organisation name must contain 2 to 120 characters.';
  end if;
  if v_type is null or v_type not in ('Retail pharmacy','Hospital pharmacy','Wholesale distributor','Clinic','Medical store','Other') then
    raise exception 'Choose a valid organisation type.';
  end if;
  perform private.save_user_profile_impl(p_full_name,p_phone);
  insert into public.organizations(name,created_by,contact_phone,organization_type)
  values(v_name,auth.uid(),nullif(trim(coalesce(p_phone,'')),''),v_type)
  returning id into v_org_id;
  insert into public.organization_members(org_id,user_id,role)
  values(v_org_id,auth.uid(),'owner');
  return jsonb_build_object('org_id',v_org_id,'name',v_name,'role','owner','organization_type',v_type);
end;
$function$;

create or replace function public.create_organisation_profile(
  p_name text,p_full_name text,p_phone text,p_organization_type text
)
returns jsonb
language sql
set search_path = ''
as $function$
  select private.create_organisation_profile_impl(p_name,p_full_name,p_phone,p_organization_type);
$function$;

revoke all on function private.save_user_profile_impl(text,text) from public, anon, authenticated;
grant execute on function private.save_user_profile_impl(text,text) to authenticated;
revoke all on function private.create_organisation_profile_impl(text,text,text,text) from public, anon, authenticated;
grant execute on function private.create_organisation_profile_impl(text,text,text,text) to authenticated;
revoke all on function public.save_user_profile(text,text) from public, anon;
grant execute on function public.save_user_profile(text,text) to authenticated;
revoke all on function public.create_organisation_profile(text,text,text,text) from public, anon;
grant execute on function public.create_organisation_profile(text,text,text,text) to authenticated;
