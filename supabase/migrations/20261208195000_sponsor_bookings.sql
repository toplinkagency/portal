BEGIN;
CREATE FUNCTION tla_sponsors.check_choice(ev uuid,cat text,sid uuid,require_open boolean) RETURNS void
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE mode text;
BEGIN
  SELECT sponsor_mode INTO STRICT mode FROM public.events WHERE id=ev;
  IF sid IS NOT NULL AND (cat<>'sponsor' OR mode<>'multiple' OR NOT EXISTS(
    SELECT FROM tla_sponsors.members WHERE id=sid AND event_id=ev AND id<>ev AND (NOT require_open OR is_open)))
    OR (cat='sponsor' AND (mode='none' OR (mode='multiple' AND sid IS NULL))) THEN
    RAISE EXCEPTION 'Categoria fechada ou patrocinador inválido';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.tla_sponsor_register_internal(p_event_id uuid, p_round_id uuid, p_category text, p_name text, p_poppo_id text, p_flagged boolean,p_sponsor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_category TEXT;
    v_name TEXT;
    v_poppo TEXT;
    v_capacity INTEGER;
    v_round_status TEXT;
    v_event_status TEXT;
    v_archived_at TIMESTAMPTZ;
    v_is_open BOOLEAN;
    v_registration_enabled BOOLEAN;
    v_slot_id UUID;
    v_position INTEGER;
    v_registration_id UUID;
    v_status TEXT;
BEGIN

    -- 1. Validar os dados recebidos

    v_category := lower(trim(p_category));
    v_name := trim(p_name);
    v_poppo := trim(p_poppo_id);

    IF v_category IS NULL
       OR v_category NOT IN (
           'tla', 'sponsor', 'public'
       )
       OR v_name IS NULL
       OR char_length(v_name) NOT BETWEEN 2 AND 100
       OR v_poppo IS NULL
       OR v_poppo !~ '^[0-9]{1,30}$'
    THEN
        RAISE EXCEPTION
            'Dados de inscricao invalidos';
    END IF;

    -- 2. Bloquear o estado do evento
    -- durante a inscricao

    SELECT status, archived_at, registration_enabled
    INTO v_event_status,v_archived_at,v_registration_enabled
    FROM public.events
    WHERE id = p_event_id
    FOR SHARE;

    IF v_event_status IS DISTINCT FROM 'open'
       OR v_archived_at IS NOT NULL OR v_registration_enabled IS DISTINCT FROM TRUE
    THEN
        RAISE EXCEPTION
            'Evento nao disponivel';
    END IF;

    PERFORM tla_sponsors.check_choice(p_event_id,v_category,p_sponsor_id,true);
    -- 3. Bloquear a ronda

    SELECT capacity, status
    INTO v_capacity, v_round_status
    FROM public.event_rounds
    WHERE id = p_round_id
      AND event_id = p_event_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_round_status <> 'open'
    THEN
        RAISE EXCEPTION
            'Ronda nao disponivel';
    END IF;

    -- 4. Verificar abertura da categoria

    SELECT is_open
    INTO v_is_open
    FROM public.round_category_access
    WHERE round_id = p_round_id
      AND category = v_category;

    IF v_is_open IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION
            'Categoria fechada';
    END IF;

    -- 5. Verificar inscricao duplicada

    IF EXISTS (
        SELECT 1
        FROM public.registrations
        WHERE event_id = p_event_id
          AND lower(trim(poppo_id)) = lower(v_poppo)
          AND status IN ('pending', 'confirmed')
    ) THEN
        RAISE EXCEPTION
            'ID Poppo ja inscrito';
    END IF;

    -- 6. Encontrar a primeira vaga livre

    SELECT s.id, s.position
    INTO v_slot_id, v_position
    FROM public.event_slots AS s
    WHERE s.round_id = p_round_id
      AND s.category = v_category AND s.sponsor_id IS NOT DISTINCT FROM p_sponsor_id
      AND s.status = 'available'
      AND s.position <= v_capacity
      AND NOT EXISTS (
          SELECT 1
          FROM public.registrations AS r
          WHERE r.slot_id = s.id
            AND r.status IN (
                'pending', 'confirmed'
            )
      )
    ORDER BY s.position ASC
    LIMIT 1
    FOR UPDATE OF s;

    IF v_slot_id IS NULL THEN
        RAISE EXCEPTION
            'Sem vagas disponiveis';
    END IF;

    -- 7. Determinar o estado da inscricao

    IF v_category = 'public' THEN
        v_status := 'confirmed';
    ELSE
        v_status := 'pending';
    END IF;

    -- 8. Guardar participante

    INSERT INTO public.registrations (
        event_id,
        round_id,
        slot_id,
        poppo_id,
        participant_name,
        category,
        status,
        sponsor_id,flagged_for_review
    )
    VALUES (
        p_event_id,
        p_round_id,
        v_slot_id,
        v_poppo,
        v_name,
        v_category,
        v_status,
        p_sponsor_id,COALESCE(p_flagged, FALSE)
    )
    RETURNING id INTO v_registration_id;

    -- 9. Devolver confirmacao

    RETURN jsonb_build_object(
        'registration_id', v_registration_id,
        'position', v_position,
        'status', v_status
    );

END;
$function$
;

REVOKE ALL ON FUNCTION public.tla_sponsor_register_internal(uuid,uuid,text,text,text,boolean,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_sponsor_register_internal(uuid,uuid,text,text,text,boolean,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.tla_sponsor_register(p_event_id uuid, p_round_id uuid, p_category text, p_name text, p_poppo_id text, p_flagged boolean, p_rules_accepted boolean,p_sponsor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_registration jsonb;v_rules text;v_fee integer;v_id uuid;
BEGIN
 IF p_rules_accepted IS DISTINCT FROM true THEN RAISE EXCEPTION 'É obrigatório aceitar o regulamento';END IF;
 PERFORM 1 FROM public.events WHERE id=p_event_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado';END IF;
 IF EXISTS(SELECT 1 FROM public.event_waitlist w WHERE w.event_id=p_event_id
  AND lower(btrim(w.poppo_id))=lower(btrim(p_poppo_id)) AND w.status='waiting')
 THEN RAISE EXCEPTION 'ID Poppo ja inscrito ou em espera';END IF;
 SELECT coalesce(nullif(btrim(e.rules),''),
 'Uma inscrição ativa por ID Poppo. Confirmação definitiva.'),e.registration_fee_coins
 INTO v_rules,v_fee FROM public.events e WHERE id=p_event_id;
 v_registration:=public.tla_sponsor_register_internal(p_event_id,p_round_id,p_category,p_name,p_poppo_id,p_flagged,p_sponsor_id);
 v_id:=(v_registration->>'registration_id')::uuid;
 UPDATE public.registrations SET rules_accepted_at=now(),rules_fingerprint=md5(v_rules),
 public_fee_coins_at_registration=CASE WHEN lower(p_category)='public' THEN v_fee ELSE NULL END,
 payment_status=CASE WHEN lower(p_category)='public' AND v_fee IS NOT NULL THEN 'pending' ELSE NULL END
 WHERE id=v_id AND event_id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Falha ao guardar consentimento';END IF;
 RETURN v_registration;
END $function$
;

REVOKE ALL ON FUNCTION public.tla_sponsor_register(uuid,uuid,text,text,text,boolean,boolean,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_sponsor_register(uuid,uuid,text,text,text,boolean,boolean,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.tla_sponsor_waitlist_join(p_event_id uuid, p_name text, p_poppo_id text, p_preferred_round_id uuid, p_declared_category text, p_rules_accepted boolean, p_flagged boolean,p_sponsor_id uuid,p_whatsapp text,p_contact_consent boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_event record; v_position bigint; v_id uuid;
 v_name text:=btrim(p_name); v_poppo text:=btrim(p_poppo_id);
 v_rules text; v_count bigint;
BEGIN
 IF p_rules_accepted IS DISTINCT FROM true OR p_declared_category NOT IN ('tla','sponsor','public')
    OR p_declared_category IS NULL OR v_name IS NULL
    OR length(v_name) NOT BETWEEN 2 AND 100 OR v_name ~ '[[:cntrl:]]'
    OR v_poppo IS NULL OR v_poppo !~ '^[0-9]{1,30}$'
 THEN RAISE EXCEPTION 'Dados de lista de espera invalidos'; END IF;
 SELECT * INTO v_event FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_event.archived_at IS NOT NULL OR v_event.status<>'open'
    OR v_event.waitlist_enabled IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Lista de espera indisponivel'; END IF;
 PERFORM tla_sponsors.check_choice(p_event_id,p_declared_category,p_sponsor_id,false);
 IF (p_whatsapp IS NULL) IS DISTINCT FROM (p_contact_consent IS NOT TRUE)
   OR (p_whatsapp IS NOT NULL AND p_whatsapp !~ '^\+[1-9][0-9]{6,14} actually configured with a slot in this event may join.
 IF NOT EXISTS (
   SELECT 1 FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
   WHERE r.event_id=p_event_id AND s.category=p_declared_category AND s.sponsor_id IS NOT DISTINCT FROM p_sponsor_id
     AND s.position<=r.capacity
 ) THEN
   RAISE EXCEPTION 'A categoria selecionada não tem vagas configuradas neste evento';
 END IF;
 IF p_preferred_round_id IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public.event_rounds WHERE id=p_preferred_round_id AND event_id=p_event_id
 ) THEN RAISE EXCEPTION 'Grupo de preferencia invalido'; END IF;
 IF EXISTS(SELECT 1 FROM public.registrations WHERE event_id=p_event_id
   AND lower(btrim(poppo_id))=lower(v_poppo) AND status IN ('pending','confirmed'))
 OR EXISTS(SELECT 1 FROM public.event_waitlist WHERE event_id=p_event_id
   AND lower(btrim(poppo_id))=lower(v_poppo) AND status='waiting')
 THEN RAISE EXCEPTION 'ID Poppo ja inscrito ou em espera'; END IF;
 UPDATE public.events SET waitlist_sequence=waitlist_sequence+1
 WHERE id=p_event_id RETURNING waitlist_sequence INTO v_position;
 v_rules:=coalesce(nullif(btrim(v_event.rules),''),
   'Lista de espera não garante vaga. Uma inscrição por ID Poppo.');
 INSERT INTO public.event_waitlist(event_id,participant_name,poppo_id,
    sponsor_id,preferred_round_id,position,declared_category,flagged_for_review,
    rules_accepted_at,rules_fingerprint)
 VALUES(p_event_id,v_name,v_poppo,p_sponsor_id,p_preferred_round_id,v_position,
    p_declared_category,coalesce(p_flagged,false),now(),md5(v_rules))
 RETURNING id INTO v_id;
 IF p_whatsapp IS NOT NULL THEN INSERT INTO tla_contact.waitlist_numbers(waitlist_id,e164) VALUES(v_id,p_whatsapp); END IF;
 SELECT count(*) INTO v_count FROM public.event_waitlist
 WHERE event_id=p_event_id AND status='waiting';
 RETURN jsonb_build_object('success',true,'waitlist_id',v_id,'position',v_position,
  'waiting_count',v_count,'status','waiting','declared_category',p_declared_category);
END; $function$
) THEN RAISE EXCEPTION 'Consentimento ou número inválido'; END IF;
 -- Only categories actually configured with a slot in this event may join.
 IF NOT EXISTS (
   SELECT 1 FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
   WHERE r.event_id=p_event_id AND s.category=p_declared_category
     AND s.position<=r.capacity
 ) THEN
   RAISE EXCEPTION 'A categoria selecionada não tem vagas configuradas neste evento';
 END IF;
 IF p_preferred_round_id IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public.event_rounds WHERE id=p_preferred_round_id AND event_id=p_event_id
 ) THEN RAISE EXCEPTION 'Grupo de preferencia invalido'; END IF;
 IF EXISTS(SELECT 1 FROM public.registrations WHERE event_id=p_event_id
   AND lower(btrim(poppo_id))=lower(v_poppo) AND status IN ('pending','confirmed'))
 OR EXISTS(SELECT 1 FROM public.event_waitlist WHERE event_id=p_event_id
   AND lower(btrim(poppo_id))=lower(v_poppo) AND status='waiting')
 THEN RAISE EXCEPTION 'ID Poppo ja inscrito ou em espera'; END IF;
 UPDATE public.events SET waitlist_sequence=waitlist_sequence+1
 WHERE id=p_event_id RETURNING waitlist_sequence INTO v_position;
 v_rules:=coalesce(nullif(btrim(v_event.rules),''),
   'Lista de espera não garante vaga. Uma inscrição por ID Poppo.');
 INSERT INTO public.event_waitlist(event_id,participant_name,poppo_id,
    preferred_round_id,position,declared_category,flagged_for_review,
    rules_accepted_at,rules_fingerprint)
 VALUES(p_event_id,v_name,v_poppo,p_preferred_round_id,v_position,
    p_declared_category,coalesce(p_flagged,false),now(),md5(v_rules))
 RETURNING id INTO v_id;
 SELECT count(*) INTO v_count FROM public.event_waitlist
 WHERE event_id=p_event_id AND status='waiting';
 RETURN jsonb_build_object('success',true,'waitlist_id',v_id,'position',v_position,
  'waiting_count',v_count,'status','waiting','declared_category',p_declared_category);
END; $function$
;

REVOKE ALL ON FUNCTION public.tla_sponsor_waitlist_join(uuid,text,text,uuid,text,boolean,boolean,uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_sponsor_waitlist_join(uuid,text,text,uuid,text,boolean,boolean,uuid,text,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.tla_sponsor_add_participant(p_event_id uuid, p_round_id uuid, p_category text, p_name text, p_poppo_id text, p_request_id uuid,p_sponsor_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  PERFORM tla_sponsors.check_choice(p_event_id,p_category,p_sponsor_id,false);
  SELECT * INTO prior FROM public.registrations WHERE id=p_request_id AND event_id=p_event_id;
  IF FOUND THEN
    IF prior.poppo_id=poppo AND prior.participant_name=participant AND prior.round_id=p_round_id
       AND prior.sponsor_id IS NOT DISTINCT FROM p_sponsor_id AND prior.category=p_category AND prior.status='confirmed'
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
  WHERE r.event_id=p_event_id AND r.id=p_round_id AND s.category=p_category AND s.sponsor_id IS NOT DISTINCT FROM p_sponsor_id AND s.status='available'
    AND s.position<=r.capacity AND NOT EXISTS(SELECT 1 FROM public.registrations reg WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed'))
  ORDER BY s.position LIMIT 1 FOR UPDATE OF s;
  IF chosen_slot IS NULL THEN RAISE EXCEPTION 'Sem vagas disponíveis neste grupo e categoria'; END IF;
  fee := CASE WHEN p_category='public' THEN event_row.registration_fee_coins END;
  INSERT INTO public.registrations(id,event_id,round_id,slot_id,poppo_id,participant_name,category,status,
    sponsor_id,flagged_for_review,reviewed_at,public_fee_coins_at_registration,payment_status)
  VALUES(p_request_id,p_event_id,p_round_id,chosen_slot,poppo,participant,p_category,'confirmed',p_sponsor_id,false,now(),
    fee,CASE WHEN fee IS NOT NULL THEN 'pending' END);
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(p_event_id,actor,'registration_added_by_admin','registration',p_request_id,
    jsonb_build_object('round_id',p_round_id,'sponsor_id',p_sponsor_id,'slot_id',chosen_slot,'category',p_category));
  RETURN p_request_id;
END;
$function$
;

REVOKE ALL ON FUNCTION public.tla_sponsor_add_participant(uuid,uuid,text,text,text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_sponsor_add_participant(uuid,uuid,text,text,text,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.tla_sponsor_promote_waitlist(p_waitlist_id uuid, p_round_id uuid, p_category text, p_reason text,p_sponsor_id uuid,p_change_sponsor boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_event uuid; v_wait record;
 v_slot uuid;v_new_id uuid;v_fee integer;v_precedence bigint;
 v_reason text:=nullif(btrim(p_reason),'');
BEGIN
 IF v_actor IS NULL OR p_category IS NULL OR p_category NOT IN ('tla','sponsor','public')
    OR v_reason IS NULL OR length(v_reason) NOT BETWEEN 5 AND 500
 THEN RAISE EXCEPTION 'Categoria ou motivo inválido'; END IF;
 SELECT event_id INTO v_event FROM public.event_waitlist WHERE id=p_waitlist_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Entrada da lista de espera não encontrada';END IF;
 PERFORM 1 FROM public.events WHERE id=v_event AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento arquivado ou inexistente'; END IF;
 IF NOT public.tla_can_manage_event(v_event)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT * INTO v_wait FROM public.event_waitlist
 WHERE id=p_waitlist_id FOR UPDATE;
 IF v_wait.status<>'waiting' THEN RAISE EXCEPTION 'Participante já não está na fila';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.event_rounds
     WHERE id=p_round_id AND event_id=v_event)
 THEN RAISE EXCEPTION 'Grupo de destino inválido';END IF;
 IF EXISTS(SELECT 1 FROM public.registrations WHERE event_id=v_event
   AND poppo_id=v_wait.poppo_id AND status IN ('pending','confirmed'))
 THEN RAISE EXCEPTION 'ID Poppo já inscrito';END IF;
 PERFORM tla_sponsors.check_choice(v_event,p_category,p_sponsor_id,false);
 IF v_wait.sponsor_id IS DISTINCT FROM p_sponsor_id AND p_change_sponsor IS DISTINCT FROM true THEN RAISE EXCEPTION 'Confirme a alteração de patrocinador'; END IF;
 SELECT count(*) INTO v_precedence FROM public.event_waitlist
 WHERE event_id=v_event AND status='waiting'
   AND (CASE WHEN declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END <
        CASE WHEN v_wait.declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END
     OR (CASE WHEN declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END =
         CASE WHEN v_wait.declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END
         AND position<v_wait.position));
 SELECT s.id INTO v_slot FROM public.event_slots s
 WHERE s.round_id=p_round_id AND s.category=p_category AND s.sponsor_id IS NOT DISTINCT FROM p_sponsor_id AND s.position<=(SELECT capacity FROM public.event_rounds WHERE id=p_round_id) AND s.status='available'
   AND NOT EXISTS(SELECT 1 FROM public.registrations reg
    WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed'))
 ORDER BY s.position LIMIT 1 FOR UPDATE OF s SKIP LOCKED;
 IF v_slot IS NULL THEN RAISE EXCEPTION 'Sem vagas disponíveis nesta categoria';END IF;
 SELECT registration_fee_coins INTO v_fee FROM public.events WHERE id=v_event;
 -- Preserve the originally accepted rules and original waitlist position in history.
 INSERT INTO public.registrations(event_id,round_id,slot_id,poppo_id,
  participant_name,category,sponsor_id,status,flagged_for_review,reviewed_at,
  rules_accepted_at,rules_fingerprint,public_fee_coins_at_registration,payment_status)
 VALUES(v_event,p_round_id,v_slot,v_wait.poppo_id,v_wait.participant_name,
  p_category,p_sponsor_id,'confirmed',v_wait.flagged_for_review,now(),
  v_wait.rules_accepted_at,v_wait.rules_fingerprint,
  CASE WHEN p_category='public' THEN v_fee ELSE null END,
  CASE WHEN p_category='public' AND v_fee IS NOT NULL THEN 'pending' ELSE null END)
 RETURNING id INTO v_new_id;
 UPDATE public.event_waitlist SET status='promoted',promoted_at=now(),
   promoted_by=v_actor,promoted_registration_id=v_new_id,updated_at=now()
 WHERE id=p_waitlist_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_event,v_actor,'waitlist_promoted_to_registration','waitlist',p_waitlist_id,
 jsonb_build_object('sponsor_id',p_sponsor_id,'previous_sponsor_id',v_wait.sponsor_id,'reason',v_reason,'previous_position',v_wait.position,
  'declared_category',v_wait.declared_category,'assigned_category',p_category,
  'round_id',p_round_id,'slot_id',v_slot,'registration_id',v_new_id,
  'earlier_waiting_entries',v_precedence,'payment_pending',
  (p_category='public' AND v_fee IS NOT NULL)));
 RETURN jsonb_build_object('success',true,'registration_id',v_new_id,
  'category',p_category,'slot_id',v_slot,'earlier_waiting_entries',v_precedence);
END; $function$
;

REVOKE ALL ON FUNCTION public.tla_sponsor_promote_waitlist(uuid,uuid,text,text,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_sponsor_promote_waitlist(uuid,uuid,text,text,uuid,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.tla_sponsor_replace(p_registration_id uuid, p_name text, p_poppo_id text, p_category text,p_sponsor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_actor uuid:=auth.uid(); v_event uuid; v_reg record;
 v_name text:=btrim(p_name); v_poppo text:=btrim(p_poppo_id);
 v_new_id uuid; v_new_slot uuid; v_fee integer; v_is_fee boolean;
BEGIN
 IF v_actor IS NULL OR v_name IS NULL OR length(v_name) NOT BETWEEN 2 AND 100
    OR v_name ~ '[[:cntrl:]]' OR v_poppo IS NULL OR v_poppo !~ '^[0-9]{1,30}$'
    OR p_category IS NULL OR p_category NOT IN ('tla','sponsor','public')
 THEN RAISE EXCEPTION 'Nome, ID Poppo ou categoria inválidos';END IF;
 SELECT event_id INTO v_event FROM public.registrations WHERE id=p_registration_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Inscrição não encontrada'; END IF;
 PERFORM 1 FROM public.events WHERE id=v_event AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento indisponível'; END IF;
 IF NOT public.tla_can_manage_event(v_event)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_reg FROM public.registrations WHERE id=p_registration_id FOR UPDATE;
 IF v_reg.status NOT IN ('pending','confirmed')
 THEN RAISE EXCEPTION 'A inscrição original não está ativa'; END IF;
 IF v_poppo=v_reg.poppo_id THEN RAISE EXCEPTION 'Indique um novo ID Poppo'; END IF;
 IF EXISTS(SELECT 1 FROM public.registrations WHERE event_id=v_event
   AND lower(btrim(poppo_id))=lower(v_poppo) AND status IN ('pending','confirmed'))
 OR EXISTS(SELECT 1 FROM public.event_waitlist WHERE event_id=v_event
   AND lower(btrim(poppo_id))=lower(v_poppo) AND status='waiting')
 THEN RAISE EXCEPTION 'ID Poppo já inscrito ou em espera'; END IF;
 PERFORM tla_sponsors.check_choice(v_event,p_category,p_sponsor_id,false);
 IF p_category=v_reg.category AND p_sponsor_id IS NOT DISTINCT FROM v_reg.sponsor_id THEN
   v_new_slot:=v_reg.slot_id;
   PERFORM 1 FROM public.event_slots WHERE id=v_new_slot
     AND round_id=v_reg.round_id AND category=p_category FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Vaga original incompatível'; END IF;
 ELSE
   SELECT s.id INTO v_new_slot FROM public.event_slots s
   WHERE s.round_id=v_reg.round_id AND s.category=p_category AND s.sponsor_id IS NOT DISTINCT FROM p_sponsor_id AND s.status='available'
     AND NOT EXISTS(SELECT 1 FROM public.registrations r
       WHERE r.slot_id=s.id AND r.status IN ('pending','confirmed'))
   ORDER BY s.position LIMIT 1 FOR UPDATE OF s SKIP LOCKED;
   IF v_new_slot IS NULL
   THEN RAISE EXCEPTION 'Não existem vagas livres da categoria selecionada neste grupo'; END IF;
 END IF;
 SELECT registration_fee_coins INTO v_fee FROM public.events WHERE id=v_event;
 v_is_fee:=(p_category='public' AND v_fee IS NOT NULL);
 UPDATE public.registrations SET status='cancelled',reviewed_at=now(),
    updated_at=now() WHERE id=p_registration_id;
 INSERT INTO public.registrations(event_id,round_id,slot_id,poppo_id,
   participant_name,category,sponsor_id,status,flagged_for_review,reviewed_at,
   public_fee_coins_at_registration,payment_status)
 VALUES(v_event,v_reg.round_id,v_new_slot,v_poppo,v_name,
   p_category,p_sponsor_id,'confirmed',false,now(),
   CASE WHEN p_category='public' THEN v_fee ELSE null END,
   CASE WHEN v_is_fee THEN 'pending' ELSE null END)
 RETURNING id INTO v_new_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_event,v_actor,'registration_replaced_by_admin','registration',v_new_id,
   jsonb_build_object('reason','Substituição administrativa',
     'old_registration_id',p_registration_id,
     'old_poppo_id',v_reg.poppo_id,'new_poppo_id',v_poppo,
     'old_slot_id',v_reg.slot_id,'new_slot_id',v_new_slot,
     'round_id',v_reg.round_id,'old_category',v_reg.category,
     'sponsor_id',p_sponsor_id,'new_category',p_category,'old_payment_status',v_reg.payment_status,
     'new_payment_status',CASE WHEN v_is_fee THEN 'pending' ELSE null END,
     'payment_transferred',false,'participant_consent_attested',false));
 RETURN jsonb_build_object('success',true,'registration_id',v_new_id,
   'replaced_registration_id',p_registration_id,'category',p_category,
   'new_slot_id',v_new_slot,'payment_status',
   CASE WHEN v_is_fee THEN 'pending' ELSE null END);
END $function$
;

REVOKE ALL ON FUNCTION public.tla_sponsor_replace(uuid,text,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_sponsor_replace(uuid,text,text,text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.tla_sponsor_transfer(p_registration_id uuid, p_destination_round_id uuid,p_sponsor_id uuid,p_change_sponsor boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_actor uuid:=auth.uid();
 v_event uuid;
 v_current public.registrations%ROWTYPE;
 v_new_slot uuid;
 v_group_number int;
 v_old_number int;
BEGIN
 IF v_actor IS NULL OR p_registration_id IS NULL OR p_destination_round_id IS NULL THEN
  RAISE EXCEPTION 'Dados inválidos' USING ERRCODE='22023';
 END IF;
 SELECT event_id INTO v_event FROM public.registrations WHERE id=p_registration_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Participante não encontrado'; END IF;
 -- Stable transaction locking order prevents simultaneous slot assignment races.
 PERFORM 1 FROM public.events WHERE id=v_event AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento arquivado ou inexistente'; END IF;
 IF NOT public.tla_can_manage_event(v_event) THEN
  RAISE EXCEPTION 'Sem permissão para transferir participantes' USING ERRCODE='42501';
 END IF;
 SELECT * INTO v_current FROM public.registrations
 WHERE id=p_registration_id FOR UPDATE;
 IF v_current.status NOT IN ('confirmed','pending') THEN
  RAISE EXCEPTION 'Participante já não tem inscrição ativa';
 END IF;
 IF p_change_sponsor IS DISTINCT FROM true THEN p_sponsor_id:=v_current.sponsor_id; END IF;
 PERFORM tla_sponsors.check_choice(v_event,v_current.category,p_sponsor_id,false);
 IF v_current.round_id=p_destination_round_id AND v_current.sponsor_id IS NOT DISTINCT FROM p_sponsor_id THEN
  RAISE EXCEPTION 'O participante já se encontra neste grupo';
 END IF;
 SELECT round_number INTO v_group_number FROM public.event_rounds
 WHERE id=p_destination_round_id AND event_id=v_event;
 IF NOT FOUND THEN RAISE EXCEPTION 'Grupo de destino inválido';
 END IF;
 SELECT round_number INTO v_old_number FROM public.event_rounds
 WHERE id=v_current.round_id AND event_id=v_event;
 SELECT s.id INTO v_new_slot FROM public.event_slots s
 JOIN public.event_rounds r ON r.id=s.round_id
 WHERE s.round_id=p_destination_round_id AND r.event_id=v_event
   AND s.sponsor_id IS NOT DISTINCT FROM p_sponsor_id AND s.category=v_current.category AND s.status='available'
   AND s.position<=r.capacity
   AND NOT EXISTS(SELECT 1 FROM public.registrations reg
      WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed'))
 ORDER BY s.position LIMIT 1 FOR UPDATE OF s SKIP LOCKED;
 IF v_new_slot IS NULL THEN
  RAISE EXCEPTION 'Não existem vagas livres da mesma categoria no grupo escolhido';
 END IF;
 UPDATE public.registrations
 SET sponsor_id=p_sponsor_id,round_id=p_destination_round_id,slot_id=v_new_slot,updated_at=now()
 WHERE id=p_registration_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_event,v_actor,'registration_transferred_by_admin','registration',p_registration_id,
 jsonb_build_object('old_round_id',v_current.round_id,
  'new_round_id',p_destination_round_id,'old_group',v_old_number,'new_group',v_group_number,
  'old_slot_id',v_current.slot_id,'sponsor_id',p_sponsor_id,'previous_sponsor_id',v_current.sponsor_id,'new_slot_id',v_new_slot,'category',v_current.category,
  'payment_status_preserved',v_current.payment_status,'status_preserved',v_current.status,
  'poppo_id',v_current.poppo_id));
 RETURN jsonb_build_object('success',true,'registration_id',p_registration_id,
   'from_group',v_old_number,'to_group',v_group_number,'category',v_current.category,
   'new_slot_id',v_new_slot,'payment_status',v_current.payment_status);
END $function$
;

REVOKE ALL ON FUNCTION public.tla_sponsor_transfer(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_sponsor_transfer(uuid,uuid,uuid,boolean) TO authenticated;

COMMIT;

