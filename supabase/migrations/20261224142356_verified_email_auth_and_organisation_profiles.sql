-- Allow verified Google and email/password accounts to use organisation inventory.
-- Preserve tenant RLS and all existing role checks.
create or replace function private.is_google_authenticated()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    coalesce(auth.jwt()->'app_metadata'->>'provider' in ('google','email'), false)
    and exists (
      select 1 from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
    );
$function$;

create or replace function private.enforce_google_auth_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_provider text;
  v_providers jsonb;
begin
  v_provider := coalesce(new.raw_app_meta_data->>'provider','');
  v_providers := coalesce(new.raw_app_meta_data->'providers','[]'::jsonb);
  if v_provider not in ('google','email')
     or jsonb_typeof(v_providers) <> 'array'
     or jsonb_array_length(v_providers) <> 1
     or not (v_providers @> jsonb_build_array(v_provider)) then
    raise exception 'MedStock account access requires a verified Google or email account.';
  end if;
  return new;
end;
$function$;

alter table public.organizations
  add column if not exists contact_phone text,
  add column if not exists organization_type text;

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  phone text,
  updated_at timestamptz not null default now()
);
alter table public.user_profiles enable row level security;
drop policy if exists "Users can read own profile" on public.user_profiles;
create policy "Users can read own profile" on public.user_profiles
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Users can insert own profile" on public.user_profiles;
create policy "Users can insert own profile" on public.user_profiles
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Users can update own profile" on public.user_profiles;
create policy "Users can update own profile" on public.user_profiles
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function public.save_user_profile(p_full_name text, p_phone text default null)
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

create or replace function public.create_organisation_profile(
  p_name text,
  p_full_name text,
  p_phone text,
  p_organization_type text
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
  perform public.save_user_profile(p_full_name,p_phone);
  insert into public.organizations(name,created_by,contact_phone,organization_type)
  values(v_name,auth.uid(),nullif(trim(coalesce(p_phone,'')),''),v_type)
  returning id into v_org_id;
  insert into public.organization_members(org_id,user_id,role)
  values(v_org_id,auth.uid(),'owner');
  return jsonb_build_object('org_id',v_org_id,'name',v_name,'role','owner','organization_type',v_type);
end;
$function$;

revoke all on function public.save_user_profile(text,text) from public, anon;
grant execute on function public.save_user_profile(text,text) to authenticated;
revoke all on function public.create_organisation_profile(text,text,text,text) from public, anon;
grant execute on function public.create_organisation_profile(text,text,text,text) to authenticated;
