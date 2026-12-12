-- REVIEWED RELEASE OPERATION ONLY. No activation by migration.
-- Requires verified encrypted backup + separate restore rehearsal, release_ready=true and retention_enabled=true.
-- A privileged release operator sets backup_verified_at only after verifying an actual recoverable backup;
-- the job fails closed after seven days without a fresh verification.
-- No Storage objects are deleted by this job. Document deletion excludes every attachment state.
-- Rollback: select cron.unschedule('tla-notes-retention'); update tla_notes.settings set retention_enabled=false where singleton;
select cron.schedule('tla-notes-retention','15 5 * * *',$job$select tla_notes.process_retention(100);$job$);
