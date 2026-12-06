-- TLA Events V4.14 — private per-administrator view preferences.
-- No changes to event/registration/payment/business tables.
CREATE TABLE IF NOT EXISTS public.tla_admin_event_view_prefs (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  sort_key text NOT NULL DEFAULT 'upcoming'
    CHECK (sort_key IN ('upcoming','event_asc','event_desc','created_desc','created_asc','name_asc','name_desc')),
  status_filter text NOT NULL DEFAULT 'all'
    CHECK (status_filter IN ('all','draft','open','paused','closed','completed')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tla_admin_event_view_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tla_admin_event_view_prefs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tla_admin_event_view_prefs TO authenticated;

-- Identity from the JWT, plus current active admin status, not from caller-provided IDs.
CREATE POLICY tla_admin_view_read ON public.tla_admin_event_view_prefs
  FOR SELECT TO authenticated USING (
    user_id = (select auth.uid()) AND EXISTS (
      SELECT 1 FROM public.admin_users a
      WHERE a.user_id=(select auth.uid())
        AND a.role IN ('organizer','super_admin')
        AND a.is_active=true
        AND a.account_status='active'
        AND a.must_change_password=false
    )
  );
CREATE POLICY tla_admin_view_insert ON public.tla_admin_event_view_prefs
  FOR INSERT TO authenticated WITH CHECK (
    user_id = (select auth.uid()) AND EXISTS (
      SELECT 1 FROM public.admin_users a
      WHERE a.user_id=(select auth.uid())
        AND a.role IN ('organizer','super_admin')
        AND a.is_active=true
        AND a.account_status='active'
        AND a.must_change_password=false
    )
  );
CREATE POLICY tla_admin_view_update ON public.tla_admin_event_view_prefs
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) AND EXISTS (
    SELECT 1 FROM public.admin_users a WHERE a.user_id=(select auth.uid())
      AND a.role IN ('organizer','super_admin') AND a.is_active=true
      AND a.account_status='active' AND a.must_change_password=false
  ))
  WITH CHECK (user_id = (select auth.uid()) AND EXISTS (
    SELECT 1 FROM public.admin_users a WHERE a.user_id=(select auth.uid())
      AND a.role IN ('organizer','super_admin') AND a.is_active=true
      AND a.account_status='active' AND a.must_change_password=false
  ));
CREATE POLICY tla_admin_view_delete ON public.tla_admin_event_view_prefs
  FOR DELETE TO authenticated USING (
    user_id=(select auth.uid()) AND EXISTS (
      SELECT 1 FROM public.admin_users a
      WHERE a.user_id=(select auth.uid()) AND a.role IN ('organizer','super_admin')
        AND a.is_active=true AND a.account_status='active'
        AND a.must_change_password=false
    )
  );

-- Existing tla_admin_list_events has no created_at or real round start time.
-- Provide metadata separately, scoped by the *same* role + event_permissions.
-- This does not change the original RPC output contract.
CREATE OR REPLACE FUNCTION public.tla_admin_event_sort_metadata()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE v_user uuid:=auth.uid(); v_role text; v_result jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';
  END IF;
  SELECT a.role INTO v_role
    FROM public.admin_users a
    WHERE a.user_id=v_user AND a.role IN ('super_admin','organizer')
      AND a.is_active=true AND a.account_status='active'
      AND a.must_change_password=false;
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'event_id',e.id,
    'created_at',e.created_at,
    'effective_start',COALESCE((SELECT min(r.start_time)
                                FROM public.event_rounds r WHERE r.event_id=e.id),
                               e.event_date::timestamp AT TIME ZONE e.timezone_name),
    'upcoming_start',(SELECT min(r.start_time) FROM public.event_rounds r
                        WHERE r.event_id=e.id AND r.start_time>=now()),
    'event_date',e.event_date,
    'timezone',e.timezone_name
  )), '[]'::jsonb) INTO v_result
  FROM public.events e
  WHERE v_role='super_admin' OR (
    e.archived_at IS NULL AND EXISTS (
      SELECT 1 FROM public.event_permissions ep
      WHERE ep.event_id=e.id AND ep.user_id=v_user AND ep.can_manage=true
    )
  );
  RETURN v_result;
END $fn$;
REVOKE ALL ON FUNCTION public.tla_admin_event_sort_metadata() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_admin_event_sort_metadata() TO authenticated;
COMMENT ON FUNCTION public.tla_admin_event_sort_metadata() IS
 'Authorized read-only metadata for frontend sorting; role scope identical to admin event list.';
