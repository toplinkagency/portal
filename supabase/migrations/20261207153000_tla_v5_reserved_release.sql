-- Internal execution paths only. The integrated scheduler owns the approved
-- operation/revision, pause checks and dispatch. This migration registers no job.
BEGIN;

CREATE SCHEMA IF NOT EXISTS tla_automation;
REVOKE ALL ON SCHEMA tla_automation FROM PUBLIC, anon, authenticated;

CREATE TABLE tla_automation.execution_results (
    operation_id uuid PRIMARY KEY,
    event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    approved_by uuid NOT NULL,
    kind text NOT NULL,
    scheduled_at timestamptz NOT NULL CHECK (isfinite(scheduled_at)),
    decided_at timestamptz NOT NULL,
    outcome text NOT NULL CHECK (outcome IN ('completed', 'review_required')),
    reason text NOT NULL,
    changed integer NOT NULL CHECK (changed >= 0),
    CHECK (outcome = 'completed' OR changed = 0)
);
ALTER TABLE tla_automation.execution_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tla_automation.execution_results FROM PUBLIC, anon, authenticated;

CREATE FUNCTION tla_automation.release_window(p_scheduled_at timestamptz, p_checked_at timestamptz)
RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = '' AS $$
    SELECT CASE
        WHEN NOT isfinite(p_scheduled_at) OR NOT isfinite(p_checked_at) THEN 'review_required'
        WHEN p_checked_at < p_scheduled_at THEN 'scheduled'
        WHEN p_checked_at - p_scheduled_at <= interval '15 minutes' THEN 'due'
        ELSE 'review_required'
    END;
$$;

-- Caller has validated the actor and owns the round lock. Both paths use
-- the same eligibility, audit payload and public-registration status.
CREATE FUNCTION tla_automation.convert_reserved_slot(
    p_actor uuid, p_event_id uuid, p_round_id uuid, p_slot_id uuid
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    v_slot public.event_slots%ROWTYPE;
    v_open boolean;
BEGIN
    SELECT * INTO STRICT v_slot FROM public.event_slots
    WHERE id = p_slot_id AND round_id = p_round_id FOR UPDATE;
    IF v_slot.category NOT IN ('tla','sponsor') THEN RAISE EXCEPTION 'Vaga nao e exclusiva'; END IF;
    IF v_slot.status <> 'available' THEN RAISE EXCEPTION 'Vaga bloqueada'; END IF;
    IF EXISTS (SELECT 1 FROM public.registrations WHERE slot_id = p_slot_id
               AND status IN ('pending','confirmed')) THEN
        RAISE EXCEPTION 'Vaga possui inscricao ativa';
    END IF;
    UPDATE public.event_slots SET category = 'public' WHERE id = p_slot_id;
    SELECT is_open INTO v_open FROM public.round_category_access
    WHERE round_id = p_round_id AND category = 'public';
    INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
    VALUES (p_event_id,p_actor,'slot_released_to_public','event_slot',p_slot_id,
        jsonb_build_object('round_id',p_round_id,'position',v_slot.position,
                           'previous_category',v_slot.category,'new_category','public'));
    RETURN jsonb_build_object('success',true,'slot_id',p_slot_id,'position',v_slot.position,
        'previous_category',v_slot.category,'new_category','public',
        'public_registration_open',coalesce(v_open,false));
END;
$$;

CREATE OR REPLACE FUNCTION public.tla_release_slot_to_public(p_slot_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_actor uuid := auth.uid();
    v_event_id uuid;
    v_round_id uuid;
    v_event_status text;
BEGIN
    IF v_actor IS NULL THEN RAISE EXCEPTION 'Autenticacao obrigatoria'; END IF;
    SELECT r.event_id, r.id INTO v_event_id, v_round_id
    FROM public.event_slots s JOIN public.event_rounds r ON r.id = s.round_id
    WHERE s.id = p_slot_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Vaga nao encontrada'; END IF;
    IF NOT public.tla_can_manage_event(v_event_id) THEN RAISE EXCEPTION 'Sem permissao para este evento'; END IF;
    PERFORM 1 FROM public.event_rounds WHERE id = v_round_id FOR UPDATE;
    SELECT status INTO v_event_status FROM public.events WHERE id = v_event_id;
    IF v_event_status = 'completed' THEN RAISE EXCEPTION 'Evento concluido'; END IF;
    RETURN tla_automation.convert_reserved_slot(v_actor,v_event_id,v_round_id,p_slot_id);
END;
$$;

-- p_operation_id identifies an immutable approved revision, including its
-- original scheduled instant. Automatic retries must pass the same identity.
CREATE FUNCTION tla_automation.run_reserved_release(
    p_operation_id uuid, p_event_id uuid, p_actor uuid, p_category text, p_scheduled_at timestamptz
) RETURNS TABLE(outcome text, reason text, changed integer)
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    v_prior tla_automation.execution_results%ROWTYPE;
    v_event public.events%ROWTYPE;
    v_role text;
    v_kind text := 'release_' || p_category;
    v_checked timestamptz;
    v_slot record;
    v_slots uuid[];
    v_review text;
BEGIN
    IF p_operation_id IS NULL OR p_event_id IS NULL OR p_actor IS NULL OR p_category IS NULL
       OR p_category NOT IN ('tla','sponsor') OR p_scheduled_at IS NULL OR NOT isfinite(p_scheduled_at) THEN
        RAISE EXCEPTION 'Programação de libertação inválida' USING ERRCODE = '22023';
    END IF;

    -- Serialize duplicate deliveries before looking up the durable result.
    PERFORM pg_advisory_xact_lock(hashtextextended(p_operation_id::text, 0));
    SELECT * INTO v_prior FROM tla_automation.execution_results WHERE operation_id = p_operation_id;
    IF FOUND THEN
        IF (v_prior.event_id,v_prior.approved_by,v_prior.kind,v_prior.scheduled_at)
            IS DISTINCT FROM (p_event_id,p_actor,v_kind,p_scheduled_at) THEN
            RAISE EXCEPTION 'Revisão da programação divergente' USING ERRCODE = '22023';
        END IF;
        RETURN QUERY SELECT v_prior.outcome,v_prior.reason,v_prior.changed;
        RETURN;
    END IF;
    IF clock_timestamp() < p_scheduled_at THEN
        RETURN QUERY SELECT 'scheduled'::text,'not_due'::text,0;
        RETURN;
    END IF;

    SELECT * INTO STRICT v_event FROM public.events WHERE id = p_event_id FOR UPDATE;
    IF v_event.archived_at IS NOT NULL OR v_event.status <> 'open' THEN
        v_review := 'event_unavailable';
    END IF;
    SELECT a.role INTO v_role FROM public.admin_users a WHERE a.user_id = p_actor
        AND a.is_active AND a.account_status = 'active' AND NOT a.must_change_password FOR SHARE;
    IF v_role = 'organizer' THEN
        PERFORM 1 FROM public.event_permissions ep WHERE ep.event_id = p_event_id
            AND ep.user_id = p_actor AND ep.can_manage FOR SHARE;
        IF NOT FOUND THEN v_review := 'permission_revoked'; END IF;
    ELSIF v_role IS DISTINCT FROM 'super_admin' THEN
        v_review := 'permission_revoked';
    END IF;

    IF v_review IS NULL AND tla_automation.release_window(p_scheduled_at,clock_timestamp()) = 'due' THEN
        -- Same event -> round -> slot ordering as concurrent registrations.
        PERFORM 1 FROM public.event_rounds r WHERE r.event_id = p_event_id ORDER BY r.id FOR UPDATE;
        SELECT array_agg(eligible.id) INTO v_slots FROM (
            SELECT s.id FROM public.event_rounds r JOIN public.event_slots s ON s.round_id = r.id
            WHERE r.event_id = p_event_id AND s.position <= r.capacity
              AND s.category = p_category AND s.status = 'available'
              AND NOT EXISTS (SELECT 1 FROM public.registrations reg WHERE reg.slot_id = s.id
                              AND reg.status IN ('pending','confirmed'))
            ORDER BY r.id,s.position FOR UPDATE OF s
        ) eligible;
    END IF;

    changed := 0;
    v_checked := clock_timestamp();
    IF tla_automation.release_window(p_scheduled_at,v_checked) <> 'due' THEN
        v_review := 'release_window_expired';
    END IF;
    IF v_review IS NULL AND (v_checked AT TIME ZONE 'America/Sao_Paulo')::date >
        greatest(v_event.event_date,(SELECT max(r.start_time AT TIME ZONE 'America/Sao_Paulo')::date
                 FROM public.event_rounds r WHERE r.event_id = p_event_id)) THEN
        v_review := 'event_expired';
    END IF;
    IF v_review IS NULL THEN
        -- A late lock or slow audit trigger must not leave a partial release.
        BEGIN
            FOR v_slot IN SELECT id,round_id FROM public.event_slots WHERE id = ANY(v_slots) ORDER BY round_id,position LOOP
                PERFORM tla_automation.convert_reserved_slot(p_actor,p_event_id,v_slot.round_id,v_slot.id);
                changed := changed + 1;
            END LOOP;
            v_checked := clock_timestamp();
            IF tla_automation.release_window(p_scheduled_at,v_checked) <> 'due' THEN
                RAISE SQLSTATE 'TL015' USING MESSAGE = 'Janela de libertação expirada';
            END IF;
        EXCEPTION WHEN SQLSTATE 'TL015' THEN
            changed := 0;
            v_review := 'release_window_expired';
        END;
    END IF;

    outcome := CASE WHEN v_review IS NULL THEN 'completed' ELSE 'review_required' END;
    reason := coalesce(v_review, CASE WHEN changed = 0 THEN 'no_eligible_slots' ELSE 'released' END);
    INSERT INTO tla_automation.execution_results
        (operation_id,event_id,approved_by,kind,scheduled_at,decided_at,outcome,reason,changed)
    VALUES (p_operation_id,p_event_id,p_actor,v_kind,p_scheduled_at,v_checked,outcome,reason,changed);
    RETURN NEXT;
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA tla_automation FROM PUBLIC, anon, authenticated;
COMMIT;
