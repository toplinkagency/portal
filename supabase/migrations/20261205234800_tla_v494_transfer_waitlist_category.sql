-- TLA Events V4.9.4 — atomic same-category transfer across event rounds.
CREATE OR REPLACE FUNCTION public.tla_v494_admin_transfer_registration(
 p_registration_id uuid,p_destination_round_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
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
 IF v_current.round_id=p_destination_round_id THEN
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
   AND s.category=v_current.category AND s.status='available'
   AND s.position<=r.capacity
   AND NOT EXISTS(SELECT 1 FROM public.registrations reg
      WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed'))
 ORDER BY s.position LIMIT 1 FOR UPDATE OF s SKIP LOCKED;
 IF v_new_slot IS NULL THEN
  RAISE EXCEPTION 'Não existem vagas livres da mesma categoria no grupo escolhido';
 END IF;
 UPDATE public.registrations
 SET round_id=p_destination_round_id,slot_id=v_new_slot,updated_at=now()
 WHERE id=p_registration_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_event,v_actor,'registration_transferred_by_admin','registration',p_registration_id,
 jsonb_build_object('old_round_id',v_current.round_id,
  'new_round_id',p_destination_round_id,'old_group',v_old_number,'new_group',v_group_number,
  'old_slot_id',v_current.slot_id,'new_slot_id',v_new_slot,'category',v_current.category,
  'payment_status_preserved',v_current.payment_status,'status_preserved',v_current.status,
  'poppo_id',v_current.poppo_id));
 RETURN jsonb_build_object('success',true,'registration_id',p_registration_id,
   'from_group',v_old_number,'to_group',v_group_number,'category',v_current.category,
   'new_slot_id',v_new_slot,'payment_status',v_current.payment_status);
END $$;
REVOKE ALL ON FUNCTION public.tla_v494_admin_transfer_registration(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tla_v494_admin_transfer_registration(uuid,uuid) TO authenticated;

-- Validate waitlist category server-side, not just in the HTML select.
CREATE OR REPLACE FUNCTION public.tla_v471_waitlist_join(p_event_id uuid, p_name text, p_poppo_id text, p_preferred_round_id uuid, p_declared_category text, p_rules_accepted boolean, p_flagged boolean DEFAULT false)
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
END; $function$;
