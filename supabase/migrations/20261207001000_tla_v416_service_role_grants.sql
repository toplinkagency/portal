-- Supabase 2026 now defaults newly created public tables to private.
-- Explicitly grant only backend service_role; RLS stays ON and there are no
-- policies for anon/authenticated. Fixes 403 from private hourly cron route.
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE
 public.tla_github_capacity_state,
 public.tla_github_capacity_control,
 public.tla_github_capacity_alert_state,
 public.tla_github_capacity_notifications
 TO service_role;
REVOKE ALL ON TABLE
 public.tla_github_capacity_state,
 public.tla_github_capacity_control,
 public.tla_github_capacity_alert_state,
 public.tla_github_capacity_notifications
 FROM PUBLIC, anon, authenticated;
