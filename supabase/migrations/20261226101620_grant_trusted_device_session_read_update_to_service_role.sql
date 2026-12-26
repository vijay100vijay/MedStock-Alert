-- The device-approval and account-deletion Edge Functions use the service role
-- to verify and revoke sessions. Do not grant these privileges to authenticated users.
grant select, update on table public.trusted_device_sessions to service_role;
