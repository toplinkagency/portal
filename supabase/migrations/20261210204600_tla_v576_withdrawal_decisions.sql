-- Administrative operations for V5.7.6. No direct grants on private data.
CREATE FUNCTION tla_withdrawal.context(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$
 SELECT jsonb_build_object(
   'kind',CASE WHEN w.registration_id IS NOT NULL THEN 'registration' ELSE 'waitlist' END,
   'target_id',coalesce(w.registration_id,w.waitlist_entry_id),
   'poppo_id',coalesce(r.poppo_id,q.poppo_id),
   'participant_name',coalesce(r.participant_name,q.participant_name),
   'participation_status',coalesce(r.status,q.status),
   'round_id',coalesce(r.round_id,q.preferred_round_id),
   'round_start',g.start_time,'round_number',g.round_number,
   'category',coalesce(r.category,q.declared_category),
   'sponsor_id',coalesce(r.sponsor_id,q.sponsor_id),'sponsor_name',m.name,
   'slot_id',r.slot_id,'payment_status',r.payment_status,
   'updated_at',coalesce(r.updated_at,q.updated_at),
   'event_status',e.status,'event_archived',e.archived_at IS NOT NULL,
   'event_name',e.name)
 FROM tla_withdrawal.requests w
 LEFT JOIN public.events e ON e.id=w.live_event_id
 LEFT JOIN public.registrations r ON r.id=w.live_registration_id AND r.event_id=w.event_id
 LEFT JOIN public.event_waitlist q ON q.id=w.live_waitlist_entry_id AND q.event_id=w.event_id
 LEFT JOIN tla_sponsors.members m ON m.id=coalesce(r.sponsor_id,q.sponsor_id) AND m.event_id=w.event_id
 LEFT JOIN public.event_rounds g ON g.id=coalesce(r.round_id,q.preferred_round_id) AND g.event_id=w.event_id
 WHERE w.id=p_id;
$$;
REVOKE ALL ON FUNCTION tla_withdrawal.context(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION tla_withdrawal.invalidate(p_id uuid,p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $$
DECLARE v_event uuid;
BEGIN
 UPDATE tla_withdrawal.requests SET status='invalidated',updated_at=now(),
   decided_at=now(),decided_by=auth.uid(),invalidation_reason=p_reason
 WHERE id=p_id AND status='pending' RETURNING live_event_id INTO v_event;
 IF FOUND THEN
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(v_event,auth.uid(),'withdrawal_invalidated','withdrawal_request',p_id,
      jsonb_build_object('code',p_reason));
 END IF;
END;
$$;
REVOKE ALL ON FUNCTION tla_withdrawal.invalidate(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

-- Lock order is participation then request for invalidation. The approval
-- transaction acquires the event and participation before the request.
CREATE FUNCTION tla_withdrawal.target_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_request uuid; v_invalidate boolean;
BEGIN
 IF TG_OP='DELETE' THEN
   v_invalidate:=true;
 ELSIF TG_TABLE_NAME='registrations' THEN
   v_invalidate:=NEW.status NOT IN ('pending','confirmed')
     OR NEW.poppo_id IS DISTINCT FROM OLD.poppo_id
     OR NEW.event_id IS DISTINCT FROM OLD.event_id;
 ELSE
   v_invalidate:=NEW.status<>'waiting'
     OR NEW.poppo_id IS DISTINCT FROM OLD.poppo_id
     OR NEW.event_id IS DISTINCT FROM OLD.event_id;
 END IF;
 IF v_invalidate THEN
   FOR v_request IN SELECT id FROM tla_withdrawal.requests
     WHERE status='pending' AND
       ((TG_TABLE_NAME='registrations' AND registration_id=OLD.id)
        OR (TG_TABLE_NAME='event_waitlist' AND waitlist_entry_id=OLD.id))
     ORDER BY id
   LOOP
     PERFORM tla_withdrawal.invalidate(v_request,'participation_changed');
   END LOOP;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION tla_withdrawal.target_changed() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tla_v576_registration_changed
 BEFORE UPDATE OR DELETE ON public.registrations
 FOR EACH ROW EXECUTE FUNCTION tla_withdrawal.target_changed();
CREATE TRIGGER tla_v576_waitlist_changed
 BEFORE UPDATE OR DELETE ON public.event_waitlist
 FOR EACH ROW EXECUTE FUNCTION tla_withdrawal.target_changed();

CREATE FUNCTION tla_withdrawal.event_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_request uuid;
BEGIN
 IF NEW.status IN ('completed','draft') OR NEW.archived_at IS NOT NULL THEN
   FOR v_request IN SELECT id FROM tla_withdrawal.requests
      WHERE event_id=NEW.id AND status='pending' ORDER BY id
   LOOP
     PERFORM tla_withdrawal.invalidate(v_request,'event_unavailable');
   END LOOP;
 END IF;
 IF NEW.withdrawal_requests_enabled IS DISTINCT FROM OLD.withdrawal_requests_enabled THEN
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(NEW.id,auth.uid(),'withdrawal_setting_changed','event',NEW.id,
     jsonb_build_object('enabled',NEW.withdrawal_requests_enabled));
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION tla_withdrawal.event_changed() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tla_v576_event_changed
 AFTER UPDATE OF status,archived_at,withdrawal_requests_enabled ON public.events
 FOR EACH ROW EXECUTE FUNCTION tla_withdrawal.event_changed();

CREATE FUNCTION public.tla_v576_set_withdrawal_enabled(p_event_id uuid,p_enabled boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF NOT public.tla_session_allowed(false) OR NOT public.tla_can_manage_event(p_event_id)
    OR p_enabled IS NULL THEN RAISE insufficient_privilege; END IF;
 UPDATE public.events SET withdrawal_requests_enabled=p_enabled
   WHERE id=p_event_id AND archived_at IS NULL AND status NOT IN ('draft','completed');
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento indisponível' USING ERRCODE='22023'; END IF;
 RETURN p_enabled;
END;
$$;
REVOKE ALL ON FUNCTION public.tla_v576_set_withdrawal_enabled(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tla_v576_set_withdrawal_enabled(uuid,boolean) TO authenticated;

CREATE FUNCTION public.tla_v576_list_withdrawals(p_event_id uuid,p_history boolean DEFAULT false,p_limit integer DEFAULT 30,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_items jsonb; v_pending bigint; v_history bigint; v_enabled boolean;
BEGIN
 IF NOT public.tla_session_allowed(false) OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE insufficient_privilege; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_offset IS NULL OR p_offset<0
    OR p_history IS NULL THEN RAISE invalid_parameter_value; END IF;
 SELECT withdrawal_requests_enabled INTO v_enabled FROM public.events WHERE id=p_event_id;
 SELECT count(*) FILTER(WHERE status='pending'),count(*) FILTER(WHERE status<>'pending')
 INTO v_pending,v_history FROM tla_withdrawal.requests WHERE event_id=p_event_id;
 SELECT coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('context',tla_withdrawal.context(x.id),'decided_by_name',(SELECT a.display_name FROM public.admin_users a WHERE a.user_id=x.decided_by))
       ORDER BY CASE WHEN p_history THEN -extract(epoch FROM x.decided_at) ELSE extract(epoch FROM x.created_at) END,x.id),'[]'::jsonb)
 INTO v_items FROM (
   SELECT id,event_id,registration_id,waitlist_entry_id,poppo_id,reason,status,category,
      sponsor_id,sponsor_name,round_id,round_start,payment_status,created_at,decided_at,decided_by,
      identity_verified_at,rejection_reason,invalidation_reason,recovered_seats
   FROM tla_withdrawal.requests
   WHERE event_id=p_event_id AND (status<>'pending')=p_history
   ORDER BY CASE WHEN p_history THEN -extract(epoch FROM decided_at) ELSE extract(epoch FROM created_at) END,id
   LIMIT p_limit OFFSET p_offset
 ) x;
 RETURN jsonb_build_object('items',v_items,'pending_count',v_pending,'history_count',v_history,'enabled',v_enabled);
END;
$$;
REVOKE ALL ON FUNCTION public.tla_v576_list_withdrawals(uuid,boolean,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tla_v576_list_withdrawals(uuid,boolean,integer,integer) TO authenticated;

CREATE FUNCTION public.tla_v576_decide_withdrawal(
 p_request_id uuid,p_approve boolean,p_identity_verified boolean,p_expected_context jsonb,
 p_rejection_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_request tla_withdrawal.requests%ROWTYPE; v_event public.events%ROWTYPE;
 v_reg public.registrations%ROWTYPE; v_wait public.event_waitlist%ROWTYPE;
 v_round public.event_rounds%ROWTYPE; v_slot public.event_slots%ROWTYPE;
 v_context jsonb; v_reason text:=nullif(btrim(p_rejection_reason),'');
 v_seats smallint:=0; v_actor uuid:=auth.uid();
BEGIN
 IF v_actor IS NULL OR NOT public.tla_session_allowed(false) THEN RAISE insufficient_privilege; END IF;
 IF p_approve IS NULL OR char_length(v_reason)>300 THEN RAISE invalid_parameter_value; END IF;
 SELECT * INTO v_request FROM tla_withdrawal.requests WHERE id=p_request_id;
 IF NOT FOUND OR NOT public.tla_can_manage_event(v_request.event_id) THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO v_event FROM public.events WHERE id=v_request.event_id FOR NO KEY UPDATE;
 IF NOT FOUND OR NOT public.tla_can_manage_event(v_request.event_id) THEN RAISE insufficient_privilege; END IF;

 IF v_request.registration_id IS NOT NULL THEN
   SELECT * INTO v_reg FROM public.registrations WHERE id=v_request.registration_id AND event_id=v_event.id FOR UPDATE;
   IF FOUND THEN
     SELECT * INTO v_round FROM public.event_rounds WHERE id=v_reg.round_id AND event_id=v_event.id FOR SHARE;
     SELECT * INTO v_slot FROM public.event_slots WHERE id=v_reg.slot_id AND round_id=v_reg.round_id FOR SHARE;
   END IF;
 ELSE
   SELECT * INTO v_wait FROM public.event_waitlist WHERE id=v_request.waitlist_entry_id AND event_id=v_event.id FOR UPDATE;
 END IF;
 SELECT * INTO v_request FROM tla_withdrawal.requests WHERE id=p_request_id FOR UPDATE;
 IF v_request.status<>'pending' THEN
   RETURN jsonb_build_object('code','already_resolved','status',v_request.status);
 END IF;

 IF v_event.archived_at IS NOT NULL OR v_event.status NOT IN ('open','paused','closed')
    OR (v_request.registration_id IS NOT NULL AND
       (v_reg.id IS NULL OR btrim(v_reg.poppo_id) IS DISTINCT FROM v_request.poppo_id
        OR v_reg.status NOT IN ('pending','confirmed') OR v_round.id IS NULL
        OR v_round.start_time<=clock_timestamp()))
    OR (v_request.waitlist_entry_id IS NOT NULL AND
       (v_wait.id IS NULL OR btrim(v_wait.poppo_id) IS DISTINCT FROM v_request.poppo_id
        OR v_wait.status<>'waiting' OR NOT EXISTS (SELECT 1 FROM public.event_rounds
          WHERE event_id=v_event.id AND start_time>clock_timestamp()))) THEN
   PERFORM tla_withdrawal.invalidate(p_request_id,'participation_no_longer_eligible');
   RETURN jsonb_build_object('code','invalidated','status','invalidated');
 END IF;

 v_context:=tla_withdrawal.context(p_request_id);
 IF p_expected_context IS DISTINCT FROM v_context THEN
   RETURN jsonb_build_object('code','stale_context','context',v_context);
 END IF;

 IF p_approve THEN
   IF p_identity_verified IS DISTINCT FROM true THEN RAISE insufficient_privilege; END IF;
   -- Set the final request state before invoking the shared removal operation
   -- so its invalidation trigger does not invalidate this same approval.
   -- Any failure rolls both changes and the audit back in the same transaction.
   UPDATE tla_withdrawal.requests SET status='approved',decided_at=now(),updated_at=now(),
      decided_by=v_actor,identity_verified_at=now(),
      category=coalesce(v_reg.category,v_wait.declared_category),
      sponsor_id=coalesce(v_reg.sponsor_id,v_wait.sponsor_id),sponsor_name=v_context->>'sponsor_name',
      round_id=coalesce(v_reg.round_id,v_wait.preferred_round_id),
      round_start=(v_context->>'round_start')::timestamptz,payment_status=v_reg.payment_status
   WHERE id=p_request_id;
   IF v_reg.id IS NOT NULL THEN
     PERFORM public.tla_v471_admin_remove_registration(v_reg.id,'Desistência confirmada pela organização');
     -- A cancelled registration frees its existing slot only if that slot
     -- remains in the group's configured capacity and is usable.
     IF v_slot.id IS NOT NULL AND v_slot.status='available'
        AND v_slot.position<=v_round.capacity
        AND NOT EXISTS(SELECT 1 FROM public.registrations
                       WHERE slot_id=v_slot.id AND status IN ('pending','confirmed')) THEN
       v_seats:=1;
     END IF;
   ELSE
     PERFORM public.tla_v47_remove_waitlist(v_wait.id,'Desistência confirmada pela organização');
   END IF;
   UPDATE tla_withdrawal.requests SET recovered_seats=v_seats WHERE id=p_request_id;
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(v_event.id,v_actor,'withdrawal_approved','withdrawal_request',p_request_id,
     jsonb_build_object('identity_verified',true,'recovered_seats',v_seats,'refund_automatic',false));
   RETURN jsonb_build_object('code','approved','status','approved','recovered_seats',v_seats);
 ELSE
   UPDATE tla_withdrawal.requests SET status='rejected',decided_at=now(),updated_at=now(),
      decided_by=v_actor,rejection_reason=v_reason WHERE id=p_request_id;
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(v_event.id,v_actor,'withdrawal_rejected','withdrawal_request',p_request_id,'{}'::jsonb);
   RETURN jsonb_build_object('code','rejected','status','rejected','recovered_seats',0);
 END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.tla_v576_decide_withdrawal(uuid,boolean,boolean,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tla_v576_decide_withdrawal(uuid,boolean,boolean,jsonb,text) TO authenticated;

-- Pending work shares the existing notifications refresh rather than adding
-- polling or a second persistent notification system.
CREATE FUNCTION public.tla_v576_pending_withdrawals() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF NOT public.tla_session_allowed(false) THEN RAISE insufficient_privilege; END IF;
 RETURN coalesce((
   SELECT jsonb_agg(jsonb_build_object('event_id',x.event_id,'event_name',x.event_name,
      'pending_count',x.pending_count) ORDER BY x.event_name)
   FROM (
     SELECT r.event_id,e.name AS event_name,count(*) AS pending_count
     FROM tla_withdrawal.requests r JOIN public.events e ON e.id=r.event_id
     WHERE r.status='pending' AND public.tla_can_manage_event(r.event_id)
     GROUP BY r.event_id,e.name
   ) x
 ),'[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.tla_v576_pending_withdrawals() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tla_v576_pending_withdrawals() TO authenticated;
