-- REVIEWED RELEASE OPERATION ONLY; execute as privileged database owner after migration and capacity review.
-- The feature flag remains enforced inside process_reminders; no content is sent outside PostgreSQL.
-- Rollback: select cron.unschedule('tla-notes-reminders');
select cron.schedule('tla-notes-reminders','* * * * *',$job$select tla_notes.process_reminders(null);$job$);
