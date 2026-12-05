-- TLA Events V4.8.1: active-only roster, category-aware substitution and event edits.
-- No participant records or historical audit rows are deleted.
CREATE OR REPLACE FUNCTION public.tla_admin_list_registrations(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;
BEGIN
    -- Validar a permissao administrativa
    -- para o evento solicitado.

    IF p_event_id IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN
        RAISE EXCEPTION 'Acesso nao autorizado'
          USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'registration_id', reg.id,
                'participant_name', reg.participant_name,
                'poppo_id', reg.poppo_id,
                'category', reg.category,
                'status', reg.status,
                'round_number', r.round_number,
                'round_start_time', r.start_time,
                'position', s.position,
                'payment_status', reg.payment_status,
                'public_fee_coins_at_registration', reg.public_fee_coins_at_registration,
                'current_public_fee_coins', (SELECT e.registration_fee_coins FROM public.events e WHERE e.id=reg.event_id),
                'flagged', reg.flagged_for_review,
                'created_at', reg.created_at
            )
            ORDER BY
                CASE WHEN reg.status = 'pending'
                     THEN 0 ELSE 1 END,
                r.round_number,
                s.position
        ),
        '[]'::jsonb
    )
    INTO v_result
    FROM public.registrations reg
    JOIN public.event_rounds r
      ON r.id = reg.round_id
     AND r.event_id = reg.event_id
    JOIN public.event_slots s
      ON s.id = reg.slot_id
    WHERE reg.event_id = p_event_id AND reg.status IN ('pending','confirmed');

    RETURN v_result;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.tla_v481_admin_remove_registration(
  p_registration_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
  RETURN public.tla_v471_admin_remove_registration(
    p_registration_id, 'Remoção administrativa confirmada'
  );
END $$;

CREATE OR REPLACE FUNCTION public.tla_v481_admin_replace_registration(
  p_registration_id uuid, p_name text, p_poppo_id text, p_category text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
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
 IF p_category=v_reg.category THEN
   v_new_slot:=v_reg.slot_id;
   PERFORM 1 FROM public.event_slots WHERE id=v_new_slot
     AND round_id=v_reg.round_id AND category=p_category FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Vaga original incompatível'; END IF;
 ELSE
   SELECT s.id INTO v_new_slot FROM public.event_slots s
   WHERE s.round_id=v_reg.round_id AND s.category=p_category AND s.status='available'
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
   participant_name,category,status,flagged_for_review,reviewed_at,
   public_fee_coins_at_registration,payment_status)
 VALUES(v_event,v_reg.round_id,v_new_slot,v_poppo,v_name,
   p_category,'confirmed',false,now(),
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
     'new_category',p_category,'old_payment_status',v_reg.payment_status,
     'new_payment_status',CASE WHEN v_is_fee THEN 'pending' ELSE null END,
     'payment_transferred',false,'participant_consent_attested',false));
 RETURN jsonb_build_object('success',true,'registration_id',v_new_id,
   'replaced_registration_id',p_registration_id,'category',p_category,
   'new_slot_id',v_new_slot,'payment_status',
   CASE WHEN v_is_fee THEN 'pending' ELSE null END);
END $$;

CREATE OR REPLACE FUNCTION public.tla_v481_release_all_groups(
 p_event_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_actor uuid:=auth.uid(); v_round record; v_result jsonb;
 v_total integer:=0; v_groups integer:=0;v_status text;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT status INTO v_status FROM public.events
 WHERE id=p_event_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND OR v_status<>'open'
 THEN RAISE EXCEPTION 'O evento tem de estar aberto';END IF;
 FOR v_round IN
   SELECT id FROM public.event_rounds WHERE event_id=p_event_id
   ORDER BY round_number FOR UPDATE
 LOOP
   v_result:=public.tla_v45_release_group(p_event_id,v_round.id);
   v_total:=v_total+coalesce((v_result->>'released')::integer,0);
   v_groups:=v_groups+1;
 END LOOP;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(p_event_id,v_actor,'all_groups_free_slots_released','event',p_event_id,
  jsonb_build_object('released',v_total,'groups_checked',v_groups));
 RETURN jsonb_build_object('success',true,'released',v_total,'groups_checked',v_groups);
END $$;

CREATE OR REPLACE FUNCTION public.tla_v481_update_event_details(
 p_event_id uuid,p_event_date date,p_name text,p_description text,
 p_host_name text,p_host_poppo_id text,p_prize_description text,
 p_sponsors text,p_rules text,p_whatsapp_url text,
 p_registration_fee_coins integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_actor uuid:=auth.uid();v_old_date date;v_tz text;v_archived timestamptz;
 v_status text;v_changed integer:=0;v_reg_count integer:=0;v_is_super boolean;
 v_result jsonb;
BEGIN
 SELECT EXISTS(SELECT 1 FROM public.admin_users a WHERE a.user_id=v_actor
  AND a.role='super_admin' AND a.is_active=true
  AND a.account_status='active' AND a.must_change_password=false)
 INTO v_is_super;
 IF v_actor IS NULL OR v_is_super IS DISTINCT FROM true
    OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Apenas o Super Administrador pode alterar os dados completos do evento'
   USING ERRCODE='42501'; END IF;
 IF p_event_date IS NULL OR p_event_date<'2000-01-01'::date
    OR p_event_date>'2100-12-31'::date
 THEN RAISE EXCEPTION 'Data do evento inválida';END IF;
 SELECT event_date,timezone_name,status,archived_at
 INTO v_old_date,v_tz,v_status,v_archived
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_archived IS NOT NULL OR v_status='completed'
 THEN RAISE EXCEPTION 'Evento arquivado ou concluído';END IF;
 v_result:=public.tla_v45_update_event(p_event_id,p_name,p_description,
   p_host_name,p_host_poppo_id,p_prize_description,p_sponsors,p_rules,
   p_whatsapp_url,p_registration_fee_coins);
 IF v_result->>'success' <> 'true' THEN RAISE EXCEPTION 'Alteração não confirmada';END IF;
 IF p_event_date IS DISTINCT FROM v_old_date THEN
   SELECT count(*) INTO v_reg_count FROM public.registrations
     WHERE event_id=p_event_id AND status IN ('pending','confirmed');
   UPDATE public.event_rounds r SET
    start_time=((r.start_time AT TIME ZONE coalesce(v_tz,'America/Sao_Paulo'))
       + ((p_event_date-v_old_date)*interval '1 day'))
       AT TIME ZONE coalesce(v_tz,'America/Sao_Paulo')
   WHERE r.event_id=p_event_id;
   GET DIAGNOSTICS v_changed=ROW_COUNT;
   UPDATE public.events SET event_date=p_event_date,updated_at=now()
    WHERE id=p_event_id;
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(p_event_id,v_actor,'event_date_rescheduled','event',p_event_id,
     jsonb_build_object('old_date',v_old_date,'new_date',p_event_date,
       'groups_shifted',v_changed,'affected_active_registrations',v_reg_count,
       'timezone',v_tz));
 END IF;
 RETURN jsonb_build_object('success',true,'event_date',p_event_date,
   'groups_shifted',v_changed,'affected_registrations',v_reg_count);
END $$;

-- Admin-only RPCs; public client has no permission to invoke the mutations.
REVOKE ALL ON FUNCTION public.tla_v481_admin_remove_registration(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v481_admin_replace_registration(uuid,text,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v481_release_all_groups(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v481_update_event_details(uuid,date,text,text,text,text,text,text,text,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v481_admin_remove_registration(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v481_admin_replace_registration(uuid,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v481_release_all_groups(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v481_update_event_details(uuid,date,text,text,text,text,text,text,text,text,integer) TO authenticated;
