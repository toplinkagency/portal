-- Preserves approved schedules, execution outcomes, registrations and audit.
BEGIN;
SELECT pg_advisory_xact_lock(526074439891::bigint);
UPDATE tla_automation.engine SET enabled=false;
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname='tla-v5-event-automation';
UPDATE tla_automation.operations SET state='review',reason='Revisão após suspensão do motor',
 updated_at=clock_timestamp() WHERE state='scheduled';
COMMIT;
