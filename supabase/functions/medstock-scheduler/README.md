# MedStock scheduler

This source matches the active `medstock-scheduler` Edge Function (deployed version 9).

The database `pg_cron` worker calls this function. Gateway JWT verification is disabled because the handler authenticates the `x-cron-secret` header with the Vault-backed `verify_medstock_scheduler_secret` RPC. Do not replace this check with a hard-coded secret.

The admin key is read only from Supabase runtime environment secrets (`SUPABASE_SECRET_KEYS` or legacy `SUPABASE_SERVICE_ROLE_KEY`). Never commit those values.
