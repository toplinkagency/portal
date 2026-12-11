-- OPTIONAL PRODUCTION REVIEW ONLY. Never apply automatically with development drafts.
-- Requires pg_cron; scheduler must be a reviewed privileged database owner, not a browser role.
-- Confirm job output does not contain financial data. Rollback: select cron.unschedule('tla-finance-reminders');
-- No secrets, no network. Lock and reminder synchronization execute in the same transaction.
select cron.schedule('tla-finance-reminders','*/15 * * * *',
$job$select pg_advisory_xact_lock(173951,1); select tla_finance.sync_reminders(statement_timestamp()); delete from tla_finance.confirmations where expires_at<=clock_timestamp();$job$);
