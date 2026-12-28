-- On rollout, retain only the latest session selected by the active-session seed.
-- This closes any legacy multi-device approvals without interrupting the retained device.
update public.trusted_device_sessions as old_session
   set revoked_at = clock_timestamp()
 where old_session.revoked_at is null
   and exists (
     select 1
       from public.medstock_active_sessions active_session
      where active_session.user_id = old_session.user_id
        and active_session.session_id <> old_session.session_id
   );
