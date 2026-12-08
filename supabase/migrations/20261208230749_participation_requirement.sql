BEGIN;
CREATE SCHEMA tla_requirement;
REVOKE ALL ON SCHEMA tla_requirement FROM PUBLIC,anon,authenticated;
CREATE TABLE tla_requirement.versions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES public.events ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0),
 enabled boolean NOT NULL,
 body text NOT NULL CHECK(char_length(body)<=3000),
 audience text[] NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor uuid NOT NULL,
 UNIQUE(event_id,revision), UNIQUE(event_id,id)
);
CREATE TABLE tla_requirement.declarations(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 event_id uuid NOT NULL REFERENCES public.events ON DELETE CASCADE,
 registration_id uuid REFERENCES public.registrations ON DELETE CASCADE,
 waitlist_id uuid REFERENCES public.event_waitlist ON DELETE CASCADE,
 version_id uuid,
 source text NOT NULL CHECK(source IN ('participant','admin','exempt')),
 category text NOT NULL CHECK(category IN ('tla','sponsor','public')),
 sponsor_id uuid,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor uuid,
 CHECK(num_nonnulls(registration_id,waitlist_id)=1),
 CHECK(source<>'participant' OR (version_id IS NOT NULL AND actor IS NULL)),
 FOREIGN KEY(event_id,version_id) REFERENCES tla_requirement.versions(event_id,id) ON DELETE CASCADE
);
CREATE INDEX requirement_event_version ON tla_requirement.declarations(event_id,version_id);
CREATE INDEX requirement_registration ON tla_requirement.declarations(registration_id,id DESC) WHERE registration_id IS NOT NULL;
CREATE INDEX requirement_waitlist ON tla_requirement.declarations(waitlist_id,id DESC) WHERE waitlist_id IS NOT NULL;
ALTER TABLE tla_requirement.versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tla_requirement.declarations ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION tla_requirement.current_version(eid uuid) RETURNS tla_requirement.versions
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT v FROM tla_requirement.versions v WHERE event_id=eid ORDER BY revision DESC LIMIT 1
$$;
CREATE FUNCTION tla_requirement.applies(v tla_requirement.versions,cat text,sid uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(v.enabled AND (cat=ANY(v.audience) OR (cat='sponsor' AND sid::text=ANY(v.audience))),false)
$$;
CREATE FUNCTION tla_requirement.public_config(v tla_requirement.versions) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN v.enabled THEN jsonb_build_object('id',v.id,'body',v.body,'audience',v.audience) END
$$;

CREATE FUNCTION tla_requirement.options(eid uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH slots AS (SELECT DISTINCT s.category, s.sponsor_id FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
                 WHERE r.event_id=eid AND s.position<=r.capacity)
 SELECT coalesce(jsonb_agg(jsonb_build_object('key',key,'label',label) ORDER BY rank,ord),'[]')
 FROM (SELECT x.category AS key,CASE x.category WHEN 'tla' THEN 'TLA' WHEN 'public' THEN 'Público'
         ELSE CASE WHEN e.sponsor_mode='multiple' THEN 'Sponsor · Todos os patrocinadores' ELSE 'Sponsor' END END AS label,
         CASE x.category WHEN 'tla' THEN 1 WHEN 'sponsor' THEN 2 ELSE 4 END AS rank,0 AS ord
       FROM (SELECT DISTINCT category FROM slots) x JOIN public.events e ON e.id=eid
       UNION ALL SELECT m.id::text,m.name,3,m.display_order FROM tla_sponsors.members m
       JOIN slots s ON s.category='sponsor' AND s.sponsor_id=m.id WHERE m.event_id=eid AND m.id<>eid) q
$$;
CREATE FUNCTION tla_requirement.valid_scope(eid uuid, audience text[]) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT NOT EXISTS(SELECT FROM unnest(audience) k WHERE NOT EXISTS(
  SELECT FROM jsonb_array_elements(tla_requirement.options(eid)) o WHERE o->>'key'=k))
$$;

CREATE FUNCTION public.tla_requirement_settings(p_event_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v tla_requirement.versions; opts jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 v:=tla_requirement.current_version(p_event_id); opts:=tla_requirement.options(p_event_id);
 RETURN jsonb_build_object('id',v.id,'revision',v.revision,'enabled',coalesce(v.enabled,false),'body',v.body,'audience',v.audience,
 'options',opts,'planned',opts='[]' AND coalesce(v.enabled,false),
 'has_entries',EXISTS(SELECT FROM public.registrations WHERE event_id=p_event_id) OR EXISTS(SELECT FROM public.event_waitlist WHERE event_id=p_event_id));
END $$;

CREATE FUNCTION public.tla_save_requirement(p_event_id uuid,p_previous uuid,p_enabled boolean,p_body text,p_audience text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v tla_requirement.versions; ev public.events; keys text[]; k text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT ev FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF ev.archived_at IS NOT NULL OR ev.status='completed' THEN RAISE EXCEPTION 'Evento encerrado para edição'; END IF;
 v:=tla_requirement.current_version(p_event_id);
 IF v.id IS DISTINCT FROM p_previous THEN RAISE EXCEPTION 'Configuração alterada por outro administrador. Volte a abrir o editor.'; END IF;
 SELECT coalesce(array_agg(DISTINCT value ORDER BY value),'{}') INTO keys FROM unnest(p_audience) value;
 p_body:=coalesce(p_body,'');
 IF p_enabled IS NULL OR length(p_body)>3000 OR p_body ~ '<[[:space:]]*[/!?a-zA-Z]' OR
    (p_enabled AND (p_body !~ '[[:alnum:]]' OR cardinality(keys)=0)) THEN RAISE EXCEPTION 'Indique um texto válido e pelo menos uma categoria.'; END IF;
 FOREACH k IN ARRAY keys LOOP
     IF k IS NULL OR (p_enabled AND k='sponsor' AND ev.sponsor_mode='none') OR
        (k NOT IN ('tla','sponsor','public') AND ('sponsor'=ANY(keys) OR NOT EXISTS(
          SELECT FROM tla_sponsors.members WHERE event_id=ev.id AND id::text=k AND id<>ev.id AND ev.sponsor_mode='multiple'))) THEN
        RAISE EXCEPTION 'Seleção de categorias ou patrocinadores inválida'; END IF;
 END LOOP;
 IF p_enabled THEN
   IF (tla_requirement.options(ev.id)<>'[]' OR (ev.status='open' AND (ev.registration_enabled OR ev.waitlist_enabled)))
     AND NOT tla_requirement.valid_scope(ev.id,keys) THEN RAISE EXCEPTION 'Configure vagas nas categorias selecionadas antes de ativar o requisito.'; END IF;
 END IF;
 IF v.id IS NOT NULL AND (v.enabled,v.body,v.audience) IS NOT DISTINCT FROM (p_enabled,p_body,keys) THEN RETURN public.tla_requirement_settings(ev.id); END IF;
 INSERT INTO tla_requirement.versions(event_id,revision,enabled,body,audience,actor)
 VALUES(ev.id,coalesce(v.revision,0)+1,p_enabled,p_body,keys,auth.uid()) RETURNING * INTO v;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(ev.id,auth.uid(),'participation_requirement_changed','event',ev.id,jsonb_build_object('revision',v.revision,'version',v.id,'enabled',v.enabled));
 RETURN public.tla_requirement_settings(ev.id);
END $$;

CREATE FUNCTION tla_requirement.protect_member() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v tla_requirement.versions;
BEGIN
 IF EXISTS(SELECT FROM public.events WHERE id=OLD.event_id) THEN
  v:=tla_requirement.current_version(OLD.event_id);
  IF v.enabled AND OLD.id::text=ANY(v.audience) THEN
    RAISE EXCEPTION 'Retire o patrocinador das categorias do requisito antes de o remover.';
  END IF;
 END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER tla_requirement_member BEFORE DELETE ON tla_sponsors.members FOR EACH ROW EXECUTE FUNCTION tla_requirement.protect_member();

CREATE FUNCTION tla_requirement.check_opening() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v tla_requirement.versions;
BEGIN
 IF NEW.status='open' AND (NEW.registration_enabled OR NEW.waitlist_enabled) AND
  (OLD.status IS DISTINCT FROM NEW.status OR (NEW.registration_enabled AND NOT OLD.registration_enabled) OR (NEW.waitlist_enabled AND NOT OLD.waitlist_enabled)) THEN
  v:=tla_requirement.current_version(NEW.id);
  IF v.enabled AND NOT tla_requirement.valid_scope(NEW.id,v.audience) THEN RAISE EXCEPTION 'Valide os grupos e as categorias do requisito antes de abrir as entradas.'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tla_requirement_open BEFORE UPDATE OF status,registration_enabled,waitlist_enabled ON public.events
 FOR EACH ROW EXECUTE FUNCTION tla_requirement.check_opening();

CREATE FUNCTION public.tla_create_event_with_requirement(p_event jsonb,p_mode text,p_members jsonb,p_requirement jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 result:=public.tla_create_sponsored_event(p_event->>'p_name',p_event->>'p_slug',(p_event->>'p_event_date')::date,
   p_event->>'p_timezone_name',p_event->>'p_description',p_event->>'p_host_name',p_event->>'p_host_poppo_id',
   p_event->>'p_prize_description',p_event->>'p_sponsors',p_event->>'p_rules',p_event->>'p_whatsapp_url',
   (p_event->>'p_registration_fee_coins')::integer,p_mode,p_members);
 PERFORM public.tla_save_requirement((result->>'event_id')::uuid,NULL,(p_requirement->>'enabled')::boolean,p_requirement->>'body',
   ARRAY(SELECT jsonb_array_elements_text(p_requirement->'audience')));
 RETURN result;
END $$;

CREATE FUNCTION public.tla_submit_requirement(p_request jsonb,p_version uuid,p_confirmed boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE eid uuid:=(p_request->>'p_event_id')::uuid; sid uuid:=(p_request->>'p_sponsor_id')::uuid;
 waiting boolean:=p_request ? 'p_declared_category'; cat text:=coalesce(p_request->>'p_declared_category',p_request->>'p_category');
 rid uuid:=(p_request->>'p_round_id')::uuid; pref uuid:=(p_request->>'p_preferred_round_id')::uuid;
 who text:=p_request->>'p_name'; poppo text:=p_request->>'p_poppo_id'; flagged boolean:=(p_request->>'p_flagged')::boolean;
 rules boolean:=(p_request->>'p_rules_accepted')::boolean; phone text:=p_request->>'p_whatsapp'; consent boolean:=(p_request->>'p_contact_consent')::boolean;
 v tla_requirement.versions;
BEGIN
 PERFORM 1 FROM public.events WHERE id=eid AND status='open' AND archived_at IS NULL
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
END $$;
REVOKE ALL ON FUNCTION public.tla_submit_requirement(jsonb,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_submit_requirement(jsonb,uuid,boolean) TO service_role;


CREATE FUNCTION tla_requirement.on_booking() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v tla_requirement.versions; cat text; reg uuid; waiting uuid; origin text; vid uuid; actor uuid:=auth.uid();
  participant boolean; admin boolean; previous tla_requirement.declarations;
BEGIN
 IF TG_TABLE_NAME='registrations' THEN
   cat:=NEW.category;reg:=NEW.id;
   IF TG_OP='UPDATE' AND (OLD.poppo_id,OLD.category,OLD.sponsor_id) IS NOT DISTINCT FROM (NEW.poppo_id,NEW.category,NEW.sponsor_id) THEN RETURN NEW; END IF;
 ELSE cat:=NEW.declared_category;waiting:=NEW.id;
   IF TG_OP='UPDATE' AND (OLD.poppo_id,OLD.declared_category,OLD.sponsor_id) IS NOT DISTINCT FROM (NEW.poppo_id,NEW.declared_category,NEW.sponsor_id) THEN RETURN NEW; END IF;
 END IF;
 PERFORM 1 FROM public.events WHERE id=NEW.event_id FOR SHARE;
 v:=tla_requirement.current_version(NEW.event_id);
 IF v.id IS NULL AND actor IS NULL THEN RETURN NEW; END IF;
 participant:=v.id::text IS NOT DISTINCT FROM nullif(current_setting('tla.participant_requirement',true),'') AND v.id IS NOT NULL;
 admin:=NOT participant AND actor IS NOT NULL AND public.tla_can_manage_event(NEW.event_id);
 IF tla_requirement.applies(v,cat,NEW.sponsor_id) THEN
   vid:=v.id;
   IF participant THEN origin:='participant';
   ELSIF admin THEN
     -- The promotion trigger copies this existing declaration after the booking is linked.
     IF reg IS NOT NULL AND EXISTS (
       SELECT FROM public.event_waitlist w
       JOIN LATERAL (SELECT d.* FROM tla_requirement.declarations d WHERE d.waitlist_id=w.id ORDER BY d.id DESC LIMIT 1) proof ON true
       WHERE w.id::text=current_setting('tla.promoting_entry',true) AND w.event_id=NEW.event_id
        AND w.poppo_id=NEW.poppo_id AND w.status='waiting' AND proof.source='participant'
        AND proof.category=cat AND proof.sponsor_id IS NOT DISTINCT FROM NEW.sponsor_id AND proof.version_id=v.id
     ) THEN RETURN NEW; END IF;
     IF current_setting('tla.admin_requirement',true) IS DISTINCT FROM v.id::text THEN
       RAISE EXCEPTION 'Confirme a responsabilidade administrativa pelo requisito de destino.' USING ERRCODE='P5502', DETAIL=v.id::text;
     END IF;
     origin:='admin';
   ELSE RAISE EXCEPTION 'REQUIREMENT_CHANGED' USING ERRCODE='P5501', DETAIL=jsonb_build_object('requirement',tla_requirement.public_config(v))::text;
   END IF;
 ELSE origin:=CASE WHEN admin THEN 'admin' ELSE 'exempt' END;
 END IF;
 INSERT INTO tla_requirement.declarations(event_id,registration_id,waitlist_id,version_id,source,category,sponsor_id,actor)
 VALUES(NEW.event_id,reg,waiting,vid,origin,cat,NEW.sponsor_id,CASE WHEN admin THEN actor END);
 RETURN NEW;
END $$;
CREATE TRIGGER tla_record_registration_requirement AFTER INSERT OR UPDATE OF category,sponsor_id,poppo_id ON public.registrations
 FOR EACH ROW EXECUTE FUNCTION tla_requirement.on_booking();
CREATE TRIGGER tla_record_waitlist_requirement AFTER INSERT OR UPDATE OF declared_category,sponsor_id,poppo_id ON public.event_waitlist
 FOR EACH ROW EXECUTE FUNCTION tla_requirement.on_booking();

-- The original declaration follows an actual promotion only when its scope and revision still match.
CREATE FUNCTION tla_requirement.on_promotion() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d tla_requirement.declarations; r public.registrations; v tla_requirement.versions;
BEGIN
 IF NEW.status<>'promoted' OR NEW.promoted_registration_id IS NULL OR OLD.status='promoted' THEN RETURN NEW; END IF;
 SELECT * INTO d FROM tla_requirement.declarations WHERE waitlist_id=NEW.id ORDER BY id DESC LIMIT 1;
 IF d.source IS DISTINCT FROM 'participant' THEN RETURN NEW; END IF;
 SELECT * INTO STRICT r FROM public.registrations WHERE id=NEW.promoted_registration_id AND event_id=NEW.event_id;
 v:=tla_requirement.current_version(NEW.event_id);
 IF r.poppo_id=NEW.poppo_id AND r.category=d.category AND r.sponsor_id IS NOT DISTINCT FROM d.sponsor_id AND v.id=d.version_id THEN
  INSERT INTO tla_requirement.declarations(event_id,registration_id,version_id,source,category,sponsor_id,recorded_at)
  VALUES(NEW.event_id,r.id,d.version_id,'participant',d.category,d.sponsor_id,d.recorded_at);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tla_carry_waitlist_declaration AFTER UPDATE OF promoted_registration_id ON public.event_waitlist
 FOR EACH ROW EXECUTE FUNCTION tla_requirement.on_promotion();

CREATE FUNCTION public.tla_acknowledge_admin_operation(p_action text,p_args jsonb,p_version uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE eid uuid:=(p_args->>'p_event_id')::uuid; rid uuid:=coalesce(p_args->>'p_round_id',p_args->>'p_destination_round_id')::uuid;
 sid uuid:=(p_args->>'p_sponsor_id')::uuid; reg uuid:=(p_args->>'p_registration_id')::uuid; q uuid:=(p_args->>'p_waitlist_id')::uuid;
 cat text:=coalesce(p_args->>'p_category',p_args->>'p_destination_category'); who text:=p_args->>'p_name'; poppo text:=p_args->>'p_poppo_id'; req uuid:=(p_args->>'p_request_id')::uuid;
 reason text:=p_args->>'p_reason'; changing boolean:=(p_args->>'p_change_sponsor')::boolean;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 IF p_action IN ('tla_sponsor_promote_waitlist','tla_v471_admin_promote_waitlist') THEN
   PERFORM set_config('tla.promoting_entry',q::text,true);
 ELSIF p_version IS NULL THEN RAISE EXCEPTION 'Indique a versão do requisito'; END IF;
 PERFORM set_config('tla.admin_requirement',coalesce(p_version::text,''),true);
 CASE p_action
 WHEN 'tla_set_sponsor_config' THEN
  PERFORM public.tla_set_sponsor_config(eid,p_args->>'p_mode',p_args->'p_members',p_args->'p_assignments');
  RETURN 'null'::jsonb;
 WHEN 'tla_admin_add_participant' THEN RETURN to_jsonb(public.tla_admin_add_participant(eid,rid,cat,who,poppo,req));
 WHEN 'tla_sponsor_add_participant' THEN RETURN to_jsonb(public.tla_sponsor_add_participant(eid,rid,cat,who,poppo,req,sid));
 WHEN 'tla_v481_admin_replace_registration' THEN RETURN public.tla_v481_admin_replace_registration(reg,who,poppo,cat);
 WHEN 'tla_sponsor_replace' THEN RETURN public.tla_sponsor_replace(reg,who,poppo,cat,sid);
 WHEN 'tla_v494_admin_transfer_registration' THEN RETURN public.tla_v494_admin_transfer_registration(reg,rid);
 WHEN 'tla_sponsor_transfer' THEN RETURN public.tla_sponsor_transfer(reg,rid,sid,changing,cat);
 WHEN 'tla_v471_admin_promote_waitlist' THEN RETURN public.tla_v471_admin_promote_waitlist(q,rid,cat,reason);
 WHEN 'tla_sponsor_promote_waitlist' THEN RETURN public.tla_sponsor_promote_waitlist(q,rid,cat,reason,sid,changing);
 ELSE RAISE EXCEPTION 'Operação inválida';
 END CASE;
END $$;

CREATE FUNCTION tla_requirement.info(eid uuid,reg uuid,q uuid,cat text,sid uuid,joined timestamptz) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE d tla_requirement.declarations; v tla_requirement.versions; state text;
BEGIN
 IF reg IS NOT NULL THEN SELECT * INTO d FROM tla_requirement.declarations WHERE registration_id=reg ORDER BY id DESC LIMIT 1;
 ELSE SELECT * INTO d FROM tla_requirement.declarations WHERE waitlist_id=q ORDER BY id DESC LIMIT 1; END IF;
 IF d.version_id IS NOT NULL THEN
  SELECT * INTO STRICT v FROM tla_requirement.versions WHERE event_id=eid AND id=d.version_id;
 END IF;
 state:=d.source;
 IF state IS NULL THEN
  IF EXISTS(SELECT FROM tla_requirement.versions ver WHERE event_id=eid AND created_at>=joined AND tla_requirement.applies(ver,cat,sid)) THEN state:='prior';
  ELSE state:='exempt'; END IF;
 END IF;
 RETURN jsonb_build_object('state',state,'revision',v.revision,'version_id',v.id,'at',d.recorded_at,'category',coalesce(d.category,cat),'sponsor_id',d.sponsor_id);
END $$;

CREATE FUNCTION public.tla_requirement_history(p_event_id uuid,p_version uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 RETURN (SELECT jsonb_build_object('revision',revision,'body',body,'audience',audience) FROM tla_requirement.versions WHERE event_id=p_event_id AND id=p_version);
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA tla_requirement FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA tla_requirement FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_requirement_settings(uuid),public.tla_save_requirement(uuid,uuid,boolean,text,text[]),
 public.tla_create_event_with_requirement(jsonb,text,jsonb,jsonb),public.tla_acknowledge_admin_operation(text,jsonb,uuid),public.tla_requirement_history(uuid,uuid)
 FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_requirement_settings(uuid),public.tla_save_requirement(uuid,uuid,boolean,text,text[]),
 public.tla_create_event_with_requirement(jsonb,text,jsonb,jsonb),public.tla_acknowledge_admin_operation(text,jsonb,uuid),public.tla_requirement_history(uuid,uuid)
 TO authenticated;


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
        'participation_requirement',tla_requirement.public_config(tla_requirement.current_version(e.id)),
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
                'requirement',tla_requirement.info(reg.event_id,reg.id,NULL,reg.category,reg.sponsor_id,reg.created_at),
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
   'requirement',tla_requirement.info(w.event_id,NULL,w.id,w.declared_category,w.sponsor_id,w.created_at),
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

CREATE OR REPLACE FUNCTION tla_automation.event_config(p_event uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT jsonb_build_object('participation_requirement',(SELECT jsonb_build_object('enabled',v.enabled,'body',v.body,'audience',v.audience) FROM tla_requirement.versions v WHERE v.event_id=e.id ORDER BY revision DESC LIMIT 1),'sponsor_mode',e.sponsor_mode,'members',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY display_order) FROM tla_sponsors.members WHERE event_id=e.id AND id<>e.id),'[]'),'base',e.name,'description',e.description,'rules',e.rules,'prize',e.prize_description,
 'fee',e.registration_fee_coins,'waiting',e.waitlist_enabled,'banner',e.event_banner_path,'groups',
 coalesce((SELECT jsonb_agg(jsonb_build_object('time',to_char(r.start_time AT TIME ZONE 'America/Sao_Paulo','HH24:MI'),
 'day',(r.start_time AT TIME ZONE 'America/Sao_Paulo')::date-e.event_date,'tla',mix.tla,'sponsor',mix.sponsor,'public',mix.pub,'sponsor_slots',coalesce((SELECT jsonb_agg(x.sid ORDER BY x.position) FROM (SELECT s.position,coalesce(s.sponsor_id,(SELECT (h.details->>'sponsor_id')::uuid FROM public.audit_logs h WHERE h.event_id=e.id AND h.entity_id=s.id AND h.action='sponsor_slot_released' ORDER BY h.created_at LIMIT 1)) sid FROM public.event_slots s WHERE s.round_id=r.id AND s.position<=r.capacity)x WHERE x.sid IS NOT NULL),'[]')) ORDER BY r.round_number)
 FROM public.event_rounds r CROSS JOIN LATERAL (
 SELECT count(*) FILTER(WHERE typ='tla') AS tla,count(*) FILTER(WHERE typ='sponsor') AS sponsor,count(*) FILTER(WHERE typ='public') AS pub
 FROM (SELECT coalesce((SELECT a.details->>'previous_category' FROM public.audit_logs a WHERE a.entity_id=s.id AND a.event_id=e.id
 AND a.action='slot_released_to_public' AND a.details->>'previous_category' IN ('tla','sponsor') ORDER BY a.created_at,a.id LIMIT 1),s.category) AS typ
 FROM public.event_slots s WHERE s.round_id=r.id AND s.position<=r.capacity) source) mix WHERE r.event_id=e.id),'[]'),
 'automations',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',o.kind,'category',o.category,'sponsor_id',o.sponsor_id,'mode','day',
 'offset',(o.due_at AT TIME ZONE 'America/Sao_Paulo')::date-e.event_date,'time',to_char(o.due_at AT TIME ZONE 'America/Sao_Paulo','HH24:MI')) ORDER BY o.due_at)
 FROM tla_automation.operations o WHERE o.event_id=e.id AND o.state IN ('draft','scheduled')),'[]')) FROM public.events e WHERE id=p_event
$function$
;

CREATE OR REPLACE FUNCTION public.tla_v5_copy(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid(); role_name text:=tla_automation.role_for(actor); req uuid:=(p_data->>'request')::uuid;
 c tla_automation.copies; src uuid:=(p_data->>'event')::uuid; tmpl uuid:=(p_data->>'template')::uuid;
 requirement jsonb; member_map jsonb; new_members jsonb;
 cfg jsonb; preview jsonb; fields jsonb:=p_data->'fields'; title text:=btrim(p_data->>'title');
 d date:=(p_data->>'day')::date; mode text:=p_data->>'mode'; asset text; upload_ext text; editing_id uuid:=(p_data->>'editing')::uuid; target uuid:=gen_random_uuid(); a jsonb; version uuid;
BEGIN
 IF role_name IS NULL OR req IS NULL THEN RAISE EXCEPTION 'Acesso indisponível' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(req::text,2));
 SELECT * INTO c FROM tla_automation.copies WHERE id=req;
 IF FOUND AND c.actor<>actor THEN RAISE EXCEPTION 'Pedido indisponível' USING ERRCODE='42501'; END IF;
 IF c.completed THEN RETURN jsonb_build_object('complete',true,'id',coalesce(c.editing,c.target),'mode',c.mode); END IF;
 IF p_action='prepare' AND c.id IS NULL THEN
  IF coalesce(mode,'') NOT IN ('template','event') OR (mode='template' AND role_name<>'super_admin')
  OR d IS NULL OR title IS NULL OR length(title) NOT BETWEEN 3 AND (CASE WHEN mode='template' THEN 100 ELSE 150 END)
  OR jsonb_typeof(fields) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Nome, data ou seleção inválidos'; END IF;
  IF src IS NULL AND tmpl IS NULL THEN
   IF mode<>'template' THEN RAISE EXCEPTION 'Escolha a origem'; END IF;
   cfg:='{}';
  ELSE cfg:=public.tla_v5_library('source',jsonb_build_object('event',src,'template',tmpl)); END IF;
  version:=(cfg->>'version')::uuid;
  IF editing_id IS NOT NULL AND (mode<>'template' OR editing_id IS DISTINCT FROM tmpl OR version IS DISTINCT FROM (p_data->>'version')::uuid) THEN RAISE EXCEPTION 'A versão do template mudou'; END IF;
  upload_ext:=nullif(p_data->>'upload','');
  IF upload_ext IS NOT NULL AND (mode<>'template' OR upload_ext NOT IN ('png','jpg','webp') OR NOT (fields ? 'banner')) THEN RAISE EXCEPTION 'Tipo de banner inválido'; END IF;
  -- Assets can originate only from the authorized source. Editable fields are allowlisted.
  asset:=CASE WHEN fields ? 'banner' AND editing_id IS NULL AND upload_ext IS NULL THEN cfg->>'banner' END;
  requirement:=cfg->'participation_requirement';
  cfg:=cfg||coalesce(p_data->'settings','{}');
  cfg:=jsonb_build_object('participation_requirement',requirement,'sponsor_mode',coalesce(cfg->>'sponsor_mode','single'),'members',coalesce(cfg->'members','[]'),'keep_banner',editing_id IS NOT NULL AND (fields ? 'banner') AND upload_ext IS NULL,'base',left(coalesce(cfg->>'base',title),150),'description',CASE WHEN fields ? 'description' THEN left(cfg->>'description',16000) END,
  'rules',CASE WHEN fields ? 'rules' THEN left(cfg->>'rules',32000) END,'prize',CASE WHEN fields ? 'prize' THEN left(cfg->>'prize',8000) END,
  'fee',CASE WHEN fields ? 'fee' THEN (cfg->>'fee')::int END,'waiting',fields ? 'waiting' AND coalesce((cfg->>'waiting')::boolean,false),
  'groups',CASE WHEN fields ? 'groups' THEN coalesce(cfg->'groups','[]') ELSE '[]' END,'automations',CASE WHEN fields ? 'automations' THEN coalesce(cfg->'automations','[]') ELSE '[]' END);
  preview:=tla_automation.build_preview(cfg,d,(p_data->>'first_time')::time);
  INSERT INTO tla_automation.copies(id,actor,target,mode,source_event,source_template,source_version,editing,config,title,event_day,asset_from,asset_to)
  VALUES(req,actor,target,mode,src,tmpl,version,editing_id,cfg||jsonb_build_object('preview',preview),title,d,asset,
  CASE WHEN asset IS NOT NULL OR upload_ext IS NOT NULL THEN target::text||'/'||gen_random_uuid()::text||'.'||coalesce(upload_ext,substring(asset from '\.([[:alnum:]]+)$')) END) RETURNING * INTO c;
 END IF;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Pré-visualização indisponível'; END IF;
 IF c.source_event IS NOT NULL THEN PERFORM public.tla_v5_library('source',jsonb_build_object('event',c.source_event)); END IF;
 IF c.mode='template' AND role_name<>'super_admin' THEN RAISE EXCEPTION 'Apenas Super Admin'; END IF;
 IF c.source_template IS NOT NULL AND NOT EXISTS(SELECT FROM tla_automation.templates t WHERE t.id=c.source_template AND t.version=c.source_version)
 THEN RAISE EXCEPTION 'O template mudou. Abra uma nova pré-visualização.'; END IF;
 IF c.created_at<now()-interval '1 hour' THEN RAISE EXCEPTION 'Pré-visualização expirada'; END IF;
 IF p_action='prepare' THEN RETURN jsonb_build_object('preview',c.config->'preview','config',c.config-'preview','from',c.asset_from,'to',c.asset_to,'id',c.target); END IF;
 IF p_action<>'commit' OR (p_data->>'confirmed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Reveja e confirme a cópia'; END IF;
 IF c.asset_to IS NOT NULL AND NOT EXISTS(SELECT FROM storage.objects WHERE bucket_id='tla-event-banners' AND name=c.asset_to
 AND metadata->>'mimetype' IN ('image/png','image/jpeg','image/webp') AND (metadata->>'size')::bigint BETWEEN 1 AND 15728640) THEN RAISE EXCEPTION 'A cópia do banner ainda não foi confirmada'; END IF;
 cfg:=c.config; target:=c.target;
 IF c.mode='template' THEN
  cfg:=jsonb_set(cfg,'{groups}',(SELECT coalesce(jsonb_agg(jsonb_build_object('time',to_char((g->>'local_start')::timestamp,'HH24:MI'),
  'day',(g->>'local_start')::timestamp::date-c.event_day,'tla',g->'tla','sponsor',g->'sponsor','public',g->'public','sponsor_slots',g->'sponsor_slots') ORDER BY ord),'[]') FROM jsonb_array_elements(cfg#>'{preview,groups}') WITH ORDINALITY AS x(g,ord)));
  IF c.editing IS NULL THEN
   INSERT INTO tla_automation.templates(id,title,config) VALUES(target,c.title,(cfg-ARRAY['preview','keep_banner'])||jsonb_build_object('banner',c.asset_to));
  ELSE
   UPDATE tla_automation.templates t SET title=c.title,config=(cfg-ARRAY['preview','keep_banner'])||jsonb_build_object('banner',
    CASE WHEN (cfg->>'keep_banner')::boolean THEN t.config->>'banner' ELSE c.asset_to END),version=gen_random_uuid(),updated_at=now()
   WHERE t.id=c.editing AND t.version=c.source_version;
   IF NOT FOUND THEN RAISE EXCEPTION 'O template foi alterado'; END IF;
  END IF;
 ELSE
  INSERT INTO public.events(id,name,slug,event_date,timezone_name,status,registration_enabled,created_by,description,rules,prize_description,registration_fee_coins,waitlist_enabled,event_banner_path)
  VALUES(target,c.title,'evento-'||target,c.event_day,'America/Sao_Paulo','draft',false,actor,cfg->>'description',cfg->>'rules',cfg->>'prize',(cfg->>'fee')::int,(cfg->>'waiting')::boolean,c.asset_to);
  IF role_name='organizer' THEN INSERT INTO public.event_permissions(event_id,user_id,can_manage) VALUES(target,actor,true); END IF;
  IF coalesce(cfg->>'sponsor_mode','single')<>'single' THEN
    SELECT coalesce(jsonb_object_agg(old_id,new_id),'{}'),coalesce(jsonb_agg(jsonb_build_object('id',new_id,'name',name) ORDER BY ord),'[]')
    INTO member_map,new_members FROM (SELECT m->>'id' old_id,gen_random_uuid() new_id,m->>'name' AS name,ord FROM jsonb_array_elements(cfg->'members') WITH ORDINALITY AS rows(m,ord)) assigned;
    PERFORM public.tla_set_sponsor_config(target,cfg->>'sponsor_mode',new_members,'{}');
    cfg:=jsonb_set(cfg,'{preview,groups}',(SELECT coalesce(jsonb_agg(g||jsonb_build_object('sponsor_slots',(
       SELECT coalesce(jsonb_agg(member_map->old_id ORDER BY slot_order),'[]') FROM jsonb_array_elements_text(g->'sponsor_slots') WITH ORDINALITY s(old_id,slot_order))) ORDER BY ord),'[]')
       FROM jsonb_array_elements(cfg#>'{preview,groups}') WITH ORDINALITY groups(g,ord)));
  END IF;
  IF jsonb_array_length(cfg#>'{preview,groups}')>0 THEN PERFORM public.tla_configure_rounds(target,cfg#>'{preview,groups}'); END IF;
  requirement:=cfg->'participation_requirement';
  IF jsonb_typeof(requirement)='object' THEN
   PERFORM public.tla_save_requirement(target,NULL,(requirement->>'enabled')::boolean,requirement->>'body',
    ARRAY(SELECT coalesce(member_map->>value,value) FROM jsonb_array_elements_text(requirement->'audience') value));
  END IF;
  FOR a IN SELECT value FROM jsonb_array_elements(cfg#>'{preview,operations}') LOOP
   INSERT INTO tla_automation.operations(id,event_id,kind,category,sponsor_id,due_at,approved_by,state,rule)
   VALUES(gen_random_uuid(),target,a->>'kind',a->>'category',(member_map->>(a->>'sponsor_id'))::uuid,(a->>'due_at')::timestamptz,actor,'draft',(a->'rule')||jsonb_build_object('sponsor_id',member_map->(a->>'sponsor_id')));
  END LOOP;
 END IF;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(CASE WHEN c.mode='event' THEN target END,actor,CASE WHEN c.editing IS NULL THEN 'automation_copy_created' ELSE 'template_edit' END,c.mode,coalesce(c.editing,target),jsonb_build_object('source_event',c.source_event,'source_template',c.source_template));
 UPDATE tla_automation.copies SET completed=true,config='{}' WHERE id=req;
 RETURN jsonb_build_object('complete',true,'id',coalesce(c.editing,target),'mode',c.mode);
END $function$
;

COMMIT;
