alter table public.medstock_crash_reports
  drop constraint if exists medstock_crash_reports_app_version_check;
alter table public.medstock_crash_reports
  add constraint medstock_crash_reports_app_version_check
  check (app_version ~ '^[0-9]{1,3}[.][0-9]{1,3}[.][0-9]{1,3}([+-][A-Za-z0-9.-]+)?$');
