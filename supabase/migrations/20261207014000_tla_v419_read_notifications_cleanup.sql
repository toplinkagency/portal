-- TLA Events V4.19 — Super Admin-only cleanup of read notification copies.
-- Source event audit logs, event rows, current issues and unread alerts remain untouched.
CREATE OR REPLACE FUNCTION public.tla_v419_clear_read_notifications()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_user uuid:=auth.uid();
 v_events integer:=0;
 v_github integer:=0;
BEGIN
 IF v_user IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.admin_users a WHERE a.user_id=v_user
    AND a.role='super_admin' AND a.is_active=true
    AND a.account_status='active' AND a.must_change_password=false
 ) THEN
   RAISE EXCEPTION 'Acesso exclusivo ao Super Administrador' USING ERRCODE='42501';
 END IF;
 DELETE FROM public.tla_event_notifications
 WHERE recipient_user_id=v_user AND read_at IS NOT NULL;
 GET DIAGNOSTICS v_events=ROW_COUNT;
 DELETE FROM public.tla_github_capacity_notifications
 WHERE recipient_user_id=v_user AND read_at IS NOT NULL;
 GET DIAGNOSTICS v_github=ROW_COUNT;
 RETURN jsonb_build_object('success',true,'cleared_events',v_events,'cleared_github',v_github);
END $$;
REVOKE ALL ON FUNCTION public.tla_v419_clear_read_notifications()
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v419_clear_read_notifications()
 TO authenticated;
