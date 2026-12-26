-- Google-linked accounts must have a currently verified TOTP factor as well as an AAL2 JWT.
-- This prevents stale AAL2 access tokens from remaining authorized after a factor is removed.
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
          or (
            coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
            and exists (
              select 1
              from auth.mfa_factors f
              where f.user_id = u.id
                and f.factor_type = 'totp'
                and f.status = 'verified'
            )
          )
        )
    )
    and private.is_device_session_approved();
$function$;
