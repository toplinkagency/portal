-- TLA Events V4.5: fee disclosure, group batch release and simplified controls.
-- Compatible with existing event, round and registration schemas.
BEGIN;

ALTER TABLE public.events ADD COLUMN IF NOT EXISTS registration_fee_coins integer;
ALTER TABLE public.events DROP CONSTRAINT IF EXISTS tla_v45_registration_fee_coins_valid;
ALTER TABLE public.events ADD CONSTRAINT tla_v45_registration_fee_coins_valid
 CHECK (registration_fee_coins IS NULL OR
   (registration_fee_coins BETWEEN 1000 AND 10000000
    AND registration_fee_coins % 1000 = 0));
COMMENT ON COLUMN public.events.registration_fee_coins
 IS 'Public category informational entry fee, integer Poppo coins. NULL means not specified; the portal does not collect payment.';

CREATE OR REPLACE FUNCTION public.tla_v45_create_event(
 p_name text,p_slug text,p_event_date date,p_timezone_name text,
 p_description text,p_host_name text,p_host_poppo_id text,
 p_prize_description text,p_sponsors text,p_rules text,p_whatsapp_url text,
 p_registration_fee_coins integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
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
 RETURN v_result || jsonb_build_object('registration_fee_coins',p_registration_fee_coins);
END $f$;

CREATE OR REPLACE FUNCTION public.tla_v45_set_registration_fee(
 p_event_id uuid,p_fee_coins integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_actor uuid:=auth.uid();v_previous integer;v_status text;v_archived timestamptz;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN
   RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 IF p_fee_coins IS NOT NULL AND
    (p_fee_coins NOT BETWEEN 1000 AND 10000000 OR p_fee_coins%1000<>0) THEN
   RAISE EXCEPTION 'Taxa inválida: use entre 1k e 10000k'; END IF;
 SELECT registration_fee_coins,status,archived_at
 INTO v_previous,v_status,v_archived
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_archived IS NOT NULL OR v_status='completed' THEN
   RAISE EXCEPTION 'Evento bloqueado'; END IF;
 IF v_previous IS DISTINCT FROM p_fee_coins THEN
   UPDATE public.events
   SET registration_fee_coins=p_fee_coins,updated_at=now() WHERE id=p_event_id;
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(p_event_id,v_actor,'registration_fee_updated','event',p_event_id,
     jsonb_build_object('previous_coins',v_previous,'new_coins',p_fee_coins,
       'applies_to','public','informational_only',true));
 END IF;
 RETURN jsonb_build_object('success',true,'registration_fee_coins',p_fee_coins);
END $f$;

CREATE OR REPLACE FUNCTION public.tla_v45_update_event(
 p_event_id uuid,p_name text,p_description text,p_host_name text,
 p_host_poppo_id text,p_prize_description text,p_sponsors text,
 p_rules text,p_whatsapp_url text,p_registration_fee_coins integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_details jsonb;v_fee jsonb;
BEGIN
 v_details:=public.tla_v4_update_event(
   p_event_id,p_name,p_description,p_host_name,p_host_poppo_id,
   p_prize_description,p_sponsors,p_rules,p_whatsapp_url
 );
 v_fee:=public.tla_v45_set_registration_fee(p_event_id,p_registration_fee_coins);
 IF v_details->>'success' <> 'true' OR v_fee->>'success' <> 'true' THEN
   RAISE EXCEPTION 'Alteração de evento não confirmada'; END IF;
 RETURN jsonb_build_object('success',true,'registration_fee_coins',p_registration_fee_coins);
END $f$;

CREATE OR REPLACE FUNCTION public.tla_v45_management_summary(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_result jsonb;v_tot integer;v_open integer;v_cats jsonb;v_status text;v_reg boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN
   RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT status,registration_enabled INTO v_status,v_reg
 FROM public.events WHERE id=p_event_id AND archived_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento indisponível'; END IF;
 SELECT count(*),count(*) FILTER(WHERE status='open')
 INTO v_tot,v_open FROM public.event_rounds WHERE event_id=p_event_id;
 SELECT jsonb_object_agg(c.category,jsonb_build_object('open',c.open_count,'total',v_tot))
 INTO v_cats FROM(
   SELECT cat.category,
    (SELECT count(*) FROM public.event_rounds r
     JOIN public.round_category_access a ON a.round_id=r.id AND a.category=cat.category
     WHERE r.event_id=p_event_id AND a.is_open=true) open_count
   FROM (VALUES ('tla'),('sponsor'),('public')) cat(category)
 ) c;
 v_result:=jsonb_build_object('groups_total',v_tot,'groups_open',v_open,
   'categories',v_cats,'status',v_status,'registration_enabled',v_reg);
 RETURN v_result;
END $f$;

CREATE OR REPLACE FUNCTION public.tla_v45_release_group_summary(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN
   RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'round_id',r.id,'round_number',r.round_number,'status',r.status,
   'tla_free', (SELECT count(*) FROM public.event_slots s
     WHERE s.round_id=r.id AND s.category='tla' AND s.status='available'
     AND NOT EXISTS(SELECT 1 FROM public.registrations reg WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed'))),
   'sponsor_free', (SELECT count(*) FROM public.event_slots s
     WHERE s.round_id=r.id AND s.category='sponsor' AND s.status='available'
     AND NOT EXISTS(SELECT 1 FROM public.registrations reg WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed'))),
   'public_free', (SELECT count(*) FROM public.event_slots s
     WHERE s.round_id=r.id AND s.category='public' AND s.status='available'
     AND NOT EXISTS(SELECT 1 FROM public.registrations reg WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed')))
 ) ORDER BY r.round_number), '[]'::jsonb) INTO v_result
 FROM public.event_rounds r JOIN public.events e ON e.id=r.event_id
 WHERE e.id=p_event_id AND e.archived_at IS NULL;
 RETURN v_result;
END $f$;

-- Locks each group's row so concurrent registrations cannot steal a vacancy
-- being transferred. Slots with pending/confirmed registrations are NEVER released.
CREATE OR REPLACE FUNCTION public.tla_v45_release_group(
 p_event_id uuid,p_round_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE v_actor uuid:=auth.uid();v_event_status text;v_archived timestamptz;
 v_round_number integer;v_slot record;v_changed integer:=0;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN
   RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT status,archived_at INTO v_event_status,v_archived FROM public.events
 WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_archived IS NOT NULL OR v_event_status IN ('completed','closed') THEN
   RAISE EXCEPTION 'Evento não disponível para libertação de vagas';END IF;
 SELECT round_number INTO v_round_number FROM public.event_rounds
 WHERE id=p_round_id AND event_id=p_event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Grupo inválido';END IF;
 FOR v_slot IN
   SELECT s.id FROM public.event_slots s
   WHERE s.round_id=p_round_id AND s.category IN ('tla','sponsor')
     AND s.status='available'
     AND NOT EXISTS(
       SELECT 1 FROM public.registrations reg WHERE reg.slot_id=s.id
         AND reg.status IN ('pending','confirmed')
     ) ORDER BY s.position FOR UPDATE OF s
 LOOP
   PERFORM public.tla_release_slot_to_public(v_slot.id);
   v_changed:=v_changed+1;
 END LOOP;
 IF v_changed>0 THEN
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(p_event_id,v_actor,'group_free_slots_released','event_round',p_round_id,
    jsonb_build_object('round_number',v_round_number,'released',v_changed));
 END IF;
 RETURN jsonb_build_object('success',true,'round_number',v_round_number,'released',v_changed);
END $f$;

REVOKE ALL ON FUNCTION public.tla_v45_create_event(text,text,date,text,text,text,text,text,text,text,text,integer) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v45_set_registration_fee(uuid,integer) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v45_update_event(uuid,text,text,text,text,text,text,text,text,integer) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v45_management_summary(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v45_release_group_summary(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v45_release_group(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v45_create_event(text,text,date,text,text,text,text,text,text,text,text,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v45_set_registration_fee(uuid,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v45_update_event(uuid,text,text,text,text,text,text,text,text,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v45_management_summary(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v45_release_group_summary(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v45_release_group(uuid,uuid) TO authenticated;

-- Keep a per-registration snapshot of the disclosed public fee for audit.
ALTER TABLE public.registrations ADD COLUMN IF NOT EXISTS public_fee_coins_at_registration integer;
COMMENT ON COLUMN public.registrations.public_fee_coins_at_registration IS
 'Informational public-category fee at the moment of registration; not payment evidence.';
CREATE OR REPLACE FUNCTION public.tla_v42_register_with_consent(p_event_id uuid, p_round_id uuid, p_category text, p_name text, p_poppo_id text, p_flagged boolean, p_rules_accepted boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_registration jsonb;
 v_rules text;
 v_fee integer;
 v_id uuid;
BEGIN
 IF p_rules_accepted IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'É obrigatório aceitar o regulamento';
 END IF;

 SELECT coalesce(nullif(btrim(e.rules),''),
   'Uma inscrição ativa por ID Poppo em cada evento. Após a confirmação, não é possível alterar, cancelar ou trocar de grupo.')
 , e.registration_fee_coins INTO v_rules,v_fee FROM public.events e WHERE id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado'; END IF;

 v_registration := public.tla_register_internal(
   p_event_id,p_round_id,p_category,p_name,p_poppo_id,p_flagged
 );
 v_id:=(v_registration->>'registration_id')::uuid;
 UPDATE public.registrations SET
   rules_accepted_at=now(),
   rules_fingerprint=md5(v_rules),
   public_fee_coins_at_registration=CASE WHEN lower(p_category)='public' THEN v_fee ELSE NULL END
 WHERE id=v_id AND event_id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Não foi possível registrar o consentimento'; END IF;
 RETURN v_registration;
END
$function$
;

-- Append fee to existing snapshot and editing settings (keep all existing keys).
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
CREATE OR REPLACE FUNCTION public.tla_v4_get_event_settings(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_data jsonb;
BEGIN
 IF NOT public.tla_can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Acesso nao autorizado' USING ERRCODE='42501';END IF;
 SELECT jsonb_build_object('id',id,'name',name,'slug',slug,'status',status,'event_date',event_date,'registration_enabled',registration_enabled,'registration_fee_coins',registration_fee_coins,
   'description',description,'host_name',host_name,'host_poppo_id',host_poppo_id,'prize_description',prize_description,
   'sponsors',sponsors,'rules',rules,'whatsapp_url',whatsapp_url,'archived',archived_at IS NOT NULL)
 INTO v_data FROM public.events WHERE id=p_event_id;
 IF v_data IS NULL THEN RAISE EXCEPTION 'Evento nao encontrado';END IF;
 RETURN v_data;
END $function$
;

COMMIT;
