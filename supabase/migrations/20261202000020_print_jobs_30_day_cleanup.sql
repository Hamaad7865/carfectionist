-- Print jobs are a working log, not a record (owner, 2026-12-02): Settings → Printing lists
-- them so a failed print can be retried, and anything older than 30 days is deleted.
-- The document itself is untouched — only the "this was sent to the printer" row goes.
--
-- Housekeeping only (no business rule), so a nightly pg_cron delete is enough. The web app's
-- /api/cron/run heartbeat is not scheduled on this project, so it is not relied on here.

create index if not exists idx_print_jobs_created on public.print_jobs(created_at);

do $$
begin
  perform cron.unschedule('delete-old-print-jobs')
   where exists (select 1 from cron.job where jobname = 'delete-old-print-jobs');
exception when others then
  null;
end $$;

-- 22:30 UTC = 02:30 in Mauritius, when nothing is printing.
select cron.schedule(
  'delete-old-print-jobs',
  '30 22 * * *',
  $$ delete from public.print_jobs where created_at < now() - interval '30 days' $$
);
