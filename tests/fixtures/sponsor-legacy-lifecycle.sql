-- Existing production routines used by the disposable integration database.
CREATE OR REPLACE FUNCTION public.tla_review_registration(p_registration_id uuid, p_decision text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor UUID;
    v_event_id UUID;
    v_current_status TEXT;
    v_new_status TEXT;
    v_reason TEXT;
BEGIN

    -- Identificar quem esta autenticado

    v_actor := auth.uid();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Autenticacao obrigatoria';
    END IF;

    -- Validar a decisao

    IF p_decision NOT IN ('approve', 'reject')
       OR p_decision IS NULL THEN
        RAISE EXCEPTION 'Decisao invalida';
    END IF;

    v_reason := NULLIF(trim(p_reason), '');

    IF p_decision = 'reject'
       AND (
           v_reason IS NULL
           OR length(v_reason) < 5
           OR length(v_reason) > 500
       ) THEN
        RAISE EXCEPTION
        'Indique um motivo de rejeicao (5 a 500 caracteres)';
    END IF;

    -- Localizar e bloquear o registo

    SELECT event_id, status
    INTO v_event_id, v_current_status
    FROM public.registrations
    WHERE id = p_registration_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Inscricao nao encontrada';
    END IF;

    -- Confirmar autorizacao sobre o evento

    IF NOT public.tla_can_manage_event(v_event_id)
    THEN
        RAISE EXCEPTION 'Sem permissao para este evento';
    END IF;

    -- Apenas inscricoes pendentes
    -- podem ser aprovadas ou rejeitadas

    IF v_current_status <> 'pending' THEN
        RAISE EXCEPTION
        'Inscricao nao esta pendente';
    END IF;

    -- Definir novo estado

    IF p_decision = 'approve' THEN
        v_new_status := 'confirmed';
    ELSE
        v_new_status := 'rejected';
    END IF;

    -- Atualizar inscricao

    UPDATE public.registrations
    SET status = v_new_status,
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = p_registration_id;

    -- Registar operacao no historico

    INSERT INTO public.audit_logs (
        event_id,
        actor_user_id,
        action,
        entity_type,
        entity_id,
        details
    )
    VALUES (
        v_event_id,
        v_actor,
        CASE
            WHEN v_new_status = 'confirmed'
                THEN 'registration_approved'
            ELSE 'registration_rejected'
        END,
        'registration',
        p_registration_id,
        jsonb_build_object(
            'previous_status', v_current_status,
            'new_status', v_new_status,
            'reason', v_reason
        )
    );

    -- Devolver resultado

    RETURN jsonb_build_object(
        'registration_id', p_registration_id,
        'status', v_new_status,
        'success', TRUE
    );

END;
$function$;

CREATE OR REPLACE FUNCTION public.tla_archive_event(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor UUID;
    v_status TEXT;
    v_archived_at TIMESTAMPTZ;
    v_pending INTEGER;
BEGIN

    -- 1. Exigir autenticacao

    v_actor := auth.uid();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION
            'Autenticacao obrigatoria';
    END IF;

    -- 2. Bloquear o evento durante a operacao

    SELECT status, archived_at
    INTO v_status, v_archived_at
    FROM public.events
    WHERE id = p_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Evento nao encontrado';
    END IF;

    -- 3. Verificar permissoes administrativas

    IF NOT public.tla_can_manage_event(p_event_id)
    THEN
        RAISE EXCEPTION
            'Sem permissao para este evento';
    END IF;

    -- 4. Impedir arquivo duplicado

    IF v_archived_at IS NOT NULL THEN
        RAISE EXCEPTION
            'Evento ja se encontra arquivado';
    END IF;

    -- 5. Exigir evento concluido

    IF v_status <> 'completed' THEN
        RAISE EXCEPTION
            'Apenas eventos concluidos podem ser arquivados';
    END IF;

    -- 6. Verificar inscricoes pendentes

    SELECT COUNT(*)
    INTO v_pending
    FROM public.registrations
    WHERE event_id = p_event_id
      AND status = 'pending';

    IF v_pending > 0 THEN
        RAISE EXCEPTION
            'Existem % inscricoes pendentes de aprovacao',
            v_pending;
    END IF;

    -- 7. Arquivar evento

    UPDATE public.events
    SET archived_at = NOW(),
        updated_at = NOW()
    WHERE id = p_event_id
    RETURNING archived_at INTO v_archived_at;

    -- 8. Registar a operacao no historico

    INSERT INTO public.audit_logs (
        event_id,
        actor_user_id,
        action,
        entity_type,
        entity_id,
        details
    )
    VALUES (
        p_event_id,
        v_actor,
        'event_archived',
        'event',
        p_event_id,
        jsonb_build_object(
            'previous_status', v_status,
            'new_status', 'archived',
            'archived_at', v_archived_at
        )
    );

    -- 9. Devolver confirmacao

    RETURN jsonb_build_object(
        'success', TRUE,
        'event_id', p_event_id,
        'status', 'archived',
        'archived_at', v_archived_at
    );

END;
$function$;

CREATE OR REPLACE FUNCTION public.tla_v49_is_super_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ SELECT EXISTS (
 SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid()
 AND a.role='super_admin' AND a.is_active=true
 AND a.account_status='active' AND a.must_change_password=false
) $function$;

CREATE OR REPLACE FUNCTION public.tla_v471_admin_remove_registration(p_registration_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
END; $function$;

CREATE OR REPLACE FUNCTION public.tla_v481_admin_remove_registration(p_registration_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  RETURN public.tla_v471_admin_remove_registration(
    p_registration_id, 'Remoção administrativa confirmada'
  );
END $function$;

CREATE OR REPLACE FUNCTION public.tla_create_event(p_name text, p_slug text, p_event_date date, p_timezone_name text DEFAULT 'America/Sao_Paulo'::text, p_description text DEFAULT NULL::text, p_host_name text DEFAULT NULL::text, p_host_poppo_id text DEFAULT NULL::text, p_prize_description text DEFAULT NULL::text, p_sponsors text DEFAULT NULL::text, p_rules text DEFAULT NULL::text, p_whatsapp_url text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor UUID;
    v_role TEXT;
    v_event_id UUID;
    v_name TEXT;
    v_slug TEXT;
    v_timezone TEXT;
BEGIN

    -- 1. Verificar identidade

    v_actor := auth.uid();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Autenticacao obrigatoria';
    END IF;

    -- 2. Confirmar administrador ativo

    SELECT role INTO v_role
    FROM public.admin_users
    WHERE user_id = v_actor
      AND is_active = TRUE
      AND account_status='active'
      AND must_change_password=false;

    IF v_role IS NULL
       OR v_role NOT IN ('super_admin', 'organizer')
    THEN
        RAISE EXCEPTION 'Sem permissao para criar eventos';
    END IF;

    -- 3. Validar nome

    v_name := NULLIF(trim(p_name), '');

    IF v_name IS NULL
       OR length(v_name) NOT BETWEEN 3 AND 150
    THEN
        RAISE EXCEPTION 'Nome do evento invalido';
    END IF;

    -- 4. Validar identificador do link

    v_slug := lower(trim(p_slug));

    IF v_slug IS NULL
       OR length(v_slug) > 100
       OR v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    THEN
        RAISE EXCEPTION 'Link do evento invalido';
    END IF;

    -- 5. Validar data

    IF p_event_date IS NULL THEN
        RAISE EXCEPTION 'Data obrigatoria';
    END IF;

    -- 6. Verificar fuso horario internacional

    v_timezone := trim(p_timezone_name);

    IF v_timezone IS NULL
       OR NOT EXISTS (
           SELECT 1
           FROM pg_catalog.pg_timezone_names
           WHERE name = v_timezone
       )
    THEN
        RAISE EXCEPTION 'Fuso horario invalido';
    END IF;

    -- 7. Criar evento como rascunho

    INSERT INTO public.events (
        name,
        slug,
        event_date,
        timezone_name,
        description,
        host_name,
        host_poppo_id,
        prize_description,
        sponsors,
        rules,
        whatsapp_url,
        status,
        created_by
    )
    VALUES (
        v_name,
        v_slug,
        p_event_date,
        v_timezone,
        p_description,
        p_host_name,
        p_host_poppo_id,
        p_prize_description,
        p_sponsors,
        p_rules,
        p_whatsapp_url,
        'draft',
        v_actor
    )
    RETURNING id INTO v_event_id;

    -- 8. Autorizar o organizador criador

    IF v_role = 'organizer' THEN

        INSERT INTO public.event_permissions (
            event_id,
            user_id,
            can_manage
        )
        VALUES (
            v_event_id,
            v_actor,
            TRUE
        );

    END IF;

    -- 9. Registar no historico

    INSERT INTO public.audit_logs (
        event_id,
        actor_user_id,
        action,
        entity_type,
        entity_id,
        details
    )
    VALUES (
        v_event_id,
        v_actor,
        'event_created',
        'event',
        v_event_id,
        jsonb_build_object(
            'name', v_name,
            'slug', v_slug,
            'timezone', v_timezone,
            'status', 'draft'
        )
    );

    -- 10. Devolver confirmacao

    RETURN jsonb_build_object(
        'success', TRUE,
        'event_id', v_event_id,
        'name', v_name,
        'slug', v_slug,
        'status', 'draft',
        'timezone', v_timezone
    );

EXCEPTION
    WHEN unique_violation THEN
        RAISE EXCEPTION
            'Ja existe um evento com este identificador';
END;
$function$
;
