-- TLA Events V4.8: revoke an unnecessary SECURITY DEFINER RPC entry
-- and apply the hardened role guard to legacy participant reporting.
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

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
    WHERE reg.event_id = p_event_id;

    RETURN v_result;
END;
$function$
;

