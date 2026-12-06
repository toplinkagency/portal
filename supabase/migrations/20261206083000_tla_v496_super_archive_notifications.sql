-- TLA Events V4.9.6 — Super Admin archive and durable organizer notifications.
-- Keep archived events accessible only to active Super Administrators in the
-- existing authorized event list; organizers see active events only.
CREATE OR REPLACE FUNCTION public.tla_admin_list_events()
 RETURNS TABLE(event_id uuid, event_name text, event_slug text, event_status text, event_date date, rounds_count bigint, registrations_count bigint, archived boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
BEGIN

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Acesso nao autorizado'
            USING ERRCODE = '42501';
    END IF;

    SELECT a.role::TEXT
    INTO v_role
    FROM public.admin_users a
    WHERE a.user_id = v_user_id
      AND a.is_active = TRUE
      AND a.account_status='active'
      AND a.must_change_password=false;

    IF v_role IS NULL
       OR v_role NOT IN ('super_admin', 'organizer')
    THEN
        RAISE EXCEPTION 'Permissao administrativa necessaria'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        e.id,
        e.name::TEXT,
        e.slug::TEXT,
        e.status::TEXT,
        e.event_date::DATE,

        (
            SELECT COUNT(*)
            FROM public.event_rounds r
            WHERE r.event_id = e.id
        ),

        (
            SELECT COUNT(*)
            FROM public.registrations reg
            WHERE reg.event_id = e.id
              AND reg.status IN ('pending', 'confirmed')
        ),

        e.archived_at IS NOT NULL

    FROM public.events e

    WHERE
        v_role = 'super_admin'
        OR (
            e.archived_at IS NULL
            AND EXISTS (
                SELECT 1
                FROM public.event_permissions ep
                WHERE ep.event_id = e.id
                  AND ep.user_id = v_user_id
                  AND ep.can_manage = TRUE
            )
        )

    ORDER BY
        e.event_date DESC NULLS LAST,
        e.created_at DESC;

END;
$function$;

CREATE TABLE IF NOT EXISTS public.tla_event_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 audit_log_id uuid NOT NULL REFERENCES public.audit_logs(id) ON DELETE RESTRICT,
 recipient_user_id uuid NOT NULL REFERENCES public.admin_users(user_id) ON DELETE CASCADE,
 event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
 actor_user_id uuid NOT NULL,
 event_name text NOT NULL,
 actor_name text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('event_completed','event_archived')),
 created_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz,
 UNIQUE(recipient_user_id,audit_log_id)
);
CREATE INDEX IF NOT EXISTS tla_event_notifications_unread_idx
 ON public.tla_event_notifications(recipient_user_id,created_at DESC)
 WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS tla_event_notifications_recent_idx
 ON public.tla_event_notifications(recipient_user_id,created_at DESC);
ALTER TABLE public.tla_event_notifications ENABLE ROW LEVEL SECURITY;
-- No direct table policies. An organizer must never read/modify any notification.
REVOKE ALL ON TABLE public.tla_event_notifications FROM PUBLIC, anon,authenticated;

CREATE OR REPLACE FUNCTION public.tla_v496_capture_event_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_kind text;
 v_event_name text;
 v_actor_name text;
 v_actor_role text;
BEGIN
 IF NEW.entity_type <> 'event' OR NEW.event_id IS NULL OR NEW.actor_user_id IS NULL THEN
  RETURN NEW;
 END IF;
 IF NEW.action='event_archived' THEN
  v_kind:='event_archived';
 ELSIF NEW.action='event_status_changed'
   AND NEW.details->>'new_status'='completed' THEN
  v_kind:='event_completed';
 ELSE
  RETURN NEW;
 END IF;

 SELECT display_name,role INTO v_actor_name,v_actor_role
 FROM public.admin_users WHERE user_id=NEW.actor_user_id;
 -- An organizer's conclusion/archive is relevant to Super Administrators;
 -- don't notify the actor about their own operation.
 IF v_actor_role IS DISTINCT FROM 'organizer' THEN RETURN NEW; END IF;
 SELECT name INTO v_event_name FROM public.events WHERE id=NEW.event_id;
 IF v_event_name IS NULL THEN RETURN NEW; END IF;

 INSERT INTO public.tla_event_notifications
 (audit_log_id,recipient_user_id,event_id,actor_user_id,event_name,actor_name,kind,created_at)
 SELECT NEW.id,a.user_id,NEW.event_id,NEW.actor_user_id,v_event_name,
   COALESCE(NULLIF(v_actor_name,''),'Administrador'),v_kind,NEW.created_at
 FROM public.admin_users a
 WHERE a.role='super_admin' AND a.is_active=true
  AND a.account_status='active' AND a.must_change_password=false
  AND a.user_id <> NEW.actor_user_id
 ON CONFLICT(recipient_user_id,audit_log_id) DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tla_v496_capture_event_notification() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS tla_v496_audit_event_notification ON public.audit_logs;
CREATE TRIGGER tla_v496_audit_event_notification
 AFTER INSERT ON public.audit_logs
 FOR EACH ROW EXECUTE FUNCTION public.tla_v496_capture_event_notification();

CREATE OR REPLACE FUNCTION public.tla_v496_notifications(p_limit integer DEFAULT 40)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_user uuid:=auth.uid();
 v_list jsonb;
 v_unread bigint;
BEGIN
 IF v_user IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.admin_users a WHERE a.user_id=v_user
   AND a.role='super_admin' AND a.is_active=true
   AND a.account_status='active' AND a.must_change_password=false
 ) THEN
  RAISE EXCEPTION 'Acesso exclusivo ao Super Administrador' USING ERRCODE='42501';
 END IF;
 IF p_limit IS NULL OR p_limit<1 OR p_limit>50 THEN
  RAISE EXCEPTION 'Limite de notificacoes invalido' USING ERRCODE='22023';
 END IF;
 SELECT COUNT(*) INTO v_unread FROM public.tla_event_notifications
 WHERE recipient_user_id=v_user AND read_at IS NULL;
 SELECT COALESCE(jsonb_agg(jsonb_build_object(
   'id',n.id,'event_id',n.event_id,'event_name',n.event_name,
   'actor_name',n.actor_name,'kind',n.kind,'created_at',n.created_at,
   'read_at',n.read_at
 ) ORDER BY n.created_at DESC,n.id DESC),'[]'::jsonb) INTO v_list
 FROM (
   SELECT id,event_id,event_name,actor_name,kind,created_at,read_at
   FROM public.tla_event_notifications
   WHERE recipient_user_id=v_user ORDER BY created_at DESC,id DESC LIMIT p_limit
 ) n;
 RETURN jsonb_build_object('items',v_list,'unread_count',v_unread);
END $$;
REVOKE ALL ON FUNCTION public.tla_v496_notifications(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v496_notifications(integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.tla_v496_mark_notifications_read(p_notification_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_user uuid:=auth.uid();
 v_changed integer;
BEGIN
 IF v_user IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.admin_users a WHERE a.user_id=v_user
   AND a.role='super_admin' AND a.is_active=true
   AND a.account_status='active' AND a.must_change_password=false
 ) THEN
  RAISE EXCEPTION 'Acesso exclusivo ao Super Administrador' USING ERRCODE='42501';
 END IF;
 UPDATE public.tla_event_notifications
 SET read_at=now()
 WHERE recipient_user_id=v_user AND read_at IS NULL
   AND (p_notification_id IS NULL OR id=p_notification_id);
 GET DIAGNOSTICS v_changed=ROW_COUNT;
 RETURN jsonb_build_object('success',true,'marked',v_changed);
END $$;
REVOKE ALL ON FUNCTION public.tla_v496_mark_notifications_read(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v496_mark_notifications_read(uuid) TO authenticated;
