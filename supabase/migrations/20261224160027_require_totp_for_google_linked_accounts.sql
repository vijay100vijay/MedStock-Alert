-- Require an authenticator second factor for every account that has a Google identity.
-- This applies even when that same account signs in using its linked email/password credential.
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
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and (
          not coalesce(u.raw_app_meta_data->'providers' @> '["google"]'::jsonb, false)
          or coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
        )
    )
    and private.is_device_session_approved();
$function$;

-- Old pending email-based device approvals are no longer used. Invalidate them
-- so previously issued email links cannot approve a device after this change.
update public.device_approval_requests
   set status = 'expired',
       decided_at = clock_timestamp()
 where status = 'pending';
