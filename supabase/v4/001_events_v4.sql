-- TLA Events V4. Active registration gated per event, disabled by default.
BEGIN;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS registration_enabled boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.events.registration_enabled IS 'Explicit registration gate; requires manual organizer action.';
CREATE OR REPLACE FUNCTION public.tla_get_event_snapshot(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT jsonb_build_object(
        'id', e.id,
        'name', e.name,
        'slug', e.slug,
        'description', e.description,
        'event_date', e.event_date,
        'timezone', e.timezone_name,
        'status', e.status,
        'registration_enabled',e.registration_enabled,
        'host_name', e.host_name,
        'prizes', e.prize_description,
        'sponsors', e.sponsors,
        'rules', e.rules,
        'whatsapp_url', e.whatsapp_url,

        'rounds', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', r.id,
                        'number', r.round_number,
                        'start_time', r.start_time,
                        'capacity', r.capacity,
                        'status', r.status,

                        'categories', (
                            SELECT jsonb_agg(
                                jsonb_build_object(
                                    'category', cat.category,

                                    'total', (
                                        SELECT COUNT(*)
                                        FROM public.event_slots s
                                        WHERE s.round_id = r.id
                                          AND s.category = cat.category
                                    ),

                                    'available', (
                                        SELECT COUNT(*)
                                        FROM public.event_slots s
                                        WHERE s.round_id = r.id
                                          AND s.category = cat.category
                                          AND s.status = 'available'
                                          AND NOT EXISTS (
                                              SELECT 1
                                              FROM public.registrations reg
                                              WHERE reg.slot_id = s.id
                                                AND reg.status IN (
                                                    'pending',
                                                    'confirmed'
                                                )
                                          )
                                    ),

                                    'registration_open',
                                    (
                                        e.status = 'open' AND e.registration_enabled = TRUE
                                        AND r.status = 'open'
                                        AND COALESCE(
                                            (
                                                SELECT a.is_open
                                                FROM public.round_category_access a
                                                WHERE a.round_id = r.id
                                                  AND a.category = cat.category
                                            ),
                                            FALSE
                                        )
                                    )
                                )
                                ORDER BY cat.sort_order
                            )
                            FROM (
                                VALUES
                                    ('tla'::TEXT, 1),
                                    ('sponsor'::TEXT, 2),
                                    ('public'::TEXT, 3)
                            ) AS cat(category, sort_order)
                        )
                    )
                    ORDER BY r.round_number
                )
                FROM public.event_rounds r
                WHERE r.event_id = e.id
            ),
            '[]'::jsonb
        )
    )

    FROM public.events e

    WHERE e.slug = lower(btrim(p_slug))
      AND e.archived_at IS NULL
      AND e.status IN (
          'open',
          'paused',
          'closed',
          'completed'
      );
$function$
;

CREATE OR REPLACE FUNCTION public.tla_public_catalog()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'name', x.name,
        'slug', x.slug,
        'description', x.description,
        'event_date', x.event_date,
        'status', x.status,
        'rounds_count', x.rounds_count,
        'public_available', x.public_available
      )
      ORDER BY x.event_date, x.name
    ),
    '[]'::jsonb
  )
  FROM (
    SELECT
      e.id,
      e.name,
      e.slug,
      e.description,
      e.event_date,
      e.status,

      (
        SELECT COUNT(*)
        FROM public.event_rounds r
        WHERE r.event_id = e.id
      ) AS rounds_count,

      (
        SELECT COUNT(*)
        FROM public.event_rounds r
        JOIN public.round_category_access a
          ON a.round_id = r.id
         AND a.category = 'public'
         AND a.is_open = TRUE
        JOIN public.event_slots s
          ON s.round_id = r.id
         AND s.category = 'public'
         AND s.status = 'available'
         AND s.position <= r.capacity
        WHERE r.event_id = e.id
          AND e.registration_enabled = TRUE AND r.status = 'open'
          AND NOT EXISTS (
            SELECT 1
            FROM public.registrations reg
            WHERE reg.slot_id = s.id
              AND reg.status IN (
                'pending', 'confirmed'
              )
          )
      ) AS public_available

    FROM public.events e
    WHERE e.archived_at IS NULL
      AND e.event_date >= (
        NOW() AT TIME ZONE 'America/Sao_Paulo'
      )::date
      AND e.status IN ('open', 'paused')
      AND e.slug NOT LIKE 'tla-teste-%'
    ORDER BY e.event_date, e.name
    LIMIT 30
  ) x;
$function$
;

CREATE OR REPLACE FUNCTION public.tla_register_internal(p_event_id uuid, p_round_id uuid, p_category text, p_name text, p_poppo_id text, p_flagged boolean DEFAULT false)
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
       OR v_poppo !~ '^[0-9]{1,30}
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
      AND s.category = v_category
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
        flagged_for_review
    )
    VALUES (
        p_event_id,
        p_round_id,
        v_slot_id,
        v_poppo,
        v_name,
        v_category,
        v_status,
        COALESCE(p_flagged, FALSE)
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
      AND s.category = v_category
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
        flagged_for_review
    )
    VALUES (
        p_event_id,
        p_round_id,
        v_slot_id,
        v_poppo,
        v_name,
        v_category,
        v_status,
        COALESCE(p_flagged, FALSE)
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

    IF jsonb_array_length(p_rounds) NOT BETWEEN 1 AND 200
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
        -- Nao existe limite fixo de 8 vagas

        IF v_capacity NOT IN (8,10,12,14) OR greatest(v_tla,v_sponsor,v_public)>8 THEN
            RAISE EXCEPTION
                'Capacidade invalida na ronda %',
                v_number;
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
$function$
;


CREATE OR REPLACE FUNCTION public.tla_v4_set_registration_enabled(p_event_id uuid,p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_actor uuid:=auth.uid();v_old boolean;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Acesso nao autorizado' USING ERRCODE='42501';END IF;
 IF p_enabled IS NULL THEN RAISE EXCEPTION 'Estado invalido';END IF;
 SELECT registration_enabled INTO v_old FROM public.events WHERE id=p_event_id AND archived_at IS NULL AND status IN ('draft','open','paused') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento indisponivel';END IF;
 IF p_enabled AND NOT EXISTS(SELECT 1 FROM public.event_rounds WHERE event_id=p_event_id) THEN RAISE EXCEPTION 'Configure rondas antes de ativar';END IF;
 UPDATE public.events SET registration_enabled=p_enabled,updated_at=now() WHERE id=p_event_id;
 IF v_old IS DISTINCT FROM p_enabled THEN
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(p_event_id,v_actor,'registration_gate_changed','event',p_event_id,jsonb_build_object('before',v_old,'after',p_enabled));
 END IF;
 RETURN jsonb_build_object('success',true,'registration_enabled',p_enabled);
END $f$;
CREATE OR REPLACE FUNCTION public.tla_v4_get_event_settings(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_data jsonb;
BEGIN
 IF NOT public.tla_can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Acesso nao autorizado' USING ERRCODE='42501';END IF;
 SELECT jsonb_build_object('id',id,'name',name,'slug',slug,'status',status,'event_date',event_date,'registration_enabled',registration_enabled,
   'description',description,'host_name',host_name,'host_poppo_id',host_poppo_id,'prize_description',prize_description,
   'sponsors',sponsors,'rules',rules,'whatsapp_url',whatsapp_url,'archived',archived_at IS NOT NULL)
 INTO v_data FROM public.events WHERE id=p_event_id;
 IF v_data IS NULL THEN RAISE EXCEPTION 'Evento nao encontrado';END IF;
 RETURN v_data;
END $f$;
CREATE OR REPLACE FUNCTION public.tla_v4_update_event(
 p_event_id uuid,p_name text,p_description text,p_host_name text,p_host_poppo_id text,
 p_prize_description text,p_sponsors text,p_rules text,p_whatsapp_url text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_actor uuid:=auth.uid();v_status text;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Acesso nao autorizado' USING ERRCODE='42501';END IF;
 IF nullif(btrim(p_name),'') IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 3 AND 150 THEN RAISE EXCEPTION 'Nome invalido';END IF;
 IF char_length(coalesce(p_description,''))>4000 OR char_length(coalesce(p_rules,''))>8000 OR
    char_length(coalesce(p_prize_description,''))>4000 OR char_length(coalesce(p_sponsors,''))>3000 OR
    char_length(coalesce(p_host_name,''))>150 OR char_length(coalesce(p_host_poppo_id,''))>30 THEN RAISE EXCEPTION 'Campo demasiado longo';END IF;
 IF p_host_poppo_id IS NOT NULL AND btrim(p_host_poppo_id)<>'' AND btrim(p_host_poppo_id)!~'^[0-9]{1,30}$' THEN RAISE EXCEPTION 'Poppo ID invalido';END IF;
 IF p_whatsapp_url IS NOT NULL AND btrim(p_whatsapp_url)<>'' AND (char_length(p_whatsapp_url)>500 OR p_whatsapp_url!~*'^https://[^[:space:]]+$') THEN RAISE EXCEPTION 'URL invalido';END IF;
 SELECT status INTO v_status FROM public.events WHERE id=p_event_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND OR v_status='completed' THEN RAISE EXCEPTION 'Evento bloqueado';END IF;
 UPDATE public.events SET name=btrim(p_name),description=nullif(btrim(p_description),''),host_name=nullif(btrim(p_host_name),''),
 host_poppo_id=nullif(btrim(p_host_poppo_id),''),prize_description=nullif(btrim(p_prize_description),''),
 sponsors=nullif(btrim(p_sponsors),''),rules=nullif(btrim(p_rules),''),whatsapp_url=nullif(btrim(p_whatsapp_url),''),updated_at=now()
 WHERE id=p_event_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(p_event_id,v_actor,'event_details_updated','event',p_event_id,jsonb_build_object('name',btrim(p_name)));
 RETURN jsonb_build_object('success',true);
END $f$;
CREATE OR REPLACE FUNCTION public.tla_v4_list_organizers(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_data jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=auth.uid() AND role='super_admin' AND is_active=true) THEN RAISE EXCEPTION 'Apenas Super Admin' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.events WHERE id=p_event_id) THEN RAISE EXCEPTION 'Evento nao encontrado';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',a.user_id,'display_name',a.display_name,'username',a.username,
   'is_active',a.is_active,'assigned',coalesce(ep.can_manage,false)) ORDER BY a.display_name),'[]'::jsonb) INTO v_data
 FROM public.admin_users a LEFT JOIN public.event_permissions ep ON ep.event_id=p_event_id AND ep.user_id=a.user_id WHERE a.role='organizer';
 RETURN v_data;
END $f$;
CREATE OR REPLACE FUNCTION public.tla_v4_set_organizer_access(p_event_id uuid,p_user_id uuid,p_can_manage boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_actor uuid:=auth.uid();v_old boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=v_actor AND role='super_admin' AND is_active=true) THEN RAISE EXCEPTION 'Apenas Super Admin' USING ERRCODE='42501';END IF;
 IF p_can_manage IS NULL THEN RAISE EXCEPTION 'Parametro invalido';END IF;
 PERFORM 1 FROM public.events WHERE id=p_event_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento indisponivel';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=p_user_id AND role='organizer' AND (NOT p_can_manage OR is_active=true)) THEN RAISE EXCEPTION 'Organizador invalido ou inativo';END IF;
 SELECT can_manage INTO v_old FROM public.event_permissions WHERE event_id=p_event_id AND user_id=p_user_id;
 INSERT INTO public.event_permissions(event_id,user_id,can_manage) VALUES(p_event_id,p_user_id,p_can_manage)
 ON CONFLICT(event_id,user_id) DO UPDATE SET can_manage=excluded.can_manage;
 IF coalesce(v_old,false) IS DISTINCT FROM p_can_manage THEN
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(p_event_id,v_actor,'organizer_access_changed','event',p_event_id,jsonb_build_object('organizer_id',p_user_id,'can_manage',p_can_manage));
 END IF;
 RETURN jsonb_build_object('success',true,'can_manage',p_can_manage);
END $f$;
CREATE OR REPLACE FUNCTION public.tla_v4_list_audit_logs(p_event_id uuid,p_limit integer DEFAULT 40)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_data jsonb;
BEGIN
 IF NOT public.tla_can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Acesso nao autorizado' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('action',x.action,'created_at',x.created_at,'actor',coalesce(x.display_name,'Sistema'))
 ORDER BY x.created_at DESC),'[]'::jsonb) INTO v_data
 FROM(SELECT a.action,a.created_at,u.display_name FROM public.audit_logs a LEFT JOIN public.admin_users u ON u.user_id=a.actor_user_id
 WHERE a.event_id=p_event_id ORDER BY a.created_at DESC LIMIT least(greatest(coalesce(p_limit,40),1),100)) x;
 RETURN v_data;
END $f$;
REVOKE ALL ON FUNCTION public.tla_v4_set_registration_enabled(uuid,boolean) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v4_get_event_settings(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v4_update_event(uuid,text,text,text,text,text,text,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v4_list_organizers(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v4_set_organizer_access(uuid,uuid,boolean) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v4_list_audit_logs(uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v4_set_registration_enabled(uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v4_get_event_settings(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v4_update_event(uuid,text,text,text,text,text,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v4_list_organizers(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v4_set_organizer_access(uuid,uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v4_list_audit_logs(uuid,integer) TO authenticated;

-- Mark potentially duplicated display names for manual review; never block confirmation solely because of this heuristic.
CREATE OR REPLACE FUNCTION public.tla_v4_registration_suspicion(
 p_event_id uuid,p_name text,p_poppo_id text
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $f$
 SELECT EXISTS(
 SELECT 1 FROM public.registrations r
 WHERE r.event_id=p_event_id
   AND r.status IN ('pending','confirmed')
   AND lower(btrim(r.participant_name))=lower(btrim(p_name))
   AND btrim(r.poppo_id)<>btrim(p_poppo_id)
 );
$f$;
REVOKE ALL ON FUNCTION public.tla_v4_registration_suspicion(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v4_registration_suspicion(uuid,text,text) TO service_role;

COMMIT;
