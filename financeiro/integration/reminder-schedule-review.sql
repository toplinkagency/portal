-- OPTIONAL PRODUCTION REVIEW ONLY. Never apply automatically with the development drafts.
-- Requires pg_cron installed and an approved scheduler owner with access to tla_finance.
-- No service token, no network, no financial details in job output.
-- Rollback: select cron.unschedule('tla-finance-reminders');
-- Install only after verifying ownership, execution privileges and backup/restore.
select cron.schedule('tla-finance-reminders','*/15 * * * *',
$job$select pg_advisory_xact_lock(173951,1); select tla_finance.sync_reminders(statement_timestamp());$job$);
