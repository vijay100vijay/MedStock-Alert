-- MedStock Groups security hardening: six-member cap and client-role denial.
-- Apply to the isolated Auth-Test project first.
create or replace function public.enforce_medstock_group_capacity()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare group_creator uuid; occupied_count integer;
begin
  select g.created_by into group_creator from public.medstock_groups as g where g.id = new.group_id for update;
  if group_creator is null then raise exception 'Group does not exist.' using errcode = '23503'; end if;
  if new.role = 'admin' then
    if new.user_id <> group_creator or new.status <> 'accepted' then raise exception 'Only the group creator can be an accepted admin.' using errcode = '42501'; end if;
  elsif new.user_id = group_creator then raise exception 'The group creator must remain the admin.' using errcode = '42501';
  end if;
  if new.status in ('accepted', 'pending') then
    select count(*) into occupied_count from public.medstock_group_members as m
     where m.group_id = new.group_id and m.user_id <> new.user_id and m.status in ('accepted', 'pending');
    if occupied_count >= 6 then raise exception 'This team has reached its six-member limit.' using errcode = '23514'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists medstock_group_capacity_guard on public.medstock_group_members;
create trigger medstock_group_capacity_guard before insert or update of group_id, user_id, role, status
on public.medstock_group_members for each row execute function public.enforce_medstock_group_capacity();
revoke all on function public.enforce_medstock_group_capacity() from public, anon, authenticated;
grant execute on function public.enforce_medstock_group_capacity() to service_role;
revoke all privileges on table public.medstock_groups, public.medstock_group_members, public.medstock_group_data, public.medstock_group_join_attempts from anon, authenticated;
