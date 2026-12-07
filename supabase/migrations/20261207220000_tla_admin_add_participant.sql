-- Private bookings use the same event lock and active ID/slot indexes as public sign-ups.
CREATE OR REPLACE FUNCTION public.tla_admin_add_participant(
  p_event_id uuid, p_round_id uuid, p_category text, p_name text, p_poppo_id text, p_request_id uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := auth.uid();
  participant text := btrim(regexp_replace(p_name,'[[:space:]]+',' ','g'));
  poppo text := btrim(p_poppo_id);
  event_row public.events%ROWTYPE;
  prior public.registrations%ROWTYPE;
  chosen_slot uuid;
  fee integer;
BEGIN
  IF actor IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Sem permissão para gerir este evento' USING ERRCODE='42501';
  END IF;
  IF p_request_id IS NULL OR p_round_id IS NULL OR p_category IS NULL OR p_category NOT IN ('tla','sponsor','public')
    OR participant IS NULL OR length(participant) NOT BETWEEN 2 AND 100 OR p_name ~ '[[:cntrl:]]'
    OR poppo IS NULL OR poppo !~ '^[0-9]{1,30}$' THEN
    RAISE EXCEPTION 'Verifique o nome, ID Poppo, grupo e categoria' USING ERRCODE='22023';
  END IF;
  SELECT * INTO event_row FROM public.events WHERE id=p_event_id FOR UPDATE;
  IF NOT FOUND OR event_row.archived_at IS NOT NULL OR event_row.status='completed' THEN
    RAISE EXCEPTION 'O evento está concluído, arquivado ou indisponível';
  END IF;
  SELECT * INTO prior FROM public.registrations WHERE id=p_request_id AND event_id=p_event_id;
  IF FOUND THEN
    IF prior.poppo_id=poppo AND prior.participant_name=participant AND prior.round_id=p_round_id
       AND prior.category=p_category AND prior.status='confirmed'
       AND EXISTS (SELECT 1 FROM public.audit_logs WHERE event_id=p_event_id AND entity_id=prior.id
                     AND actor_user_id=actor AND action='registration_added_by_admin') THEN
      RETURN prior.id;
    END IF;
    RAISE EXCEPTION 'Esta operação já foi processada. Atualize os participantes.';
  END IF;
  IF EXISTS(SELECT 1 FROM public.registrations WHERE event_id=p_event_id AND lower(btrim(poppo_id))=poppo
            AND status IN ('pending','confirmed')) THEN
    RAISE EXCEPTION 'Este ID Poppo já tem uma inscrição ativa neste evento';
  END IF;
  IF EXISTS(SELECT 1 FROM public.event_waitlist WHERE event_id=p_event_id AND btrim(poppo_id)=poppo AND status='waiting') THEN
    RAISE EXCEPTION 'Este ID está na lista de espera. Utilize a ação de atribuir vaga na lista.';
  END IF;
  SELECT s.id INTO chosen_slot FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
  WHERE r.event_id=p_event_id AND r.id=p_round_id AND s.category=p_category AND s.status='available'
    AND s.position<=r.capacity AND NOT EXISTS(SELECT 1 FROM public.registrations reg WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed'))
  ORDER BY s.position LIMIT 1 FOR UPDATE OF s;
  IF chosen_slot IS NULL THEN RAISE EXCEPTION 'Sem vagas disponíveis neste grupo e categoria'; END IF;
  fee := CASE WHEN p_category='public' THEN event_row.registration_fee_coins END;
  INSERT INTO public.registrations(id,event_id,round_id,slot_id,poppo_id,participant_name,category,status,
    flagged_for_review,reviewed_at,public_fee_coins_at_registration,payment_status)
  VALUES(p_request_id,p_event_id,p_round_id,chosen_slot,poppo,participant,p_category,'confirmed',false,now(),
    fee,CASE WHEN fee IS NOT NULL THEN 'pending' END);
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(p_event_id,actor,'registration_added_by_admin','registration',p_request_id,
    jsonb_build_object('round_id',p_round_id,'slot_id',chosen_slot,'category',p_category));
  RETURN p_request_id;
END;
$$;
REVOKE ALL ON FUNCTION public.tla_admin_add_participant(uuid,uuid,text,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_admin_add_participant(uuid,uuid,text,text,text,uuid) TO authenticated;
