BEGIN;
CREATE FUNCTION tla_sponsors.metrics(ev uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'total',s.total,'available',s.free,
   'occupied',s.pending+s.confirmed,'pending',s.pending,'confirmed',s.confirmed,'waiting',w.n,'released',h.n,
   'occupancy',coalesce(round(100.0*(s.pending+s.confirmed)/nullif(s.total,0),1),0)) ORDER BY m.display_order,m.id),'[]'::jsonb)
 FROM tla_sponsors.members m JOIN public.events e ON e.id=m.event_id
 CROSS JOIN LATERAL (SELECT count(*) total,count(*) FILTER(WHERE s.status='available' AND b.id IS NULL) free,
   count(*) FILTER(WHERE b.status='pending') pending,count(*) FILTER(WHERE b.status='confirmed') confirmed
   FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id AND s.position<=r.capacity
   LEFT JOIN public.registrations b ON b.slot_id=s.id AND b.status IN ('confirmed','pending')
   WHERE r.event_id=ev AND s.category='sponsor' AND coalesce(s.sponsor_id,ev)=m.id)s
 CROSS JOIN LATERAL (SELECT count(*) n FROM public.event_waitlist w WHERE w.event_id=ev AND w.status='waiting'
   AND w.declared_category='sponsor' AND coalesce(w.sponsor_id,ev)=m.id)w
 CROSS JOIN LATERAL (SELECT count(*) n FROM public.audit_logs h WHERE h.event_id=ev AND h.action='sponsor_slot_released'
   AND h.details->>'sponsor_id'=m.id::text)h
 WHERE e.id=ev AND ((e.sponsor_mode='multiple' AND m.id<>ev) OR (e.sponsor_mode='single' AND m.id=ev))
$$;
CREATE FUNCTION public.tla_sponsor_operations(p_event_id uuid,p_action text,p_sponsor_id uuid DEFAULT NULL,p_round_id uuid DEFAULT NULL,p_slots uuid[] DEFAULT NULL,p_request_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ev public.events; ids uuid[]; seat record; n int; receipt jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT ev FROM public.events WHERE id=p_event_id FOR UPDATE;
  IF p_action='release' AND p_request_id IS NOT NULL THEN
    SELECT details INTO receipt FROM public.audit_logs WHERE event_id=ev.id AND actor_user_id=auth.uid() AND action='sponsor_release' AND entity_id=p_request_id;
    IF FOUND THEN
      IF (receipt->>'sponsor_id')::uuid IS DISTINCT FROM p_sponsor_id OR (receipt->>'round_id')::uuid IS DISTINCT FROM p_round_id OR receipt->>'selection' IS DISTINCT FROM md5(array_to_string(p_slots,',')) THEN RAISE EXCEPTION 'Pedido reutilizado para outra seleção'; END IF;
      RETURN jsonb_build_object('affected',receipt->'affected');
    END IF;
  END IF;
  IF p_action='metrics' THEN RETURN tla_sponsors.metrics(ev.id); END IF;
  IF ev.archived_at IS NOT NULL OR ev.status IN ('closed','completed') OR ev.sponsor_mode<>'multiple' THEN RAISE EXCEPTION 'Evento indisponível'; END IF;
  IF p_sponsor_id IS NOT NULL AND NOT EXISTS(SELECT FROM tla_sponsors.members WHERE id=p_sponsor_id AND event_id=ev.id AND id<>ev.id)
    OR p_round_id IS NOT NULL AND NOT EXISTS(SELECT FROM public.event_rounds WHERE id=p_round_id AND event_id=ev.id)
    THEN RAISE EXCEPTION 'Patrocinador ou grupo inválido'; END IF;
  IF p_action IN ('open','close') THEN
    IF p_action='open' AND (ev.status<>'open' OR NOT ev.registration_enabled) THEN RAISE EXCEPTION 'Inscrições gerais fechadas'; END IF;
    UPDATE tla_sponsors.members SET is_open=p_action='open',updated_at=now()
    WHERE event_id=ev.id AND id<>ev.id AND (p_sponsor_id IS NULL OR id=p_sponsor_id) AND is_open IS DISTINCT FROM (p_action='open');
    GET DIAGNOSTICS n=ROW_COUNT;
  ELSIF p_action IN ('preview','release') THEN
    SELECT coalesce(array_agg(s.id ORDER BY s.id),'{}') INTO ids FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
    WHERE r.event_id=ev.id AND (p_round_id IS NULL OR r.id=p_round_id)
      AND s.category='sponsor' AND (p_sponsor_id IS NULL OR s.sponsor_id=p_sponsor_id) AND s.status='available' AND s.position<=r.capacity
      AND NOT EXISTS(SELECT FROM public.registrations b WHERE b.slot_id=s.id AND b.status IN ('pending','confirmed'));
    IF p_action='preview' THEN RETURN to_jsonb(ids); END IF;
    IF ids IS DISTINCT FROM p_slots THEN RAISE EXCEPTION 'As vagas mudaram. Reveja a quantidade antes de confirmar.'; END IF;
    FOR seat IN SELECT id,round_id FROM public.event_slots WHERE id=ANY(ids) ORDER BY round_id,position LOOP
      PERFORM tla_automation.convert_reserved_slot(auth.uid(),ev.id,seat.round_id,seat.id);
    END LOOP;
    n:=cardinality(ids);
  ELSE RAISE EXCEPTION 'Ação inválida'; END IF;
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details) VALUES(ev.id,auth.uid(),'sponsor_'||p_action,CASE WHEN p_action='release' AND p_request_id IS NOT NULL THEN 'release_request' ELSE 'event' END,CASE WHEN p_action='release' THEN coalesce(p_request_id,ev.id) ELSE ev.id END,
    jsonb_build_object('sponsor_id',p_sponsor_id,'round_id',p_round_id,'affected',n,'selection',CASE WHEN p_action='release' THEN md5(array_to_string(p_slots,',')) END));
  RETURN jsonb_build_object('affected',n);
END $$;
REVOKE ALL ON FUNCTION public.tla_sponsor_operations(uuid,text,uuid,uuid,uuid[],uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_sponsor_operations(uuid,text,uuid,uuid,uuid[],uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.tla_v420_archive_event(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_actor uuid:=auth.uid();
 v_name text;
 v_date date;
 v_status text;
 v_archived timestamptz;
 v_metrics jsonb;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_v49_is_super_admin()
 THEN RAISE EXCEPTION 'Apenas Super Admin pode validar e arquivar'
  USING ERRCODE='42501'; END IF;
 SELECT name,event_date,status,archived_at
 INTO v_name,v_date,v_status,v_archived
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado' USING ERRCODE='P0002'; END IF;
 IF v_archived IS NOT NULL OR v_status<>'completed'
 THEN RAISE EXCEPTION 'Só é possível validar eventos concluídos e não arquivados'; END IF;

 SELECT jsonb_build_object(
   'sponsors',tla_sponsors.metrics(p_event_id),
   'rounds', (SELECT count(*) FROM public.event_rounds r WHERE r.event_id=p_event_id),
   'capacity', (SELECT coalesce(sum(r.capacity),0) FROM public.event_rounds r WHERE r.event_id=p_event_id),
   'slots', (SELECT count(*) FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id WHERE r.event_id=p_event_id),
   'registrations_total', (SELECT count(*) FROM public.registrations reg WHERE reg.event_id=p_event_id),
   'confirmed', (SELECT count(*) FROM public.registrations reg WHERE reg.event_id=p_event_id AND reg.status='confirmed'),
   'pending', (SELECT count(*) FROM public.registrations reg WHERE reg.event_id=p_event_id AND reg.status='pending'),
   'categories', (SELECT coalesce(jsonb_object_agg(category,n),'{}'::jsonb)
     FROM (SELECT reg.category,count(*) n FROM public.registrations reg
       WHERE reg.event_id=p_event_id AND reg.status='confirmed' GROUP BY reg.category) by_category),
   'public_paid', (SELECT count(*) FROM public.registrations reg
     WHERE reg.event_id=p_event_id AND reg.category='public' AND reg.payment_status='paid'),
   'public_payment_pending', (SELECT count(*) FROM public.registrations reg
     WHERE reg.event_id=p_event_id AND reg.category='public' AND reg.payment_status='pending'),
   'waitlist_total', (SELECT count(*) FROM public.event_waitlist w WHERE w.event_id=p_event_id),
   'waitlist_promoted', (SELECT count(*) FROM public.event_waitlist w WHERE w.event_id=p_event_id AND w.status='promoted')
 ) INTO v_metrics;

 INSERT INTO public.tla_event_metric_snapshots(event_id,event_name,event_date,metrics)
 VALUES(p_event_id,v_name,v_date,v_metrics)
 ON CONFLICT(event_id) DO UPDATE SET
  event_name=excluded.event_name,event_date=excluded.event_date,
  metrics=excluded.metrics,recorded_at=now();

 -- The existing archive guard forbids post-archive updates.
 -- Clear the banner reference BEFORE archiving, in the same transaction:
 -- if archive validation fails, the whole transaction is rolled back.
 UPDATE public.events
 SET event_banner_path=NULL,updated_at=now()
 WHERE id=p_event_id;
 PERFORM public.tla_archive_event(p_event_id);
 INSERT INTO public.tla_event_asset_cleanup(event_id,operation,requested_by)
 VALUES(p_event_id,'archive',v_actor)
 ON CONFLICT(event_id) DO UPDATE SET operation='archive',requested_by=v_actor,
   requested_at=now(),completed_at=NULL,last_error=NULL;
 RETURN jsonb_build_object('success',true,'event_id',p_event_id,
   'archived',true,'metrics',v_metrics,'cleanup_pending',true);
END $function$
;
CREATE OR REPLACE FUNCTION public.tla_v49_event_occupancy(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_rounds jsonb;v_total integer;v_occupied integer;v_blocked integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.events WHERE id=p_event_id)
 THEN RAISE EXCEPTION 'Evento não encontrado';END IF;
 SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'round_id', r.id,'round_number',r.round_number,'start_time',r.start_time,
      'total',coalesce(rt.total,0),'occupied',coalesce(rt.occupied,0),
      'blocked',coalesce(rt.blocked,0),
      'categories',(
        SELECT coalesce(jsonb_agg(
          jsonb_build_object(
            'category',cat.category,
            'total',coalesce(ct.total,0),
            'occupied',coalesce(ct.occupied,0),
            'blocked',coalesce(ct.blocked,0),
            'free',coalesce(ct.total,0)-coalesce(ct.occupied,0)-coalesce(ct.blocked,0)
          ) ORDER BY cat.sort_order
        ),'[]'::jsonb)
        FROM (VALUES('tla',1),('sponsor',2),('public',3))cat(category,sort_order)
        LEFT JOIN LATERAL (
          SELECT count(s.id)::integer total,
            count(reg.id)::integer occupied,
            count(*) FILTER(WHERE s.id IS NOT NULL AND s.status='blocked' AND reg.id IS NULL)::integer blocked
          FROM public.event_slots s
          LEFT JOIN public.registrations reg ON reg.slot_id=s.id AND reg.status IN ('pending','confirmed')
          WHERE s.round_id=r.id AND s.category=cat.category AND s.position<=r.capacity
        )ct ON true
      )
    ) ORDER BY r.round_number
  ),'[]'::jsonb) INTO v_rounds
 FROM public.event_rounds r
 LEFT JOIN LATERAL (
  SELECT count(s.id)::integer total,
   count(reg.id)::integer occupied,
   count(*) FILTER(WHERE s.id IS NOT NULL AND s.status='blocked' AND reg.id IS NULL)::integer blocked
  FROM public.event_slots s
  LEFT JOIN public.registrations reg ON reg.slot_id=s.id AND reg.status IN ('pending','confirmed')
  WHERE s.round_id=r.id AND s.position<=r.capacity
 )rt ON true
 WHERE r.event_id=p_event_id;
 SELECT count(s.id)::integer, count(reg.id)::integer,
    count(*) FILTER(WHERE s.status='blocked' AND reg.id IS NULL)::integer
 INTO v_total,v_occupied,v_blocked
 FROM public.event_rounds r
 JOIN public.event_slots s ON s.round_id=r.id AND s.position<=r.capacity
 LEFT JOIN public.registrations reg ON reg.slot_id=s.id AND reg.status IN ('pending','confirmed')
 WHERE r.event_id=p_event_id;
 RETURN jsonb_build_object('event_id',p_event_id,
  'total',v_total,'occupied',v_occupied,'blocked',v_blocked,
  'free',v_total-v_occupied-v_blocked,
  'percentage',CASE WHEN v_total>0 THEN round(100.0*v_occupied/v_total,1) ELSE 0 END,
  'sponsors',coalesce((SELECT s.metrics->'sponsors' FROM public.tla_event_metric_snapshots s JOIN public.events e ON e.id=s.event_id AND e.archived_at IS NOT NULL WHERE s.event_id=p_event_id),tla_sponsors.metrics(p_event_id)),'rounds',v_rounds);
END $function$
;
COMMIT;

