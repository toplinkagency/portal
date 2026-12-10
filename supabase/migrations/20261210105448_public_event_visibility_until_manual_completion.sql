-- Public event lifecycle: date gates submissions, explicit completion gates visibility.
-- Preserve existing function owners, SECURITY DEFINER, search_path and grants.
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
       'registration_enabled', x.registration_enabled,
       'rounds_count', x.rounds_count,
       'public_available', x.public_available,
       'free_total', x.free_total,
       'free_by_category', jsonb_build_object(
         'tla', x.tla_free,
         'sponsor', x.sponsor_free,
         'public', x.public_free
       ),
       'open_free', x.open_free,
       'waitlist_enabled', x.waitlist_enabled,
       'waitlist_count', x.waitlist_count,
       'banner_path', x.banner_path
     ) ORDER BY x.event_date,x.name
   ),'[]'::jsonb
 )
 FROM (
   SELECT
     e.name,e.slug,e.description,e.event_date,
     CASE WHEN e.event_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN 'closed' ELSE e.status END AS status,
     e.registration_enabled AND e.event_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date AS registration_enabled,
     e.waitlist_enabled AND e.event_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date AS waitlist_enabled,
     e.event_banner_path AS banner_path,
     (SELECT count(*) FROM public.event_waitlist w
      WHERE w.event_id=e.id AND w.status='waiting') AS waitlist_count,
     (SELECT count(*) FROM public.event_rounds r
      WHERE r.event_id=e.id) AS rounds_count,
     COALESCE(f.free_total,0) AS free_total,
     COALESCE(f.tla_free,0) AS tla_free,
     COALESCE(f.sponsor_free,0) AS sponsor_free,
     COALESCE(f.public_free,0) AS public_free,
     COALESCE(f.open_free,0) AS open_free,
     COALESCE(f.public_available,0) AS public_available
   FROM public.events e
   LEFT JOIN LATERAL (
     SELECT
       count(*) AS free_total,
       count(*) FILTER(WHERE s.category='tla') AS tla_free,
       count(*) FILTER(WHERE s.category='sponsor') AS sponsor_free,
       count(*) FILTER(WHERE s.category='public') AS public_free,
       count(*) FILTER(
         WHERE e.status='open' AND e.registration_enabled=TRUE AND e.event_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date
           AND r.status='open' AND a.is_open=TRUE
           AND (s.sponsor_id IS NULL OR EXISTS (SELECT FROM tla_sponsors.members m WHERE m.id=s.sponsor_id AND m.event_id=e.id AND m.is_open))
       ) AS open_free,
       count(*) FILTER(
         WHERE e.registration_enabled=TRUE AND e.event_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date AND r.status='open'
           AND a.is_open=TRUE AND s.category='public'
       ) AS public_available
     FROM public.event_rounds r
     JOIN public.event_slots s ON s.round_id=r.id
       AND s.status='available'
       AND s.position<=r.capacity
     LEFT JOIN public.round_category_access a
       ON a.round_id=r.id AND a.category=s.category
     WHERE r.event_id=e.id
       AND NOT EXISTS (
         SELECT 1 FROM public.registrations reg
         WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed')
       )
   ) f ON TRUE
   WHERE e.archived_at IS NULL
     AND e.status IN ('open','paused','closed')
     AND e.slug NOT LIKE 'tla-teste-%'
   ORDER BY e.event_date,e.name
 ) x;
$function$;

CREATE OR REPLACE FUNCTION public.tla_get_public_event_snapshot(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_slug text := lower(btrim(p_slug));
  v_date date;
  v_snapshot jsonb;
  v_rounds jsonb;
BEGIN
  IF v_slug IS NULL
     OR v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  THEN
    RETURN NULL;
  END IF;

  SELECT e.event_date INTO v_date
  FROM public.events e
  WHERE e.slug = v_slug
    AND e.archived_at IS NULL
    AND e.status IN ('open', 'paused', 'closed');

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_snapshot := public.tla_get_event_snapshot(v_slug);
  IF v_snapshot IS NULL OR v_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RETURN v_snapshot;
  END IF;

  -- Keep the actual administrative state unchanged. Past events are
  -- projected as closed for public registration, not completed.
  SELECT coalesce(jsonb_agg(
    r.value || jsonb_build_object(
      'categories', (SELECT coalesce(jsonb_agg(c.value || '{"registration_open":false}'::jsonb ORDER BY c.ord),'[]'::jsonb)
        FROM jsonb_array_elements(coalesce(r.value->'categories','[]'::jsonb)) WITH ORDINALITY AS c(value,ord)),
      'sponsor_breakdown', (SELECT coalesce(jsonb_agg(s.value || '{"registration_open":false}'::jsonb ORDER BY s.ord),'[]'::jsonb)
        FROM jsonb_array_elements(coalesce(r.value->'sponsor_breakdown','[]'::jsonb)) WITH ORDINALITY AS s(value,ord))
    ) ORDER BY r.ord),'[]'::jsonb)
  INTO v_rounds
  FROM jsonb_array_elements(coalesce(v_snapshot->'rounds','[]'::jsonb)) WITH ORDINALITY AS r(value,ord);

  RETURN v_snapshot || jsonb_build_object(
    'status','closed',
    'registration_enabled',false,
    'waitlist_enabled',false,
    'rounds',v_rounds
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.tla_v42_register_with_consent(p_event_id uuid, p_round_id uuid, p_category text, p_name text, p_poppo_id text, p_flagged boolean, p_rules_accepted boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_registration jsonb;v_rules text;v_fee integer;v_id uuid;
BEGIN
 IF p_rules_accepted IS DISTINCT FROM true THEN RAISE EXCEPTION 'É obrigatório aceitar o regulamento';END IF;
 PERFORM 1 FROM public.events WHERE id=p_event_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado';END IF;
 IF EXISTS (SELECT 1 FROM public.events WHERE id=p_event_id AND event_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date)
 THEN RAISE EXCEPTION 'Evento nao disponivel';END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.tla_sponsor_register(p_event_id uuid, p_round_id uuid, p_category text, p_name text, p_poppo_id text, p_flagged boolean, p_rules_accepted boolean, p_sponsor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_registration jsonb;v_rules text;v_fee integer;v_id uuid;
BEGIN
 IF p_rules_accepted IS DISTINCT FROM true THEN RAISE EXCEPTION 'É obrigatório aceitar o regulamento';END IF;
 PERFORM 1 FROM public.events WHERE id=p_event_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado';END IF;
 IF EXISTS (SELECT 1 FROM public.events WHERE id=p_event_id AND event_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date)
 THEN RAISE EXCEPTION 'Evento nao disponivel';END IF;
 IF EXISTS(SELECT 1 FROM public.event_waitlist w WHERE w.event_id=p_event_id
  AND lower(btrim(w.poppo_id))=lower(btrim(p_poppo_id)) AND w.status='waiting')
 THEN RAISE EXCEPTION 'ID Poppo ja inscrito ou em espera';END IF;
 SELECT coalesce(nullif(btrim(e.rules),''),
 'Uma inscrição ativa por ID Poppo. Confirmação definitiva.'),e.registration_fee_coins
 INTO v_rules,v_fee FROM public.events e WHERE id=p_event_id;
 v_registration:=public.tla_sponsor_register_internal(p_event_id,p_round_id,p_category,p_name,p_poppo_id,p_flagged,p_sponsor_id);
 v_id:=(v_registration->>'registration_id')::uuid;
 UPDATE public.registrations SET rules_accepted_at=now(),rules_fingerprint=md5(v_rules),
 public_fee_coins_at_registration=CASE WHEN lower(p_category)='public' THEN v_fee ELSE NULL END,
 payment_status=CASE WHEN lower(p_category)='public' AND v_fee IS NOT NULL THEN 'pending' ELSE NULL END
 WHERE id=v_id AND event_id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Falha ao guardar consentimento';END IF;
 RETURN v_registration;
END $function$;

CREATE OR REPLACE FUNCTION public.tla_sponsor_waitlist_join(p_event_id uuid, p_name text, p_poppo_id text, p_preferred_round_id uuid, p_declared_category text, p_rules_accepted boolean, p_flagged boolean, p_sponsor_id uuid, p_whatsapp text, p_contact_consent boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_event record; v_position bigint; v_id uuid;
 v_name text:=btrim(p_name); v_poppo text:=btrim(p_poppo_id);
 v_rules text; v_count bigint;
BEGIN
 IF p_rules_accepted IS DISTINCT FROM true OR p_declared_category NOT IN ('tla','sponsor','public')
    OR p_declared_category IS NULL OR v_name IS NULL
    OR length(v_name) NOT BETWEEN 2 AND 100 OR v_name ~ '[[:cntrl:]]'
    OR v_poppo IS NULL OR v_poppo !~ '^[0-9]{1,30}$'
 THEN RAISE EXCEPTION 'Dados de lista de espera invalidos'; END IF;
 SELECT * INTO v_event FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_event.archived_at IS NOT NULL OR v_event.status<>'open'
    OR v_event.event_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date
    OR v_event.waitlist_enabled IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Lista de espera indisponivel'; END IF;
 PERFORM tla_sponsors.check_choice(p_event_id,p_declared_category,p_sponsor_id,false);
 IF (p_whatsapp IS NULL) IS DISTINCT FROM (p_contact_consent IS NOT TRUE)
   OR (p_whatsapp IS NOT NULL AND p_whatsapp !~ '^\+[1-9][0-9]{6,14}$') THEN RAISE EXCEPTION 'Consentimento ou número inválido'; END IF;
 -- Only categories actually configured with a slot in this event may join.
 IF NOT EXISTS (
   SELECT 1 FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
   WHERE r.event_id=p_event_id AND s.category=p_declared_category AND s.sponsor_id IS NOT DISTINCT FROM p_sponsor_id
     AND s.position<=r.capacity
 ) THEN
   RAISE EXCEPTION 'A categoria selecionada não tem vagas configuradas neste evento';
 END IF;
 IF p_preferred_round_id IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public.event_rounds WHERE id=p_preferred_round_id AND event_id=p_event_id
 ) THEN RAISE EXCEPTION 'Grupo de preferencia invalido'; END IF;
 IF EXISTS(SELECT 1 FROM public.registrations WHERE event_id=p_event_id
   AND lower(btrim(poppo_id))=lower(v_poppo) AND status IN ('pending','confirmed'))
 OR EXISTS(SELECT 1 FROM public.event_waitlist WHERE event_id=p_event_id
   AND lower(btrim(poppo_id))=lower(v_poppo) AND status='waiting')
 THEN RAISE EXCEPTION 'ID Poppo ja inscrito ou em espera'; END IF;
 UPDATE public.events SET waitlist_sequence=waitlist_sequence+1
 WHERE id=p_event_id RETURNING waitlist_sequence INTO v_position;
 v_rules:=coalesce(nullif(btrim(v_event.rules),''),
   'Lista de espera não garante vaga. Uma inscrição por ID Poppo.');
 INSERT INTO public.event_waitlist(event_id,participant_name,poppo_id,
    sponsor_id,preferred_round_id,position,declared_category,flagged_for_review,
    rules_accepted_at,rules_fingerprint)
 VALUES(p_event_id,v_name,v_poppo,p_sponsor_id,p_preferred_round_id,v_position,
    p_declared_category,coalesce(p_flagged,false),now(),md5(v_rules))
 RETURNING id INTO v_id;
 IF p_whatsapp IS NOT NULL THEN INSERT INTO tla_contact.waitlist_numbers(waitlist_id,e164) VALUES(v_id,p_whatsapp); END IF;
 SELECT count(*) INTO v_count FROM public.event_waitlist
 WHERE event_id=p_event_id AND status='waiting';
 RETURN jsonb_build_object('success',true,'waitlist_id',v_id,'position',v_position,
  'waiting_count',v_count,'status','waiting','declared_category',p_declared_category);
END; $function$;

CREATE OR REPLACE FUNCTION public.tla_waitlist_join_contact(p_event_id uuid, p_name text, p_poppo_id text, p_preferred_round_id uuid, p_declared_category text, p_rules_accepted boolean, p_flagged boolean, p_whatsapp text, p_contact_consent boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE receipt jsonb;
BEGIN
  IF (p_whatsapp IS NULL) IS DISTINCT FROM (p_contact_consent IS NOT TRUE)
     OR (p_whatsapp IS NOT NULL AND p_whatsapp !~ '^\+[1-9][0-9]{6,14}$') THEN
    RAISE EXCEPTION 'Verifique o WhatsApp e a autorização de contato' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.events WHERE id=p_event_id AND event_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lista de espera indisponivel'; END IF;
  receipt := public.tla_v471_waitlist_join(p_event_id,p_name,p_poppo_id,p_preferred_round_id,
    p_declared_category,p_rules_accepted,p_flagged);
  IF p_whatsapp IS NOT NULL THEN
    INSERT INTO tla_contact.waitlist_numbers(waitlist_id,e164) VALUES((receipt->>'waitlist_id')::uuid,p_whatsapp);
  END IF;
  RETURN receipt;
END $function$;

CREATE OR REPLACE FUNCTION public.tla_submit_requirement(p_request jsonb, p_version uuid, p_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE eid uuid:=(p_request->>'p_event_id')::uuid; sid uuid:=(p_request->>'p_sponsor_id')::uuid;
 waiting boolean:=p_request ? 'p_declared_category'; cat text:=coalesce(p_request->>'p_declared_category',p_request->>'p_category');
 rid uuid:=(p_request->>'p_round_id')::uuid; pref uuid:=(p_request->>'p_preferred_round_id')::uuid;
 who text:=p_request->>'p_name'; poppo text:=p_request->>'p_poppo_id'; flagged boolean:=(p_request->>'p_flagged')::boolean;
 rules boolean:=(p_request->>'p_rules_accepted')::boolean; phone text:=p_request->>'p_whatsapp'; consent boolean:=(p_request->>'p_contact_consent')::boolean;
 v tla_requirement.versions;
BEGIN
 PERFORM 1 FROM public.events WHERE id=eid AND status='open' AND archived_at IS NULL AND event_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date
   AND (CASE WHEN waiting THEN waitlist_enabled ELSE registration_enabled END) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento nao disponivel'; END IF;
 v:=tla_requirement.current_version(eid);
 IF p_confirmed IS DISTINCT FROM true OR p_version IS DISTINCT FROM v.id OR NOT tla_requirement.applies(v,cat,sid) THEN
   RAISE EXCEPTION 'REQUIREMENT_CHANGED' USING ERRCODE='P5501', DETAIL=jsonb_build_object('requirement',tla_requirement.public_config(v))::text;
 END IF;
 PERFORM set_config('tla.participant_requirement',v.id::text,true);
 IF waiting AND sid IS NOT NULL THEN RETURN public.tla_sponsor_waitlist_join(eid,who,poppo,pref,cat,rules,flagged,sid,phone,consent);
 ELSIF waiting THEN RETURN public.tla_waitlist_join_contact(eid,who,poppo,pref,cat,rules,flagged,phone,consent);
 ELSIF sid IS NOT NULL THEN RETURN public.tla_sponsor_register(eid,rid,cat,who,poppo,flagged,rules,sid);
 ELSE RETURN public.tla_v42_register_with_consent(eid,rid,cat,who,poppo,flagged,rules); END IF;
END $function$;

DO $qa$
DECLARE
  ev record; snap jsonb; cat jsonb := public.tla_public_catalog(); entry jsonb;
  actual_count integer; expected_count integer; observed text; expired_id uuid;
BEGIN
  SELECT count(*) INTO expected_count FROM public.events
  WHERE archived_at IS NULL AND status IN ('open','paused','closed') AND slug NOT LIKE 'tla-teste-%';
  SELECT count(*) INTO actual_count FROM jsonb_array_elements(cat);
  IF actual_count <> expected_count THEN RAISE EXCEPTION 'QA catalog visibility count mismatch'; END IF;
  FOR ev IN SELECT id,slug,event_date,status,archived_at FROM public.events LOOP
    snap := public.tla_get_public_event_snapshot(ev.slug);
    SELECT value INTO entry FROM jsonb_array_elements(cat) WHERE value->>'slug'=ev.slug;
    IF ev.archived_at IS NULL AND ev.status IN ('open','paused','closed') THEN
      IF snap IS NULL THEN RAISE EXCEPTION 'QA eligible event detail missing'; END IF;
      IF ev.slug NOT LIKE 'tla-teste-%' AND entry IS NULL THEN RAISE EXCEPTION 'QA eligible event missing from catalog'; END IF;
      IF ev.slug LIKE 'tla-teste-%' AND entry IS NOT NULL THEN RAISE EXCEPTION 'QA test event exposed in catalog'; END IF;
      IF ev.event_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
        IF snap->>'status' IS DISTINCT FROM 'closed' OR snap->>'registration_enabled' IS DISTINCT FROM 'false' OR snap->>'waitlist_enabled' IS DISTINCT FROM 'false'
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(snap->'rounds') AS r(value) CROSS JOIN LATERAL jsonb_array_elements(r.value->'categories') AS c(value) WHERE c.value->>'registration_open' IS DISTINCT FROM 'false')
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(snap->'rounds') AS r(value) CROSS JOIN LATERAL jsonb_array_elements(r.value->'sponsor_breakdown') AS s(value) WHERE s.value->>'registration_open' IS DISTINCT FROM 'false')
        THEN RAISE EXCEPTION 'QA past event not consultation-only'; END IF;
        IF entry IS NOT NULL AND (entry->>'status' IS DISTINCT FROM 'closed' OR entry->>'registration_enabled' IS DISTINCT FROM 'false' OR entry->>'waitlist_enabled' IS DISTINCT FROM 'false' OR entry->>'open_free' IS DISTINCT FROM '0' OR entry->>'public_available' IS DISTINCT FROM '0') THEN
          RAISE EXCEPTION 'QA past catalog entry not consultation-only';
        END IF;
      ELSE
        IF snap IS DISTINCT FROM public.tla_get_event_snapshot(ev.slug) THEN RAISE EXCEPTION 'QA future event payload changed'; END IF;
      END IF;
    ELSE
      IF snap IS NOT NULL OR entry IS NOT NULL THEN RAISE EXCEPTION 'QA ineligible event exposed'; END IF;
    END IF;
  END LOOP;
  SELECT id INTO expired_id FROM public.events WHERE archived_at IS NULL AND event_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date AND status='open' ORDER BY event_date DESC LIMIT 1;
  IF expired_id IS NOT NULL THEN
    BEGIN
      PERFORM public.tla_v42_register_with_consent(expired_id,NULL,'public','QA hotfix','0000000000',false,true);
      RAISE EXCEPTION 'QA expired registration accepted';
    EXCEPTION WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS observed=MESSAGE_TEXT;
      IF observed <> 'Evento nao disponivel' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.tla_sponsor_register(expired_id,NULL,'sponsor','QA hotfix','0000000000',false,true,NULL);
      RAISE EXCEPTION 'QA expired sponsor registration accepted';
    EXCEPTION WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS observed=MESSAGE_TEXT;
      IF observed <> 'Evento nao disponivel' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.tla_waitlist_join_contact(expired_id,'QA hotfix','0000000000',NULL,'public',true,false,NULL,false);
      RAISE EXCEPTION 'QA expired waitlist accepted';
    EXCEPTION WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS observed=MESSAGE_TEXT;
      IF observed <> 'Lista de espera indisponivel' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.tla_sponsor_waitlist_join(expired_id,'QA hotfix','0000000000',NULL,'sponsor',true,false,NULL,NULL,false);
      RAISE EXCEPTION 'QA expired sponsor waitlist accepted';
    EXCEPTION WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS observed=MESSAGE_TEXT;
      IF observed <> 'Lista de espera indisponivel' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.tla_submit_requirement(jsonb_build_object('p_event_id',expired_id,'p_category','public'),NULL,false);
      RAISE EXCEPTION 'QA expired requirement registration accepted';
    EXCEPTION WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS observed=MESSAGE_TEXT;
      IF observed <> 'Evento nao disponivel' THEN RAISE; END IF;
    END;
  END IF;
END;
$qa$;
