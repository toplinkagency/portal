-- TLA Events V4.9.1: allow the authorized user role to evaluate the
-- event-permission predicate used by Storage RLS. This function returns
-- only a boolean; it does not expose admin data or bypass access checks.
-- Previous V4.8 hardening revoked EXECUTE from PUBLIC/anon but also from
-- authenticated, breaking banner uploads and some Storage policy paths.
GRANT EXECUTE ON FUNCTION public.tla_can_manage_event(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.tla_can_manage_event(uuid) FROM PUBLIC, anon;

DO $$
BEGIN
 IF NOT has_function_privilege('authenticated','public.tla_can_manage_event(uuid)','EXECUTE') THEN
   RAISE EXCEPTION 'Authenticated event-permission predicate not executable';
 END IF;
 IF has_function_privilege('anon','public.tla_can_manage_event(uuid)','EXECUTE') THEN
   RAISE EXCEPTION 'Anonymous event-permission predicate must remain unavailable';
 END IF;
END $$;
