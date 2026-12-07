-- Run after the matching dashboard build and migrations have been verified.
BEGIN;
SELECT pg_advisory_xact_lock(526074439891::bigint);
SELECT cron.schedule('tla-v5-event-automation','* * * * *','select tla_automation.tick()');
UPDATE tla_automation.engine SET enabled=true;
COMMIT;
