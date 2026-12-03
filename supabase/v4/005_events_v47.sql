-- TLA Events V4.7: private unlimited public-only queue and payment review
BEGIN;
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS waitlist_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS waitlist_sequence bigint NOT NULL DEFAULT 0;
ALTER TABLE public.registrations
  ADD COLUMN IF NOT EXISTS payment_status text,
  ADD COLUMN IF NOT EXISTS payment_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS payment_updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.registrations DROP CONSTRAINT IF EXISTS tla_v47_payment_status_check;
ALTER TABLE public.registrations ADD CONSTRAINT tla_v47_payment_status_check
 CHECK (payment_status IS NULL OR payment_status IN ('pending','paid'));

CREATE TABLE IF NOT EXISTS public.event_waitlist(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
 participant_name text NOT NULL CHECK(length(btrim(participant_name)) BETWEEN 2 AND 100),
 poppo_id text NOT NULL CHECK(poppo_id ~ '^[0-9]{1,30}$'),
 preferred_round_id uuid REFERENCES public.event_rounds(id) ON DELETE SET NULL,
 position bigint NOT NULL CHECK(position>=1),
 status text NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','removed')),
 flagged_for_review boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 rules_accepted_at timestamptz NOT NULL DEFAULT now(),
 rules_fingerprint text,
 removed_at timestamptz,
 removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 removal_reason text,
 UNIQUE(event_id,position)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_waitlist_active_poppo ON public.event_waitlist
(event_id,lower(btrim(poppo_id))) WHERE status='waiting';
CREATE INDEX IF NOT EXISTS idx_waitlist_event_position ON public.event_waitlist(event_id,status,position);
ALTER TABLE public.event_waitlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_waitlist FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.event_waitlist TO service_role;
COMMENT ON TABLE public.event_waitlist IS 'Lista de espera pública sem vagas limitadas e sem atribuição de slots; posições nunca reutilizadas.';

CREATE OR REPLACE FUNCTION public.tla_v47_waitlist_join(
 p_event_id uuid,p_name text,p_poppo_id text,p_preferred_round_id uuid,
 p_rules_accepted boolean,p_confirm_external boolean,p_flagged boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_status text;v_archived timestamptz;v_enabled boolean;
 v_position bigint;v_id uuid;v_name text:=btrim(p_name);v_poppo text:=btrim(p_poppo_id);
 v_rules text;v_count bigint;
BEGIN
 IF p_rules_accepted IS DISTINCT FROM true OR p_confirm_external IS DISTINCT FROM true
  OR v_name IS NULL OR length(v_name) NOT BETWEEN 2 AND 100 OR v_name ~ '[[:cntrl:]]'
  OR v_poppo IS NULL OR v_poppo !~ '^[0-9]{1,30}$'
 THEN RAISE EXCEPTION 'Dados de lista de espera invalidos';END IF;
 -- Guarantees that waiting members and normal registrations cannot be created
 -- concurrently for one Poppo ID by serializing on the event row.
 SELECT status,archived_at,waitlist_enabled,
   coalesce(nullif(btrim(rules),''),
      'Lista de espera não garante vaga. Uma inscrição por ID Poppo.')
 INTO v_status,v_archived,v_enabled,v_rules
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_archived IS NOT NULL OR v_status<>'open' OR v_enabled IS DISTINCT FROM TRUE
 THEN RAISE EXCEPTION 'Lista de espera indisponivel';END IF;
 IF p_preferred_round_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM public.event_rounds WHERE id=p_preferred_round_id AND event_id=p_event_id
 ) THEN RAISE EXCEPTION 'Grupo de preferencia invalido';END IF;
 IF EXISTS(SELECT 1 FROM public.registrations r WHERE r.event_id=p_event_id
    AND lower(btrim(r.poppo_id))=lower(v_poppo) AND r.status IN ('pending','confirmed'))
 OR EXISTS(SELECT 1 FROM public.event_waitlist w WHERE w.event_id=p_event_id
    AND lower(btrim(w.poppo_id))=lower(v_poppo) AND w.status='waiting')
 THEN RAISE EXCEPTION 'ID Poppo ja inscrito ou em espera';END IF;
 UPDATE public.events SET waitlist_sequence=waitlist_sequence+1
 WHERE id=p_event_id RETURNING waitlist_sequence INTO v_position;
 INSERT INTO public.event_waitlist(event_id,participant_name,poppo_id,
  preferred_round_id,position,flagged_for_review,rules_accepted_at,rules_fingerprint)
 VALUES(p_event_id,v_name,v_poppo,p_preferred_round_id,v_position,
   coalesce(p_flagged,false),now(),md5(v_rules)) RETURNING id INTO v_id;
 SELECT count(*) INTO v_count FROM public.event_waitlist WHERE event_id=p_event_id AND status='waiting';
 RETURN jsonb_build_object('success',true,'waitlist_id',v_id,'position',v_position,
  'waiting_count',v_count,'status','waiting');
END $f$;

CREATE OR REPLACE FUNCTION public.tla_v47_set_waitlist_enabled(
 p_event_id uuid,p_enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_actor uuid:=auth.uid();v_previous boolean;v_status text;v_archived timestamptz;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 IF p_enabled IS NULL THEN RAISE EXCEPTION 'Estado inválido';END IF;
 SELECT waitlist_enabled,status,archived_at INTO v_previous,v_status,v_archived
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_archived IS NOT NULL THEN RAISE EXCEPTION 'Evento indisponível';END IF;
 IF p_enabled AND v_status<>'open' THEN RAISE EXCEPTION 'Abra o evento antes de ativar a lista de espera';END IF;
 IF v_previous IS DISTINCT FROM p_enabled THEN
  UPDATE public.events SET waitlist_enabled=p_enabled,updated_at=now() WHERE id=p_event_id;
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(p_event_id,v_actor,'waitlist_toggle','event',p_event_id,
   jsonb_build_object('before',v_previous,'after',p_enabled));
 END IF;
 RETURN jsonb_build_object('success',true,'enabled',p_enabled);
END $f$;

CREATE OR REPLACE FUNCTION public.tla_v47_list_waitlist(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',w.id,'name',w.participant_name,'poppo_id',w.poppo_id,
   'position',w.position,'created_at',w.created_at,
   'preferred_round_id',w.preferred_round_id,
   'preferred_group',r.round_number,'preferred_time',r.start_time,
   'flagged',w.flagged_for_review
 ) ORDER BY w.position),'[]'::jsonb) INTO v_result
 FROM public.event_waitlist w
 LEFT JOIN public.event_rounds r ON r.id=w.preferred_round_id
 WHERE w.event_id=p_event_id AND w.status='waiting';
 RETURN v_result;
END $f$;

CREATE OR REPLACE FUNCTION public.tla_v47_remove_waitlist(
 p_waitlist_id uuid,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_actor uuid:=auth.uid();v_event uuid;v_pos bigint;v_reason text:=nullif(btrim(p_reason),'');
BEGIN
 IF v_actor IS NULL OR v_reason IS NULL OR length(v_reason) NOT BETWEEN 5 AND 500
 THEN RAISE EXCEPTION 'Motivo obrigatório (5 a 500 caracteres)';END IF;
 SELECT event_id,position INTO v_event,v_pos FROM public.event_waitlist
 WHERE id=p_waitlist_id AND status='waiting' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Entrada da lista de espera não encontrada';END IF;
 IF NOT public.tla_can_manage_event(v_event) THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 UPDATE public.event_waitlist SET status='removed',removed_at=now(),
  removed_by=v_actor,removal_reason=v_reason,updated_at=now() WHERE id=p_waitlist_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_event,v_actor,'waitlist_entry_removed','waitlist',p_waitlist_id,
 jsonb_build_object('position',v_pos,'reason',v_reason));
 RETURN jsonb_build_object('success',true,'removed_position',v_pos);
END $f$;

CREATE OR REPLACE FUNCTION public.tla_v47_update_payment(
 p_registration_id uuid,p_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_actor uuid:=auth.uid();v_event uuid;v_cat text;v_state text;v_old text;v_fee integer;
BEGIN
 IF v_actor IS NULL OR p_status NOT IN ('paid','pending') OR p_status IS NULL
 THEN RAISE EXCEPTION 'Estado inválido';END IF;
 SELECT event_id,category,status,payment_status,public_fee_coins_at_registration
 INTO v_event,v_cat,v_state,v_old,v_fee FROM public.registrations
 WHERE id=p_registration_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Inscrição não encontrada';END IF;
 IF NOT public.tla_can_manage_event(v_event) THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 IF v_cat<>'public' OR v_fee IS NULL OR v_state NOT IN ('pending','confirmed')
 THEN RAISE EXCEPTION 'Sem taxa pública aplicável a esta inscrição';END IF;
 IF v_old IS DISTINCT FROM p_status THEN
  UPDATE public.registrations SET payment_status=p_status,payment_updated_at=now(),
   payment_updated_by=v_actor,updated_at=now() WHERE id=p_registration_id;
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(v_event,v_actor,'public_payment_status_changed','registration',p_registration_id,
   jsonb_build_object('before',v_old,'after',p_status,'fee_coins',v_fee));
 END IF;
 RETURN jsonb_build_object('success',true,'payment_status',p_status);
END $f$;

-- Server-side consent + atomic duplicate guard across normal and waitlist.
CREATE OR REPLACE FUNCTION public.tla_v42_register_with_consent(
 p_event_id uuid,p_round_id uuid,p_category text,p_name text,p_poppo_id text,
 p_flagged boolean,p_rules_accepted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_registration jsonb;v_rules text;v_fee integer;v_id uuid;
BEGIN
 IF p_rules_accepted IS DISTINCT FROM true THEN RAISE EXCEPTION 'É obrigatório aceitar o regulamento';END IF;
 PERFORM 1 FROM public.events WHERE id=p_event_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado';END IF;
 IF EXISTS(SELECT 1 FROM public.event_waitlist w WHERE w.event_id=p_event_id
  AND lower(btrim(w.poppo_id))=lower(btrim(p_poppo_id)) AND w.status='waiting')
 THEN RAISE EXCEPTION 'ID Poppo ja inscrito ou em espera';END IF;
 SELECT coalesce(nullif(btrim(e.rules),''),
 'Uma inscrição ativa por ID Poppo. Confirmação definitiva.'),e.registration_fee_coins
 INTO v_rules,v_fee FROM public.events e WHERE id=p_event_id;
 v_registration:=public.tla_register_internal(p_event_id,p_round_id,p_category,p_name,p_poppo_id,p_flagged);
 v_id:=(v_registration->>'registration_id')::uuid;
 UPDATE public.registrations SET rules_accepted_at=now(),rules_fingerprint=md5(v_rules),
 public_fee_coins_at_registration=CASE WHEN lower(p_category)='public' THEN v_fee ELSE NULL END,
 payment_status=CASE WHEN lower(p_category)='public' AND v_fee IS NOT NULL THEN 'pending' ELSE NULL END
 WHERE id=v_id AND event_id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Falha ao guardar consentimento';END IF;
 RETURN v_registration;
END $f$;

UPDATE public.registrations SET payment_status='pending'
WHERE category='public' AND public_fee_coins_at_registration IS NOT NULL
AND payment_status IS NULL AND status IN ('pending','confirmed');

REVOKE ALL ON FUNCTION public.tla_v47_waitlist_join(uuid,text,text,uuid,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v47_waitlist_join(uuid,text,text,uuid,boolean,boolean,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.tla_v47_set_waitlist_enabled(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v47_set_waitlist_enabled(uuid,boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.tla_v47_list_waitlist(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v47_list_waitlist(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.tla_v47_remove_waitlist(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v47_remove_waitlist(uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.tla_v47_update_payment(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v47_update_payment(uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.tla_v42_register_with_consent(uuid,uuid,text,text,text,boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v42_register_with_consent(uuid,uuid,text,text,text,boolean,boolean) TO service_role;

-- Preserve existing read-only response contracts while adding new fields.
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
        'public_available', x.public_available,
        'waitlist_enabled', x.waitlist_enabled,
        'waitlist_count', x.waitlist_count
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

      e.waitlist_enabled,
      (SELECT count(*) FROM public.event_waitlist w WHERE w.event_id=e.id AND w.status='waiting') AS waitlist_count,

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
CREATE OR REPLACE FUNCTION public.tla_v47_waitlist_settings(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_enabled boolean;v_status text;v_archived timestamptz;v_count bigint;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT waitlist_enabled,status,archived_at INTO v_enabled,v_status,v_archived
 FROM public.events WHERE id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado';END IF;
 SELECT count(*) INTO v_count FROM public.event_waitlist w
 WHERE w.event_id=p_event_id AND w.status='waiting';
 RETURN jsonb_build_object('enabled',v_enabled,'event_status',v_status,
  'archived',v_archived IS NOT NULL,'waiting_count',v_count);
END $f$;
REVOKE ALL ON FUNCTION public.tla_v47_waitlist_settings(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v47_waitlist_settings(uuid) TO authenticated;

-- Never delete queue history by cascading the event. Audit is preserved.
CREATE OR REPLACE FUNCTION public.tla_v42_delete_draft_event(p_event_id uuid, p_confirm_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_actor uuid := auth.uid();
 v_slug text;
 v_name text;
 v_status text;
 v_archived timestamptz;
BEGIN
 IF v_actor IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.admin_users a
   WHERE a.user_id=v_actor AND a.is_active=true
     AND a.role='super_admin' AND a.account_status='active'
 ) THEN RAISE EXCEPTION 'Apenas o Super Administrador pode excluir eventos'
   USING ERRCODE='42501'; END IF;

 SELECT e.slug,e.name,e.status,e.archived_at
 INTO v_slug,v_name,v_status,v_archived
 FROM public.events e
 WHERE e.id=p_event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado'; END IF;
 IF v_status='completed' OR v_archived IS NOT NULL THEN
   RAISE EXCEPTION 'Evento concluído/arquivado: a exclusão definitiva está bloqueada';
 END IF;
 IF p_confirm_slug IS DISTINCT FROM v_slug THEN
   RAISE EXCEPTION 'Confirmação inválida: digite exatamente o identificador do evento';
 END IF;
 IF EXISTS(SELECT 1 FROM public.event_waitlist WHERE event_id=p_event_id) THEN
   RAISE EXCEPTION 'Evento com histórico da lista de espera: arquive em vez de excluir';
 END IF;
 IF EXISTS(SELECT 1 FROM public.registrations WHERE event_id=p_event_id) THEN
   RAISE EXCEPTION 'Evento com histórico de inscrições: exclua apenas através de arquivamento';
 END IF;
 -- Foreign keys on groups/slots/access/permissions cascade. Audit records
 -- are kept via ON DELETE SET NULL and this log records who deleted.
 DELETE FROM public.events WHERE id=p_event_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(NULL,v_actor,'draft_event_deleted','event',p_event_id,
   jsonb_build_object('name',v_name,'slug',v_slug,'previous_status',v_status));
 RETURN jsonb_build_object('success',true,'deleted_event_id',p_event_id);
END
$function$
;
COMMIT;