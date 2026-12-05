
-- TLA Events V4.7.1: queue categories + transactional administrative operations.
-- All administrative mutations serialize on the event row and append an audit record.
ALTER TABLE public.event_waitlist
  ADD COLUMN IF NOT EXISTS declared_category text NOT NULL DEFAULT 'public',
  ADD COLUMN IF NOT EXISTS promoted_at timestamptz,
  ADD COLUMN IF NOT EXISTS promoted_by uuid,
  ADD COLUMN IF NOT EXISTS promoted_registration_id uuid;
ALTER TABLE public.event_waitlist
  ADD CONSTRAINT event_waitlist_declared_category_check
  CHECK (declared_category IN ('tla','sponsor','public'));
ALTER TABLE public.event_waitlist DROP CONSTRAINT event_waitlist_status_check;
ALTER TABLE public.event_waitlist
  ADD CONSTRAINT event_waitlist_status_check
  CHECK (status IN ('waiting','removed','promoted'));
CREATE INDEX IF NOT EXISTS idx_waitlist_category_priority
  ON public.event_waitlist(event_id, declared_category, position)
  WHERE status='waiting';

-- Close the old access gap for accounts that are blocked / have not changed passwords.
CREATE OR REPLACE FUNCTION public.tla_can_manage_event(p_event_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT EXISTS (
   SELECT 1 FROM public.admin_users a
   WHERE a.user_id=auth.uid() AND a.is_active=true
     AND a.account_status='active'
     AND a.must_change_password=false
     AND (
       a.role='super_admin' OR
       (a.role='organizer' AND EXISTS (
         SELECT 1 FROM public.event_permissions ep
         WHERE ep.event_id=p_event_id AND ep.user_id=a.user_id AND ep.can_manage=true
       ))
     )
 );
$$;

-- Declared category is not verified membership. Public registration still uses the
-- existing API's Turnstile + rate-limit + HMAC checks.
CREATE OR REPLACE FUNCTION public.tla_v471_waitlist_join(
 p_event_id uuid,p_name text,p_poppo_id text,p_preferred_round_id uuid,
 p_declared_category text,p_rules_accepted boolean,p_flagged boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
END; $$;

CREATE OR REPLACE FUNCTION public.tla_v471_list_waitlist(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',w.id,'name',w.participant_name,'poppo_id',w.poppo_id,
   'position',w.position,'queue_rank',w.queue_rank,
   'declared_category',w.declared_category,
   'created_at',w.created_at,'preferred_round_id',w.preferred_round_id,
   'preferred_group',r.round_number,'preferred_time',r.start_time,
   'flagged',w.flagged_for_review
 ) ORDER BY w.queue_rank),'[]'::jsonb) INTO v_result
 FROM (
   SELECT w.*,row_number() OVER (
     ORDER BY CASE WHEN w.declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END,
              w.position
   ) AS queue_rank
   FROM public.event_waitlist w
   WHERE w.event_id=p_event_id AND w.status='waiting'
 ) w
 LEFT JOIN public.event_rounds r ON r.id=w.preferred_round_id;
 RETURN v_result;
END; $$;

CREATE OR REPLACE FUNCTION public.tla_v471_admin_available_slots(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'round_id',q.round_id,'round_number',q.round_number,'start_time',q.start_time,
   'category',q.category,'available',q.free
 ) ORDER BY q.round_number,q.category),'[]'::jsonb) INTO v_result
 FROM (
   SELECT r.id AS round_id,r.round_number,r.start_time,s.category,count(*)::integer AS free
   FROM public.event_rounds r JOIN public.event_slots s ON s.round_id=r.id
   WHERE r.event_id=p_event_id AND s.status='available'
     AND NOT EXISTS (
       SELECT 1 FROM public.registrations reg WHERE reg.slot_id=s.id
          AND reg.status IN ('pending','confirmed')
     )
   GROUP BY r.id,r.round_number,r.start_time,s.category
 ) q;
 RETURN v_result;
END; $$;

CREATE OR REPLACE FUNCTION public.tla_v471_admin_remove_registration(
 p_registration_id uuid,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid(); v_event uuid; v_reg record;
 v_reason text:=nullif(btrim(p_reason),'');
BEGIN
 IF v_actor IS NULL OR v_reason IS NULL OR length(v_reason) NOT BETWEEN 5 AND 500
 THEN RAISE EXCEPTION 'Motivo obrigatório (5 a 500 caracteres)'; END IF;
 SELECT event_id INTO v_event FROM public.registrations WHERE id=p_registration_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Inscrição não encontrada'; END IF;
 PERFORM 1 FROM public.events WHERE id=v_event FOR UPDATE;
 IF NOT public.tla_can_manage_event(v_event)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT reg.* INTO v_reg FROM public.registrations reg
 WHERE reg.id=p_registration_id FOR UPDATE;
 IF v_reg.status NOT IN ('pending','confirmed')
 THEN RAISE EXCEPTION 'A inscrição não está ativa'; END IF;
 UPDATE public.registrations SET status='cancelled',
  reviewed_at=now(),updated_at=now() WHERE id=p_registration_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_event,v_actor,'registration_removed_by_admin','registration',p_registration_id,
 jsonb_build_object('reason',v_reason,'slot_id',v_reg.slot_id,'round_id',v_reg.round_id,
  'category',v_reg.category,'previous_status',v_reg.status,
  'payment_status',v_reg.payment_status,
  'fee_coins',v_reg.public_fee_coins_at_registration,
  'payment_refund_automatic',false));
 RETURN jsonb_build_object('success',true,'registration_id',p_registration_id,
  'released_category',v_reg.category,'slot_id',v_reg.slot_id);
END; $$;

CREATE OR REPLACE FUNCTION public.tla_v471_admin_replace_registration(
 p_registration_id uuid,p_name text,p_poppo_id text,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid();v_event uuid;v_reg record;v_fee integer;
 v_new_id uuid;v_name text:=btrim(p_name);v_poppo text:=btrim(p_poppo_id);
 v_reason text:=nullif(btrim(p_reason),'');
BEGIN
 IF v_actor IS NULL OR v_name IS NULL OR length(v_name) NOT BETWEEN 2 AND 100
    OR v_name ~ '[[:cntrl:]]' OR v_poppo IS NULL OR v_poppo !~ '^[0-9]{1,30}$'
    OR v_reason IS NULL OR length(v_reason) NOT BETWEEN 5 AND 500
 THEN RAISE EXCEPTION 'Nome, ID ou motivo inválido';END IF;
 SELECT event_id INTO v_event FROM public.registrations WHERE id=p_registration_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Inscrição não encontrada'; END IF;
 PERFORM 1 FROM public.events WHERE id=v_event FOR UPDATE;
 IF NOT public.tla_can_manage_event(v_event)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_reg FROM public.registrations WHERE id=p_registration_id FOR UPDATE;
 IF v_reg.status NOT IN ('pending','confirmed')
 THEN RAISE EXCEPTION 'A inscrição não está ativa';END IF;
 IF v_poppo=v_reg.poppo_id THEN RAISE EXCEPTION 'Indique um novo ID Poppo';END IF;
 IF EXISTS(SELECT 1 FROM public.registrations WHERE event_id=v_event
   AND poppo_id=v_poppo AND status IN ('pending','confirmed'))
 OR EXISTS(SELECT 1 FROM public.event_waitlist WHERE event_id=v_event
   AND poppo_id=v_poppo AND status='waiting')
 THEN RAISE EXCEPTION 'ID Poppo ja inscrito ou em espera';END IF;
 SELECT registration_fee_coins INTO v_fee FROM public.events WHERE id=v_event;
 UPDATE public.registrations SET status='cancelled',reviewed_at=now(),
    updated_at=now() WHERE id=p_registration_id;
 INSERT INTO public.registrations(event_id,round_id,slot_id,poppo_id,
   participant_name,category,status,flagged_for_review,reviewed_at,
   public_fee_coins_at_registration,payment_status)
 VALUES(v_event,v_reg.round_id,v_reg.slot_id,v_poppo,v_name,
   v_reg.category,'confirmed',false,now(),
   CASE WHEN v_reg.category='public' THEN v_fee ELSE null END,
   CASE WHEN v_reg.category='public' AND v_fee IS NOT NULL THEN 'pending' ELSE null END)
 RETURNING id INTO v_new_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_event,v_actor,'registration_replaced_by_admin','registration',v_new_id,
   jsonb_build_object('reason',v_reason,'old_registration_id',p_registration_id,
     'old_poppo_id',v_reg.poppo_id,'new_poppo_id',v_poppo,
     'slot_id',v_reg.slot_id,'category',v_reg.category,
     'old_payment_status',v_reg.payment_status,
     'new_payment_status',CASE WHEN v_reg.category='public' AND v_fee IS NOT NULL
       THEN 'pending' ELSE null END,
     'participant_consent_attested',false,'payment_transferred',false));
 RETURN jsonb_build_object('success',true,'registration_id',v_new_id,
   'replaced_registration_id',p_registration_id,'category',v_reg.category);
END; $$;

CREATE OR REPLACE FUNCTION public.tla_v471_admin_promote_waitlist(
 p_waitlist_id uuid,p_round_id uuid,p_category text,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 SELECT count(*) INTO v_precedence FROM public.event_waitlist
 WHERE event_id=v_event AND status='waiting'
   AND (CASE WHEN declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END <
        CASE WHEN v_wait.declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END
     OR (CASE WHEN declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END =
         CASE WHEN v_wait.declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END
         AND position<v_wait.position));
 SELECT s.id INTO v_slot FROM public.event_slots s
 WHERE s.round_id=p_round_id AND s.category=p_category AND s.status='available'
   AND NOT EXISTS(SELECT 1 FROM public.registrations reg
    WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed'))
 ORDER BY s.position LIMIT 1 FOR UPDATE OF s SKIP LOCKED;
 IF v_slot IS NULL THEN RAISE EXCEPTION 'Sem vagas disponíveis nesta categoria';END IF;
 SELECT registration_fee_coins INTO v_fee FROM public.events WHERE id=v_event;
 -- Preserve the originally accepted rules and original waitlist position in history.
 INSERT INTO public.registrations(event_id,round_id,slot_id,poppo_id,
  participant_name,category,status,flagged_for_review,reviewed_at,
  rules_accepted_at,rules_fingerprint,public_fee_coins_at_registration,payment_status)
 VALUES(v_event,p_round_id,v_slot,v_wait.poppo_id,v_wait.participant_name,
  p_category,'confirmed',v_wait.flagged_for_review,now(),
  v_wait.rules_accepted_at,v_wait.rules_fingerprint,
  CASE WHEN p_category='public' THEN v_fee ELSE null END,
  CASE WHEN p_category='public' AND v_fee IS NOT NULL THEN 'pending' ELSE null END)
 RETURNING id INTO v_new_id;
 UPDATE public.event_waitlist SET status='promoted',promoted_at=now(),
   promoted_by=v_actor,promoted_registration_id=v_new_id,updated_at=now()
 WHERE id=p_waitlist_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_event,v_actor,'waitlist_promoted_to_registration','waitlist',p_waitlist_id,
 jsonb_build_object('reason',v_reason,'previous_position',v_wait.position,
  'declared_category',v_wait.declared_category,'assigned_category',p_category,
  'round_id',p_round_id,'slot_id',v_slot,'registration_id',v_new_id,
  'earlier_waiting_entries',v_precedence,'payment_pending',
  (p_category='public' AND v_fee IS NOT NULL)));
 RETURN jsonb_build_object('success',true,'registration_id',v_new_id,
  'category',p_category,'slot_id',v_slot,'earlier_waiting_entries',v_precedence);
END; $$;

-- Minimal privileges: only the Edge Function service role may join the public queue.
REVOKE ALL ON FUNCTION public.tla_v471_waitlist_join(uuid,text,text,uuid,text,boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v471_waitlist_join(uuid,text,text,uuid,text,boolean,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.tla_v471_list_waitlist(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v471_admin_available_slots(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v471_admin_remove_registration(uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v471_admin_replace_registration(uuid,text,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v471_admin_promote_waitlist(uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v471_list_waitlist(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v471_admin_available_slots(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v471_admin_remove_registration(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v471_admin_replace_registration(uuid,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v471_admin_promote_waitlist(uuid,uuid,text,text) TO authenticated;
