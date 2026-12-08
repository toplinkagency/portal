BEGIN;
CREATE FUNCTION public.tla_redistribute_sponsor_slots(p_event_id uuid,p_round_id uuid,p_quantities jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ev public.events; grp public.event_rounds; member record; current_ids uuid[]; free_ids uuid[];
  to_move uuid[]; new_owners uuid[]; needed integer; balance integer; i integer; changed integer:=0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT ev FROM public.events WHERE id=p_event_id FOR UPDATE;
  IF ev.sponsor_mode<>'multiple' OR ev.archived_at IS NOT NULL OR ev.status IN ('closed','completed') THEN RAISE EXCEPTION 'Não é possível editar este evento'; END IF;
  IF jsonb_typeof(p_quantities) IS DISTINCT FROM 'object' OR EXISTS(
    SELECT FROM jsonb_each_text(p_quantities) q WHERE q.value !~ '^[0-8]$'
    OR NOT EXISTS(SELECT FROM tla_sponsors.members m WHERE m.event_id=ev.id AND m.id<>ev.id AND m.id::text=q.key)
  ) THEN RAISE EXCEPTION 'Distribuição de vagas inválida'; END IF;
  IF p_round_id IS NOT NULL AND NOT EXISTS(SELECT FROM public.event_rounds WHERE id=p_round_id AND event_id=ev.id) THEN RAISE EXCEPTION 'Grupo de outro evento'; END IF;
  FOR grp IN SELECT * FROM public.event_rounds WHERE event_id=ev.id AND (p_round_id IS NULL OR id=p_round_id) ORDER BY id FOR UPDATE LOOP
    to_move:='{}'; new_owners:='{}';
    PERFORM 1 FROM public.event_slots WHERE round_id=grp.id AND category='sponsor' AND position<=grp.capacity ORDER BY position FOR UPDATE;
    FOR member IN SELECT * FROM tla_sponsors.members WHERE event_id=ev.id AND id<>ev.id ORDER BY display_order,id LOOP
      needed:=coalesce((p_quantities->>member.id::text)::integer,0);
      SELECT coalesce(array_agg(s.id ORDER BY s.position),'{}'),coalesce(array_agg(s.id ORDER BY s.position DESC)
         FILTER(WHERE s.status='available' AND NOT EXISTS(SELECT FROM public.registrations b WHERE b.slot_id=s.id AND b.status IN ('confirmed','pending'))),'{}')
        INTO current_ids,free_ids FROM public.event_slots s WHERE s.round_id=grp.id AND s.category='sponsor' AND s.position<=grp.capacity AND s.sponsor_id=member.id;
      balance:=cardinality(current_ids)-needed;
      IF balance>cardinality(free_ids) THEN RAISE EXCEPTION 'O grupo % tem vagas ocupadas de % que devem ser preservadas',grp.round_number,member.name; END IF;
      IF balance>0 THEN to_move:=to_move||free_ids[1:balance];
      ELSIF balance<0 THEN new_owners:=new_owners||array_fill(member.id,ARRAY[-balance]); END IF;
    END LOOP;
    IF cardinality(to_move)<>cardinality(new_owners) THEN RAISE EXCEPTION 'Mantenha o total de vagas Sponsor do grupo %',grp.round_number; END IF;
    FOR i IN 1..cardinality(to_move) LOOP
      UPDATE public.event_slots SET sponsor_id=new_owners[i] WHERE id=to_move[i];
    END LOOP;
    IF cardinality(to_move)>0 THEN
      INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details) VALUES(ev.id,auth.uid(),'sponsor_distribution_changed','round',grp.id,jsonb_build_object('slots',to_move,'owners',new_owners,'quantities',p_quantities));
      changed:=changed+cardinality(to_move);
    END IF;
  END LOOP;
  RETURN changed;
END $$;
REVOKE ALL ON FUNCTION public.tla_redistribute_sponsor_slots(uuid,uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_redistribute_sponsor_slots(uuid,uuid,jsonb) TO authenticated;
COMMIT;

