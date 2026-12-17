-- Do not apply until V5.9.0 is validated on a full disposable schema.
-- Keep existing cron schedules, IDs, owners and active flags. Reject drift.
begin;
do $cutover$
declare j record; count_jobs int:=0;
begin
 for j in select * from cron.job where jobname in ('tla-v5-event-automation','tla-finance-reminders','tla-notes-reminders') order by jobid loop
  count_jobs:=count_jobs+1;
  if j.username<>'postgres' or j.database<>current_database() then raise exception 'Unexpected scheduler owner or database: %',j.jobname;end if;
  case j.jobname
   when 'tla-v5-event-automation' then
    if btrim(j.command)<>'select tla_automation.tick()' then raise exception 'Automation cron changed';end if;
    perform cron.alter_job(j.jobid,command=>'select tla_operations.run_scheduled(''automation'');');
   when 'tla-finance-reminders' then
    if btrim(j.command)<>'select pg_advisory_xact_lock(173951,1); select tla_finance.sync_reminders(statement_timestamp()); delete from tla_finance.confirmations where expires_at<=clock_timestamp();' then raise exception 'Finance cron changed';end if;
    perform cron.alter_job(j.jobid,command=>'select pg_advisory_xact_lock(173951,1); select tla_operations.run_scheduled(''financeiro''); delete from tla_finance.confirmations where expires_at<=clock_timestamp();');
   when 'tla-notes-reminders' then
    if btrim(j.command)<>'select tla_notes.process_reminders(null);' then raise exception 'Notes cron changed';end if;
    perform cron.alter_job(j.jobid,command=>'select tla_operations.run_scheduled(''notes'');');
  end case;
 end loop;
 if count_jobs<>3 then raise exception 'Expected three existing scheduler jobs';end if;
end $cutover$;
commit;
