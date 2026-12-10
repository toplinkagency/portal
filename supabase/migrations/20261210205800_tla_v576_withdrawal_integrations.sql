-- Withdrawal receipts extend the existing administrative notification table.
ALTER TABLE public.tla_event_notifications ALTER COLUMN actor_user_id DROP NOT NULL;
ALTER TABLE public.tla_event_notifications DROP CONSTRAINT tla_event_notifications_kind_check;
ALTER TABLE public.tla_event_notifications ADD CONSTRAINT tla_event_notifications_kind_check
  CHECK(kind IN ('event_completed','event_archived','withdrawal_requested'));

CREATE FUNCTION tla_withdrawal.notify_requested() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF NEW.action<>'withdrawal_requested' OR NEW.entity_type<>'withdrawal_request' THEN RETURN NEW; END IF;
 INSERT INTO public.tla_event_notifications
   (audit_log_id,recipient_user_id,event_id,actor_user_id,event_name,actor_name,kind,created_at)
 SELECT NEW.id,a.user_id,NEW.event_id,NULL,e.name,'Participante','withdrawal_requested',NEW.created_at
 FROM public.admin_users a JOIN public.events e ON e.id=NEW.event_id
 WHERE a.is_active AND a.account_status='active' AND NOT a.must_change_password
   AND (a.role='super_admin' OR (a.role='organizer' AND EXISTS(
      SELECT 1 FROM public.event_permissions ep WHERE ep.event_id=e.id
        AND ep.user_id=a.user_id AND ep.can_manage)))
 ON CONFLICT(recipient_user_id,audit_log_id) DO NOTHING;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION tla_withdrawal.notify_requested() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tla_v576_notify_requested AFTER INSERT ON public.audit_logs
 FOR EACH ROW EXECUTE FUNCTION tla_withdrawal.notify_requested();

-- Keep the old durable stream's counts unchanged. Withdrawal work is
-- returned by the permission-aware pending stream for both roles.
CREATE OR REPLACE FUNCTION public.tla_v496_notifications(p_limit integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 WHERE recipient_user_id=v_user AND read_at IS NULL AND kind<>'withdrawal_requested';
 SELECT COALESCE(jsonb_agg(jsonb_build_object(
   'id',n.id,'event_id',n.event_id,'event_name',n.event_name,
   'actor_name',n.actor_name,'kind',n.kind,'created_at',n.created_at,
   'read_at',n.read_at
 ) ORDER BY n.created_at DESC,n.id DESC),'[]'::jsonb) INTO v_list
 FROM (
   SELECT id,event_id,event_name,actor_name,kind,created_at,read_at
   FROM public.tla_event_notifications
   WHERE recipient_user_id=v_user AND kind<>'withdrawal_requested' ORDER BY created_at DESC,id DESC LIMIT p_limit
 ) n;
 RETURN jsonb_build_object('items',v_list,'unread_count',v_unread);
END $function$
;

CREATE OR REPLACE FUNCTION public.tla_v419_clear_read_notifications()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 WHERE recipient_user_id=v_user AND read_at IS NOT NULL AND kind<>'withdrawal_requested';
 GET DIAGNOSTICS v_events=ROW_COUNT;
 DELETE FROM public.tla_github_capacity_notifications
 WHERE recipient_user_id=v_user AND read_at IS NOT NULL;
 GET DIAGNOSTICS v_github=ROW_COUNT;
 RETURN jsonb_build_object('success',true,'cleared_events',v_events,'cleared_github',v_github);
END $function$
;

CREATE OR REPLACE FUNCTION public.tla_v576_pending_withdrawals() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_items jsonb; v_count bigint;
BEGIN
 IF NOT public.tla_session_allowed(false) THEN RAISE insufficient_privilege; END IF;
 SELECT count(*) INTO v_count FROM tla_withdrawal.requests w
 WHERE w.status='pending' AND public.tla_can_manage_event(w.event_id);
 SELECT coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('context',tla_withdrawal.context(x.id))
   ORDER BY x.created_at,x.id),'[]'::jsonb) INTO v_items
 FROM (
   SELECT w.id,w.event_id,e.name AS event_name,w.reason,w.status,w.created_at,
      w.registration_id,w.waitlist_entry_id,w.poppo_id,w.category,w.sponsor_id,
      w.round_id,w.round_start,w.payment_status,
      (SELECT n.read_at FROM public.audit_logs a
        JOIN public.tla_event_notifications n ON n.audit_log_id=a.id
        WHERE a.entity_id=w.id AND a.action='withdrawal_requested'
          AND n.recipient_user_id=auth.uid() LIMIT 1) AS read_at
   FROM tla_withdrawal.requests w JOIN public.events e ON e.id=w.event_id
   WHERE w.status='pending' AND public.tla_can_manage_event(w.event_id)
   ORDER BY w.created_at,w.id LIMIT 50
 ) x;
 RETURN jsonb_build_object('items',v_items,'pending_count',v_count,'summaries',coalesce((
   SELECT jsonb_agg(jsonb_build_object('event_id',x.event_id,'pending_count',x.pending_count,
      'history_count',x.history_count))
   FROM (SELECT w.event_id,count(*) FILTER(WHERE w.status='pending') AS pending_count,
       count(*) FILTER(WHERE w.status<>'pending') AS history_count
       FROM tla_withdrawal.requests w JOIN public.events e ON e.id=w.event_id
       WHERE public.tla_can_manage_event(w.event_id) GROUP BY w.event_id) x
 ),'[]'::jsonb));
END;
$$;

CREATE FUNCTION public.tla_v576_mark_withdrawal_read(p_request_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_event uuid; v_audit uuid; v_created timestamptz; v_name text;
BEGIN
 IF NOT public.tla_session_allowed(false) THEN RAISE insufficient_privilege; END IF;
 SELECT w.event_id,e.name INTO v_event,v_name FROM tla_withdrawal.requests w
 JOIN public.events e ON e.id=w.event_id WHERE w.id=p_request_id AND w.status='pending';
 IF NOT FOUND OR NOT public.tla_can_manage_event(v_event) THEN RAISE insufficient_privilege; END IF;
 SELECT id,created_at INTO v_audit,v_created FROM public.audit_logs
 WHERE event_id=v_event AND action='withdrawal_requested' AND entity_id=p_request_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Notificação indisponível'; END IF;
 INSERT INTO public.tla_event_notifications
   (audit_log_id,recipient_user_id,event_id,actor_user_id,event_name,actor_name,kind,created_at,read_at)
 VALUES(v_audit,auth.uid(),v_event,NULL,v_name,'Participante','withdrawal_requested',v_created,now())
 ON CONFLICT(recipient_user_id,audit_log_id) DO UPDATE SET read_at=coalesce(public.tla_event_notifications.read_at,excluded.read_at);
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.tla_v576_mark_withdrawal_read(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tla_v576_mark_withdrawal_read(uuid) TO authenticated;

-- Permanent event deletion already removes participant records. Preserve
-- non-content withdrawal audit metadata but redact the private request text
-- and Poppo identifier instead of retaining them indefinitely.
ALTER TABLE tla_withdrawal.requests ALTER COLUMN poppo_id DROP NOT NULL;
ALTER TABLE tla_withdrawal.requests ALTER COLUMN reason DROP NOT NULL;
ALTER TABLE tla_withdrawal.requests ADD COLUMN redacted_at timestamptz;
ALTER TABLE tla_withdrawal.requests ADD CONSTRAINT tla_withdrawal_private_content
 CHECK ((redacted_at IS NULL AND poppo_id IS NOT NULL AND reason IS NOT NULL)
   OR (redacted_at IS NOT NULL AND poppo_id IS NULL AND reason IS NULL AND rejection_reason IS NULL));
CREATE FUNCTION tla_withdrawal.redact_deleted_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 UPDATE tla_withdrawal.requests SET poppo_id=NULL,reason=NULL,rejection_reason=NULL,redacted_at=now(),
    updated_at=now(),status=CASE WHEN status='pending' THEN 'invalidated' ELSE status END,
    decided_at=CASE WHEN status='pending' THEN now() ELSE decided_at END,
    invalidation_reason=CASE WHEN status='pending' THEN 'event_deleted' ELSE invalidation_reason END
 WHERE event_id=OLD.id;
 RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION tla_withdrawal.redact_deleted_event() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tla_v576_redact_deleted_event BEFORE DELETE ON public.events
 FOR EACH ROW EXECUTE FUNCTION tla_withdrawal.redact_deleted_event();

-- Record confirmation transitions without changing registration rows or
-- introducing an independent source of truth for availability.
CREATE TABLE tla_withdrawal.confirmation_history(
  registration_id uuid PRIMARY KEY REFERENCES public.registrations(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  confirmed_ever boolean
);
ALTER TABLE tla_withdrawal.confirmation_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tla_withdrawal.confirmation_history FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX tla_withdrawal_confirmation_event ON tla_withdrawal.confirmation_history(event_id,confirmed_ever);
INSERT INTO tla_withdrawal.confirmation_history(registration_id,event_id,confirmed_ever)
 SELECT r.id,r.event_id,CASE
  WHEN r.status='confirmed' OR EXISTS(
    SELECT 1 FROM public.audit_logs a WHERE a.event_id=r.event_id AND
     ((a.entity_id=r.id AND a.action IN ('registration_approved','registration_added_by_admin'))
      OR (a.entity_id=r.id AND a.action='registration_removed_by_admin' AND a.details->>'previous_status'='confirmed')
      OR (a.action='waitlist_promoted_to_registration' AND a.details->>'registration_id'=r.id::text))) THEN true
  WHEN r.status='cancelled' THEN NULL
  ELSE false END
 FROM public.registrations r;
CREATE FUNCTION tla_withdrawal.track_confirmation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 INSERT INTO tla_withdrawal.confirmation_history AS h(registration_id,event_id,confirmed_ever)
 VALUES(NEW.id,NEW.event_id,NEW.status='confirmed')
 ON CONFLICT(registration_id) DO UPDATE SET
   confirmed_ever=CASE WHEN excluded.confirmed_ever THEN true ELSE h.confirmed_ever END;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION tla_withdrawal.track_confirmation() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tla_v576_confirmation_history AFTER INSERT OR UPDATE OF status ON public.registrations
 FOR EACH ROW EXECUTE FUNCTION tla_withdrawal.track_confirmation();

CREATE FUNCTION public.tla_v576_dashboard_metrics(p_from date DEFAULT NULL,p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_pending bigint;v_approved bigint;v_seats bigint;v_total bigint;v_withdrawn bigint;v_unknown bigint;
BEGIN
 IF NOT public.tla_session_allowed(false) THEN RAISE insufficient_privilege; END IF;
 IF (p_from IS NULL)<>(p_to IS NULL) OR p_from>p_to THEN RAISE invalid_parameter_value; END IF;
 SELECT count(*) FILTER(WHERE w.status='pending'),
   count(*) FILTER(WHERE w.status='approved' AND
     (p_from IS NULL OR (w.decided_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to)),
   coalesce(sum(w.recovered_seats) FILTER(WHERE w.status='approved' AND
     (p_from IS NULL OR (w.decided_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to)),0)
 INTO v_pending,v_approved,v_seats
 FROM tla_withdrawal.requests w JOIN public.events e ON e.id=w.event_id
 WHERE public.tla_can_manage_event(e.id);
 SELECT count(*) FILTER(WHERE h.confirmed_ever IS TRUE),
   count(*) FILTER(WHERE h.confirmed_ever IS TRUE AND EXISTS(
      SELECT 1 FROM tla_withdrawal.requests w WHERE w.registration_id=h.registration_id AND w.status='approved')),
   count(*) FILTER(WHERE h.confirmed_ever IS NULL)
 INTO v_total,v_withdrawn,v_unknown
 FROM tla_withdrawal.confirmation_history h JOIN public.events e ON e.id=h.event_id
 WHERE public.tla_can_manage_event(e.id) AND (p_from IS NULL OR e.event_date BETWEEN p_from AND p_to);
 RETURN jsonb_build_object('pending',v_pending,'approved',v_approved,'recovered_seats',v_seats,
  'cohort_confirmed',v_total,'cohort_withdrawn',v_withdrawn,'cohort_unknown',v_unknown,
  'withdrawal_rate',CASE WHEN v_total>0 AND v_unknown=0 THEN round(v_withdrawn*100.0/v_total,2) ELSE NULL END);
END;
$$;
REVOKE ALL ON FUNCTION public.tla_v576_dashboard_metrics(date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tla_v576_dashboard_metrics(date,date) TO authenticated;
