BEGIN;
CREATE FUNCTION tla_sponsors.round_breakdown(p_round uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('category','sponsor','sponsor_id',q.id,'sponsor_name',q.name,
   'total',q.total,'available',q.free,'pending',q.pending,'confirmed',q.confirmed,
   'is_open',q.category_open AND q.is_open,'registration_open',q.can_register AND q.category_open AND q.is_open)
   ORDER BY q.display_order,q.id),'[]'::jsonb) FROM (
   SELECT m.id,m.name,m.display_order,m.is_open,coalesce(a.is_open,false) category_open,
     (e.status='open' AND e.registration_enabled AND r.status='open') can_register,
     count(s.id) total, count(s.id) FILTER(WHERE s.status='available' AND reg.id IS NULL) free,
     count(reg.id) FILTER(WHERE reg.status='pending') pending,count(reg.id) FILTER(WHERE reg.status='confirmed') confirmed
   FROM public.event_rounds r JOIN public.events e ON e.id=r.event_id
   JOIN tla_sponsors.members m ON m.event_id=e.id AND m.id<>e.id
   LEFT JOIN public.round_category_access a ON a.round_id=r.id AND a.category='sponsor'
   LEFT JOIN public.event_slots s ON s.round_id=r.id AND s.category='sponsor' AND s.sponsor_id=m.id AND s.position<=r.capacity
   LEFT JOIN public.registrations reg ON reg.slot_id=s.id AND reg.status IN ('confirmed','pending')
   WHERE r.id=p_round AND e.sponsor_mode='multiple'
   GROUP BY m.id,a.is_open,e.status,e.registration_enabled,r.status
 )q
$$;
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
        'sponsor_mode',e.sponsor_mode,'host_name', e.host_name,
        'host_poppo_id', e.host_poppo_id,
        'registration_fee_coins',e.registration_fee_coins,
        'waitlist_enabled', e.waitlist_enabled,
        'waitlist_count', (select count(*) from public.event_waitlist w where w.event_id=e.id and w.status='waiting'),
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
                        'sponsor_breakdown',tla_sponsors.round_breakdown(r.id),'capacity', r.capacity,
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
                                        AND (cat.category <> 'sponsor' OR e.sponsor_mode='single' OR (e.sponsor_mode='multiple' AND EXISTS (SELECT FROM public.event_slots ns JOIN tla_sponsors.members m ON m.id=ns.sponsor_id AND m.is_open WHERE ns.round_id=r.id AND ns.category='sponsor' AND ns.status='available' AND ns.position<=r.capacity AND NOT EXISTS(SELECT FROM public.registrations reg WHERE reg.slot_id=ns.id AND reg.status IN ('confirmed','pending')))))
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
CREATE OR REPLACE FUNCTION public.tla_admin_get_rounds(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN

  -- Autorizar apenas administradores ativos
  -- com acesso ao evento.

  IF NOT EXISTS (
    SELECT 1
    FROM public.admin_users a
    WHERE a.user_id = auth.uid()
      AND a.is_active = true
      AND a.account_status='active'
      AND a.must_change_password=false
      AND (
        a.role = 'super_admin'
        OR (
          a.role = 'organizer'
          AND EXISTS (
            SELECT 1
            FROM public.event_permissions ep
            WHERE ep.event_id = p_event_id
              AND ep.user_id = a.user_id
              AND ep.can_manage = true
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
        'id', r.id,
        'number', r.round_number,
        'start_time', r.start_time,
        'status', r.status,
        'sponsor_breakdown',tla_sponsors.round_breakdown(r.id),'capacity', r.capacity,
        'categories', (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'category', c.category,
                'is_open', COALESCE(a.is_open, false),
                'total', (
                  SELECT COUNT(*)
                  FROM public.event_slots s
                  WHERE s.round_id = r.id
                    AND s.category = c.category
                ),
                'available', (
                  SELECT COUNT(*)
                  FROM public.event_slots s
                  WHERE s.round_id = r.id
                    AND s.category = c.category
                    AND s.status = 'available'
                    AND s.position <= r.capacity
                    AND NOT EXISTS (
                      SELECT 1
                      FROM public.registrations reg
                      WHERE reg.slot_id = s.id
                        AND reg.status IN (
                          'pending', 'confirmed'
                        )
                    )
                )
              )
              ORDER BY c.sort_order
            ),
            '[]'::jsonb
          )
          FROM (
            VALUES
              ('tla', 1),
              ('sponsor', 2),
              ('public', 3)
          ) AS c(category, sort_order)
          LEFT JOIN public.round_category_access a
            ON a.round_id = r.id
           AND a.category = c.category
        )
      )
      ORDER BY r.round_number
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.event_rounds r
  WHERE r.event_id = p_event_id;

  RETURN v_result;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.tla_v471_admin_available_slots(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'round_id',q.round_id,'round_number',q.round_number,'start_time',q.start_time,
   'sponsor_id',q.sponsor_id,'sponsor_name',q.name,'category',q.category,'available',q.free
 ) ORDER BY q.round_number,q.category),'[]'::jsonb) INTO v_result
 FROM (
   SELECT r.id AS round_id,r.round_number,r.start_time,s.category,s.sponsor_id,m.name,count(*)::integer AS free
   FROM public.event_rounds r JOIN public.event_slots s ON s.round_id=r.id
   LEFT JOIN tla_sponsors.members m ON m.id=s.sponsor_id
   WHERE s.position<=r.capacity AND r.event_id=p_event_id AND s.status='available'
     AND NOT EXISTS (
       SELECT 1 FROM public.registrations reg WHERE reg.slot_id=s.id
          AND reg.status IN ('pending','confirmed')
     )
   GROUP BY r.id,r.round_number,r.start_time,s.category,s.sponsor_id,m.name
 ) q;
 RETURN v_result;
END; $function$
;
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
                'round_id',reg.round_id,'sponsor_mode',(SELECT sponsor_mode FROM public.events WHERE id=reg.event_id),'sponsor_id',reg.sponsor_id,'sponsor_name',m.name,'category', reg.category,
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
    LEFT JOIN tla_sponsors.members m ON m.id=reg.sponsor_id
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
CREATE OR REPLACE FUNCTION public.tla_v471_list_waitlist(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
   'sponsor_id',w.sponsor_id,'sponsor_name',m.name,'whatsapp',contact.e164,'flagged',w.flagged_for_review
 ) ORDER BY w.queue_rank),'[]'::jsonb) INTO v_result
 FROM (
   SELECT w.*,row_number() OVER (
     ORDER BY CASE WHEN w.declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END,
              w.position
   ) AS queue_rank
   FROM public.event_waitlist w
   WHERE w.event_id=p_event_id AND w.status='waiting'
 ) w
 LEFT JOIN tla_sponsors.members m ON m.id=w.sponsor_id
 LEFT JOIN tla_contact.waitlist_numbers contact ON contact.waitlist_id=w.id
 LEFT JOIN public.event_rounds r ON r.id=w.preferred_round_id;
 RETURN v_result;
END; $function$
;
CREATE OR REPLACE FUNCTION public.tla_lookup_registration_internal(p_event_id uuid, p_poppo_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_event public.events%ROWTYPE;
  v_reg record;
  v_wait record;
BEGIN
  IF p_event_id IS NULL OR p_poppo_id IS NULL
    OR p_poppo_id !~ '^[0-9]{1,30}$'
  THEN
    RAISE EXCEPTION 'Invalid lookup parameters' USING ERRCODE='22023';
  END IF;

  -- Match the public event snapshot's visibility gate. Never expose drafts,
  -- archived, deleted or unsupported-status events through a lookup.
  SELECT e.* INTO v_event FROM public.events AS e
   WHERE e.id=p_event_id
     AND e.archived_at IS NULL
     AND e.status IN ('open','paused','closed','completed');
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('state','event_unavailable');
  END IF;

  -- Active assignment always supersedes any previous waitlist record.
  SELECT m.name AS sponsor_name,reg.status,reg.category,r.round_number,r.start_time,r.status AS round_status
    INTO v_reg
    FROM public.registrations AS reg
    LEFT JOIN tla_sponsors.members m ON m.id=reg.sponsor_id
    JOIN public.event_rounds AS r
      ON r.id=reg.round_id AND r.event_id=reg.event_id
    WHERE reg.event_id=p_event_id
      AND reg.poppo_id=p_poppo_id
      AND reg.status IN ('confirmed','pending')
    ORDER BY reg.updated_at DESC, reg.id
    LIMIT 1;
  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'state',v_reg.status,
      'sponsor_name',v_reg.sponsor_name,'category',v_reg.category,
      'group_number',v_reg.round_number,
      'start_time',v_reg.start_time,
      'round_status',v_reg.round_status,
      'event_date',v_event.event_date,
      'timezone',v_event.timezone_name,
      'event_status',v_event.status
    );
  END IF;

  SELECT m.name AS sponsor_name,r.round_number,r.start_time,
      (SELECT count(*) FROM public.event_waitlist ahead WHERE ahead.event_id=w.event_id AND ahead.status='waiting' AND
        (CASE WHEN ahead.declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END,ahead.position) <=
        (CASE WHEN w.declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END,w.position)) AS queue_rank
    INTO v_wait
    FROM public.event_waitlist AS w
    LEFT JOIN tla_sponsors.members m ON m.id=w.sponsor_id
    LEFT JOIN public.event_rounds AS r
      ON r.id=w.preferred_round_id AND r.event_id=w.event_id
    WHERE w.event_id=p_event_id AND w.poppo_id=p_poppo_id
      AND w.status='waiting'
    ORDER BY w.updated_at DESC,w.id
    LIMIT 1;
  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'state','waitlist','sponsor_name',v_wait.sponsor_name,'queue_rank',v_wait.queue_rank,
      'preferred_group_number',v_wait.round_number,
      'preferred_start_time',v_wait.start_time,
      'event_status',v_event.status,
      'timezone',v_event.timezone_name,
      'event_date',v_event.event_date
    );
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'state','not_found',
    'event_status',v_event.status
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

    v_distribution uuid[];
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

        v_distribution:=ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(coalesce(v_round->'sponsor_slots','[]'::jsonb)));
        IF (SELECT sponsor_mode='multiple' FROM public.events WHERE id=p_event_id) THEN
          IF cardinality(v_distribution)<>v_sponsor THEN RAISE EXCEPTION 'Distribua todas as vagas Sponsor da ronda %',v_number; END IF;
        ELSIF cardinality(v_distribution)>0 THEN RAISE EXCEPTION 'Distribuição incompatível com o modo do evento'; END IF;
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
            sponsor_id,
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
            CASE WHEN n>v_tla AND n<=v_tla+v_sponsor THEN v_distribution[n-v_tla] END,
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
CREATE OR REPLACE FUNCTION public.tla_create_sponsored_event(p_name text, p_slug text, p_event_date date, p_timezone_name text, p_description text, p_host_name text, p_host_poppo_id text, p_prize_description text, p_sponsors text, p_rules text, p_whatsapp_url text, p_registration_fee_coins integer,p_mode text,p_members jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid();v_result jsonb;v_id uuid;
BEGIN
 IF v_actor IS NULL THEN RAISE EXCEPTION 'Autenticação obrigatória' USING ERRCODE='42501'; END IF;
 IF p_registration_fee_coins IS NOT NULL AND
    (p_registration_fee_coins NOT BETWEEN 1000 AND 10000000 OR
     p_registration_fee_coins % 1000 <> 0) THEN
   RAISE EXCEPTION 'Taxa inválida: use entre 1k e 10000k';
 END IF;
 v_result:=public.tla_create_event(
   p_name,p_slug,p_event_date,p_timezone_name,p_description,
   p_host_name,p_host_poppo_id,p_prize_description,p_sponsors,p_rules,p_whatsapp_url
 );
 v_id:=(v_result->>'event_id')::uuid;
 IF v_id IS NULL THEN RAISE EXCEPTION 'Evento não criado'; END IF;
 UPDATE public.events
 SET registration_fee_coins=p_registration_fee_coins
 WHERE id=v_id AND created_by=v_actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Criação de evento não confirmada'; END IF;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_id,v_actor,'registration_fee_configured','event',v_id,
  jsonb_build_object('fee_coins',p_registration_fee_coins,'applies_to','public','informational_only',true));
 PERFORM public.tla_set_sponsor_config(v_id,p_mode,p_members,'{}');
 RETURN v_result || jsonb_build_object('registration_fee_coins',p_registration_fee_coins);
END $function$
;
REVOKE ALL ON FUNCTION public.tla_create_sponsored_event(text,text,date,text,text,text,text,text,text,text,text,integer,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_create_sponsored_event(text,text,date,text,text,text,text,text,text,text,text,integer,text,jsonb) TO authenticated;
COMMIT;

