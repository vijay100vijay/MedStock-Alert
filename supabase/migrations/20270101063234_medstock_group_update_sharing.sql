-- Sharing is off by default. Members must opt in separately after the
-- group administrator grants permission.
alter table public.medstock_group_members
  add column if not exists share_updates_enabled boolean not null default false;

comment on column public.medstock_group_members.share_updates_enabled is
  'Member-controlled consent to publish full supported business-record updates to all accepted members of this group. Defaults to off.';
