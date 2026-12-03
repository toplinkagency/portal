-- TLA Events V4.7.1: allow payment review of older Public registrations
-- with no historical fee snapshot; never rewrite historic disclosure or mark paid automatically.
BEGIN;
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

    IF p_event_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.admin_users a
        WHERE a.user_id = auth.uid()
          AND a.is_active = TRUE
          AND (
            a.role = 'super_admin'
            OR (
              a.role = 'organizer'
              AND EXISTS (
                SELECT 1
                FROM public.event_permissions ep
                WHERE ep.event_id = p_event_id
                  AND ep.user_id = a.user_id
                  AND ep.can_manage = TRUE
              )
            )
          )
    ) THEN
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
    WHERE reg.event_id = p_event_id;

    RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.tla_v47_update_payment(p_registration_id uuid, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid();v_event uuid;v_cat text;v_state text;v_old text;v_fee integer;v_current_fee integer;
BEGIN
 IF v_actor IS NULL OR p_status NOT IN ('paid','pending') OR p_status IS NULL
 THEN RAISE EXCEPTION 'Estado inválido';END IF;
 SELECT event_id,category,status,payment_status,public_fee_coins_at_registration
 INTO v_event,v_cat,v_state,v_old,v_fee FROM public.registrations
 WHERE id=p_registration_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Inscrição não encontrada';END IF;
 IF NOT public.tla_can_manage_event(v_event) THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT registration_fee_coins INTO v_current_fee FROM public.events WHERE id=v_event;
 IF v_cat<>'public' OR coalesce(v_fee,v_current_fee) IS NULL OR v_state NOT IN ('pending','confirmed')
 THEN RAISE EXCEPTION 'Sem taxa pública aplicável a esta inscrição';END IF;
 IF v_old IS DISTINCT FROM p_status THEN
  UPDATE public.registrations SET payment_status=p_status,payment_updated_at=now(),
   payment_updated_by=v_actor,updated_at=now() WHERE id=p_registration_id;
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(v_event,v_actor,'public_payment_status_changed','registration',p_registration_id,
   jsonb_build_object('before',v_old,'after',p_status,
    'fee_coins',coalesce(v_fee,v_current_fee),
    'fee_basis',CASE WHEN v_fee IS NULL THEN 'current_event_setting_historical_fee_not_recorded' ELSE 'registration_snapshot' END));
 END IF;
 RETURN jsonb_build_object('success',true,'payment_status',p_status);
END $function$;

COMMIT;
