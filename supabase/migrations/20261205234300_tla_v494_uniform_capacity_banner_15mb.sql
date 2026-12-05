-- TLA Events V4.9.4. Applies only to configuring new draft events; pre-existing events unchanged.
CREATE OR REPLACE FUNCTION public.tla_configure_rounds(p_event_id uuid, p_rounds jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor UUID;
    v_event_status TEXT;
    v_timezone TEXT;
    v_event_date DATE;
    v_archived_at TIMESTAMPTZ;

    v_round JSONB;
    v_round_id UUID;

    v_local_text TEXT;
    v_instant_text TEXT;
    v_local TIMESTAMP;
    v_start TIMESTAMPTZ;
    v_previous TIMESTAMPTZ;

    v_tla INTEGER;
    v_sponsor INTEGER;
    v_public INTEGER;
    v_capacity INTEGER;

    v_number INTEGER := 0;
    v_total_slots INTEGER := 0;
    v_fixed_capacity INTEGER := NULL;
BEGIN

    -- 1. Exigir administrador autenticado

    v_actor := auth.uid();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Autenticacao obrigatoria';
    END IF;

    IF NOT public.tla_can_manage_event(p_event_id) THEN
        RAISE EXCEPTION 'Sem permissao para este evento';
    END IF;

    -- 2. Validar estrutura recebida

    IF p_rounds IS NULL
       OR jsonb_typeof(p_rounds) <> 'array'
    THEN
        RAISE EXCEPTION 'Lista de rondas invalida';
    END IF;

    IF jsonb_array_length(p_rounds) NOT BETWEEN 1 AND 20
    THEN
        RAISE EXCEPTION
            'Quantidade de rondas fora dos limites tecnicos';
    END IF;

    -- 3. Bloquear o evento durante a configuracao

    SELECT status, timezone_name, event_date, archived_at
    INTO
        v_event_status,
        v_timezone,
        v_event_date,
        v_archived_at
    FROM public.events
    WHERE id = p_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Evento nao encontrado';
    END IF;

    IF v_event_status <> 'draft'
       OR v_archived_at IS NOT NULL
    THEN
        RAISE EXCEPTION
            'Apenas eventos em rascunho podem ser configurados';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.event_rounds
        WHERE event_id = p_event_id
    ) THEN
        RAISE EXCEPTION
            'Evento ja possui rondas configuradas';
    END IF;

    -- 4. Processar as rondas individualmente

    FOR v_round IN
        SELECT value
        FROM jsonb_array_elements(p_rounds)
    LOOP

        v_number := v_number + 1;

        IF jsonb_typeof(v_round) <> 'object' THEN
            RAISE EXCEPTION
                'Configuracao invalida na ronda %',
                v_number;
        END IF;

        -- Validar quantidades

        IF NOT (
            COALESCE(
                (v_round->>'tla') ~ '^[0-9]{1,3}$',
                FALSE
            )
            AND COALESCE(
                (v_round->>'sponsor') ~ '^[0-9]{1,3}$',
                FALSE
            )
            AND COALESCE(
                (v_round->>'public') ~ '^[0-9]{1,3}$',
                FALSE
            )
        ) THEN
            RAISE EXCEPTION
                'Quantidades invalidas na ronda %',
                v_number;
        END IF;

        v_tla := (v_round->>'tla')::INTEGER;
        v_sponsor := (v_round->>'sponsor')::INTEGER;
        v_public := (v_round->>'public')::INTEGER;

        v_capacity := v_tla + v_sponsor + v_public;

        -- Limites tecnicos contra configuracoes abusivas
        -- Novo limite de 1 a 8 vagas por grupo, igual em todas as rondas

        IF v_capacity NOT BETWEEN 1 AND 8 OR greatest(v_tla,v_sponsor,v_public)>8 THEN
            RAISE EXCEPTION
                'Capacidade invalida na ronda %',
                v_number;
        END IF;

        -- Nova regra: o administrador escolhe 1 a 8 vagas por grupo.
        -- O total e constante ao longo deste evento; a reparticao TLA/Sponsor/Publico pode variar.
        IF v_fixed_capacity IS NULL THEN
          v_fixed_capacity := v_capacity;
        ELSIF v_fixed_capacity <> v_capacity THEN
          RAISE EXCEPTION 'Todos os grupos devem ter o mesmo total de vagas (%). Grupo % tem %.',
            v_fixed_capacity, v_number, v_capacity;
        END IF;

        -- 5. Ler horarios com fuso explicito

        v_local_text := v_round->>'local_start';
        v_instant_text := v_round->>'starts_at';

        IF v_local_text IS NULL
           OR v_local_text !~
              '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$'
           OR v_instant_text IS NULL
           OR v_instant_text !~
              '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(Z|[+-][0-9]{2}:[0-9]{2})$'
        THEN
            RAISE EXCEPTION
                'Formato de horario invalido na ronda %',
                v_number;
        END IF;

        v_local := v_local_text::TIMESTAMP;
        v_start := v_instant_text::TIMESTAMPTZ;

        -- Garantir que o instante corresponde
        -- ao horario local na regiao IANA

        IF timezone(v_timezone, v_start)
           IS DISTINCT FROM v_local
        THEN
            RAISE EXCEPTION
                'Fuso horario inconsistente na ronda %',
                v_number;
        END IF;

        -- Permitir rondas que passam da meia-noite

        IF v_local::DATE < v_event_date
           OR v_local::DATE > v_event_date + 2
        THEN
            RAISE EXCEPTION
                'Data da ronda fora do periodo do evento';
        END IF;

        -- As rondas devem seguir ordem cronologica

        IF v_previous IS NOT NULL
           AND v_start <= v_previous
        THEN
            RAISE EXCEPTION
                'Horarios das rondas fora de ordem';
        END IF;

        v_previous := v_start;

        -- 6. Criar ronda inicialmente fechada

        INSERT INTO public.event_rounds (
            event_id,
            round_number,
            start_time,
            capacity,
            status
        )
        VALUES (
            p_event_id,
            v_number,
            v_start,
            v_capacity,
            'closed'
        )
        RETURNING id INTO v_round_id;

        -- 7. Criar as vagas automaticamente

        INSERT INTO public.event_slots (
            round_id,
            position,
            category,
            status
        )
        SELECT
            v_round_id,
            n,
            CASE
                WHEN n <= v_tla THEN 'tla'
                WHEN n <= v_tla + v_sponsor
                    THEN 'sponsor'
                ELSE 'public'
            END,
            'available'
        FROM generate_series(1, v_capacity) AS gs(n);

        -- 8. Criar controlos de acesso fechados

        INSERT INTO public.round_category_access (
            round_id,
            category,
            is_open
        )
        VALUES
            (v_round_id, 'tla', FALSE),
            (v_round_id, 'sponsor', FALSE),
            (v_round_id, 'public', FALSE);

        v_total_slots := v_total_slots + v_capacity;

    END LOOP;

    -- 9. Registar a configuracao no historico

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
        'event_rounds_configured',
        'event',
        p_event_id,
        jsonb_build_object(
            'rounds_created', v_number,
            'slots_created', v_total_slots,
            'timezone', v_timezone
        )
    );

    -- 10. Devolver resultado

    RETURN jsonb_build_object(
        'success', TRUE,
        'event_id', p_event_id,
        'rounds_created', v_number,
        'slots_created', v_total_slots,
        'status', 'draft'
    );

END;
$function$;

-- Banner images now accept at most 15 MiB in both client and Storage bucket.
UPDATE storage.buckets SET file_size_limit=15728640
WHERE id='tla-event-banners';
