-- V4 non-destructive verification (run after applying 001_events_v4.sql)
-- All events remain closed for registrations until an authorized organizer enables each one.
SELECT name, status, registration_enabled, event_date FROM public.events ORDER BY created_at DESC LIMIT 20;
SELECT proname, has_function_privilege('authenticated',oid,'EXECUTE') AS logged_in,
       has_function_privilege('anon',oid,'EXECUTE') AS public_anonymous
FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'tla_v4_%' ORDER BY proname;
SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename='registrations'
  AND indexname IN ('idx_unique_active_poppo','idx_unique_active_slot');
SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public'
  AND table_name='events' AND column_name='registration_enabled';
