-- V4.8 security hardening: consistent active account-state guard for legacy SECURITY DEFINER RPCs.
-- Preserve function signatures and public behavior for active administrators.

-- tla_admin_free_reserved_slots: 1 role checks hardened
CREATE OR REPLACE FUNCTION public.tla_admin_free_reserved_slots(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN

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
        'slot_id', x.slot_id,
        'round_number', x.round_number,
        'position', x.position,
        'category', x.category
      )
      ORDER BY x.round_number, x.position
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT
      s.id AS slot_id,
      r.round_number,
      s.position,
      s.category
    FROM public.event_slots s
    JOIN public.event_rounds r
      ON r.id = s.round_id
    JOIN public.events e
      ON e.id = r.event_id
    WHERE e.id = p_event_id
      AND e.archived_at IS NULL
      AND s.category IN ('tla', 'sponsor')
      AND s.status = 'available'
      AND NOT EXISTS (
        SELECT 1
        FROM public.registrations reg
        WHERE reg.slot_id = s.id
          AND reg.status IN (
            'pending', 'confirmed'
          )
      )
    ORDER BY r.round_number, s.position
    LIMIT 500
  ) x;

  RETURN v_result;
END;
$function$;

-- tla_admin_get_rounds: 1 role checks hardened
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
        'capacity', r.capacity,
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
$function$;

-- tla_admin_list_accounts: 1 role checks hardened
CREATE OR REPLACE FUNCTION public.tla_admin_list_accounts()
 RETURNS TABLE(user_id uuid, display_name text, email text, role text, is_active boolean, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN

    -- Apenas o Super Admin ativo pode consultar
    IF auth.uid() IS NULL
       OR NOT EXISTS (
           SELECT 1
           FROM public.admin_users a
           WHERE a.user_id = auth.uid()
             AND a.role = 'super_admin'
             AND a.is_active = TRUE
      AND a.account_status='active'
      AND a.must_change_password=false
       )
    THEN
        RAISE EXCEPTION
            'Acesso exclusivo ao Super Administrador'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        a.user_id,
        a.display_name,
        u.email::text,
        a.role,
        a.is_active,
        a.created_at
    FROM public.admin_users a
    JOIN auth.users u
      ON u.id = a.user_id
    ORDER BY
        CASE WHEN a.role = 'super_admin'
             THEN 0 ELSE 1 END,
        a.created_at ASC;

END;
$function$;

-- tla_admin_list_events: 1 role checks hardened
CREATE OR REPLACE FUNCTION public.tla_admin_list_events()
 RETURNS TABLE(event_id uuid, event_name text, event_slug text, event_status text, event_date date, rounds_count bigint, registrations_count bigint, archived boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
BEGIN

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Acesso nao autorizado'
            USING ERRCODE = '42501';
    END IF;

    SELECT a.role::TEXT
    INTO v_role
    FROM public.admin_users a
    WHERE a.user_id = v_user_id
      AND a.is_active = TRUE
      AND a.account_status='active'
      AND a.must_change_password=false;

    IF v_role IS NULL
       OR v_role NOT IN ('super_admin', 'organizer')
    THEN
        RAISE EXCEPTION 'Permissao administrativa necessaria'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        e.id,
        e.name::TEXT,
        e.slug::TEXT,
        e.status::TEXT,
        e.event_date::DATE,

        (
            SELECT COUNT(*)
            FROM public.event_rounds r
            WHERE r.event_id = e.id
        ),

        (
            SELECT COUNT(*)
            FROM public.registrations reg
            WHERE reg.event_id = e.id
              AND reg.status IN ('pending', 'confirmed')
        ),

        e.archived_at IS NOT NULL

    FROM public.events e

    WHERE
        v_role = 'super_admin'

        OR EXISTS (
            SELECT 1
            FROM public.event_permissions ep
            WHERE ep.event_id = e.id
              AND ep.user_id = v_user_id
              AND ep.can_manage = TRUE
        )

    ORDER BY
        e.event_date DESC NULLS LAST,
        e.created_at DESC;

END;
$function$;

-- tla_admin_operate: 2 role checks hardened
CREATE OR REPLACE FUNCTION public.tla_admin_operate(p_event_id uuid, p_operation text, p_slot_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_is_super boolean;
  v_can_manage boolean;
BEGIN

  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users a
    WHERE a.user_id = v_user_id
      AND a.is_active = true
      AND a.account_status='active'
      AND a.must_change_password=false
      AND a.role = 'super_admin'
  )
  INTO v_is_super;

  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users a
    WHERE a.user_id = v_user_id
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
              AND ep.user_id = v_user_id
              AND ep.can_manage = true
          )
        )
      )
  )
  INTO v_can_manage;

  IF NOT v_can_manage THEN
    RAISE EXCEPTION 'Acesso nao autorizado'
      USING ERRCODE = '42501';
  END IF;

  IF p_operation = 'archive' THEN

    PERFORM public.tla_archive_event(p_event_id);

    IF NOT EXISTS (
      SELECT 1
      FROM public.events
      WHERE id = p_event_id
        AND archived_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION
        'O arquivo nao foi confirmado';
    END IF;

  ELSIF p_operation = 'unarchive' THEN

    IF NOT v_is_super THEN
      RAISE EXCEPTION
        'Apenas o Super Admin pode recuperar eventos'
        USING ERRCODE = '42501';
    END IF;

    PERFORM public.tla_unarchive_event(p_event_id);

    IF NOT EXISTS (
      SELECT 1
      FROM public.events
      WHERE id = p_event_id
        AND archived_at IS NULL
    ) THEN
      RAISE EXCEPTION
        'A recuperacao nao foi confirmada';
    END IF;

  ELSIF p_operation = 'release' THEN

    IF p_slot_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.event_slots s
      JOIN public.event_rounds r
        ON r.id = s.round_id
      JOIN public.events e
        ON e.id = r.event_id
      WHERE e.id = p_event_id
        AND e.archived_at IS NULL
        AND s.id = p_slot_id
        AND s.category IN ('tla', 'sponsor')
        AND s.status = 'available'
        AND NOT EXISTS (
          SELECT 1
          FROM public.registrations reg
          WHERE reg.slot_id = s.id
            AND reg.status IN (
              'pending', 'confirmed'
            )
        )
    ) THEN
      RAISE EXCEPTION
        'Vaga reservada indisponivel';
    END IF;

    PERFORM public.tla_release_slot_to_public(
      p_slot_id
    );

    IF NOT EXISTS (
      SELECT 1
      FROM public.event_slots
      WHERE id = p_slot_id
        AND category = 'public'
    ) THEN
      RAISE EXCEPTION
        'A conversao nao foi confirmada';
    END IF;

  ELSE
    RAISE EXCEPTION 'Operacao desconhecida';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'operation', p_operation
  );

END;
$function$;

-- tla_admin_set_round_status: 1 role checks hardened
CREATE OR REPLACE FUNCTION public.tla_admin_set_round_status(p_round_id uuid, p_new_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_event_id uuid;
  v_event_status text;
  v_archived_at timestamptz;
  v_current_status text;
BEGIN
  IF p_new_status IS NULL
     OR p_new_status NOT IN ('open', 'closed')
  THEN
    RAISE EXCEPTION 'Estado de ronda invalido';
  END IF;

  SELECT
    r.event_id,
    r.status,
    e.status,
    e.archived_at
  INTO
    v_event_id,
    v_current_status,
    v_event_status,
    v_archived_at
  FROM public.event_rounds r
  JOIN public.events e
    ON e.id = r.event_id
  WHERE r.id = p_round_id
  FOR UPDATE OF e, r;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ronda nao encontrada';
  END IF;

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
            WHERE ep.event_id = v_event_id
              AND ep.user_id = a.user_id
              AND ep.can_manage = true
          )
        )
      )
  ) THEN
    RAISE EXCEPTION 'Acesso nao autorizado'
      USING ERRCODE = '42501';
  END IF;

  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Evento arquivado';
  END IF;

  IF p_new_status = 'open'
     AND v_event_status <> 'open'
  THEN
    RAISE EXCEPTION
      'O evento deve estar aberto';
  END IF;

  IF v_current_status <> p_new_status THEN
    UPDATE public.event_rounds
    SET status = p_new_status
    WHERE id = p_round_id;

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
      auth.uid(),
      'round_status_changed',
      'event_round',
      p_round_id,
      jsonb_build_object(
        'previous_status', v_current_status,
        'new_status', p_new_status
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'status', p_new_status
  );
END;
$function$;

-- tla_create_event: 1 role checks hardened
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
$function$;

-- tla_unarchive_event: 1 role checks hardened
CREATE OR REPLACE FUNCTION public.tla_unarchive_event(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor UUID;
    v_archived_at TIMESTAMPTZ;
    v_status TEXT;
BEGIN

    v_actor := auth.uid();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION
            'Autenticacao obrigatoria';
    END IF;

    -- Confirmar Super Admin ativo

    IF NOT EXISTS (
        SELECT 1
        FROM public.admin_users
        WHERE user_id = v_actor
          AND role = 'super_admin'
          AND is_active = TRUE
      AND account_status='active'
      AND must_change_password=false
    ) THEN
        RAISE EXCEPTION
            'Operacao exclusiva do Super Admin';
    END IF;

    -- Bloquear evento durante a operacao

    SELECT archived_at, status
    INTO v_archived_at, v_status
    FROM public.events
    WHERE id = p_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Evento nao encontrado';
    END IF;

    IF v_archived_at IS NULL THEN
        RAISE EXCEPTION
            'Evento nao esta arquivado';
    END IF;

    IF v_status <> 'completed' THEN
        RAISE EXCEPTION
            'Estado do evento invalido';
    END IF;

    -- Autorizar apenas esta operacao especifica

    PERFORM set_config(
        'tla.unarchive_event_id',
        p_event_id::TEXT,
        TRUE
    );

    -- Retirar do arquivo

    UPDATE public.events
    SET archived_at = NULL,
        updated_at = NOW()
    WHERE id = p_event_id;

    -- Limpar autorizacao temporaria

    PERFORM set_config(
        'tla.unarchive_event_id',
        '',
        TRUE
    );

    -- Registar no historico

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
        'event_unarchived',
        'event',
        p_event_id,
        jsonb_build_object(
            'previous_status', 'archived',
            'new_status', 'completed',
            'previous_archived_at', v_archived_at
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'event_id', p_event_id,
        'status', 'completed',
        'archived', FALSE
    );

END;
$function$;

-- tla_v4_list_organizers: 1 role checks hardened
CREATE OR REPLACE FUNCTION public.tla_v4_list_organizers(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_data jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=auth.uid() AND role='super_admin' AND is_active=true
      AND account_status='active'
      AND must_change_password=false) THEN RAISE EXCEPTION 'Apenas Super Admin' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.events WHERE id=p_event_id) THEN RAISE EXCEPTION 'Evento nao encontrado';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',a.user_id,'display_name',a.display_name,'username',a.username,
   'is_active',a.is_active,'assigned',coalesce(ep.can_manage,false)) ORDER BY a.display_name),'[]'::jsonb) INTO v_data
 FROM public.admin_users a LEFT JOIN public.event_permissions ep ON ep.event_id=p_event_id AND ep.user_id=a.user_id WHERE a.role='organizer';
 RETURN v_data;
END $function$;

-- tla_v4_set_organizer_access: 1 role checks hardened
CREATE OR REPLACE FUNCTION public.tla_v4_set_organizer_access(p_event_id uuid, p_user_id uuid, p_can_manage boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid();v_old boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=v_actor AND role='super_admin' AND is_active=true
      AND account_status='active'
      AND must_change_password=false) THEN RAISE EXCEPTION 'Apenas Super Admin' USING ERRCODE='42501';END IF;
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
END $function$;

-- The remaining authenticated SECURITY DEFINER RPCs are deliberately callable
-- from the admin UI but still validate event permissions or delegate to guarded RPCs.
