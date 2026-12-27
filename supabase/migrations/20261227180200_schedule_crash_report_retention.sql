create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
select cron.schedule(
  'medstock-crash-reports-retention',
  '0 3 * * *',
  $$delete from public.medstock_crash_reports where created_at < now() - interval '30 days'$$
);
