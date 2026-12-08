BEGIN;
-- Separate scheduled operations for named sponsors while keeping collective targets unique.
DROP INDEX tla_automation.tla_schedule_unique;
CREATE UNIQUE INDEX tla_schedule_unique ON tla_automation.operations(event_id,kind,category,sponsor_id)
 NULLS NOT DISTINCT WHERE state='scheduled';
CREATE OR REPLACE FUNCTION tla_automation.guard_sponsor_schedule(p_event uuid, p_id uuid, p_kind text, p_cat text, p_due timestamp with time zone,p_sponsor_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE e public.events; end_day date;
BEGIN
 SELECT * INTO STRICT e FROM public.events WHERE id=p_event;
 IF e.archived_at IS NOT NULL OR e.status IN ('closed','completed') THEN RAISE EXCEPTION 'Evento encerrado ou arquivado'; END IF;
 IF p_due IS NULL OR NOT isfinite(p_due) OR p_due<=clock_timestamp() THEN RAISE EXCEPTION 'Escolha um horário futuro em BRT'; END IF;
 SELECT greatest(e.event_date,max((start_time AT TIME ZONE 'America/Sao_Paulo')::date)) INTO end_day
 FROM public.event_rounds WHERE event_id=p_event;
 IF (p_due AT TIME ZONE 'America/Sao_Paulo')::date>end_day THEN RAISE EXCEPTION 'Horário posterior ao evento'; END IF;
 IF p_kind='publish' AND (e.status<>'draft' OR NOT EXISTS(SELECT FROM public.event_rounds WHERE event_id=e.id))
 THEN RAISE EXCEPTION 'A publicação exige um rascunho com grupos configurados'; END IF;
 IF p_kind<>'publish' AND e.status='draft' AND NOT EXISTS(SELECT FROM tla_automation.operations
 WHERE event_id=p_event AND kind='publish' AND state='scheduled' AND due_at<=p_due AND id<>p_id)
 THEN RAISE EXCEPTION 'Agende primeiro a publicação do evento'; END IF;
 IF p_kind='open' AND p_cat<>'all' AND (e.status='draft' OR NOT e.registration_enabled)
 AND NOT EXISTS(SELECT FROM tla_automation.operations WHERE event_id=p_event AND state='scheduled' AND kind='open' AND category='all' AND due_at<=p_due AND id<>p_id)
 THEN RAISE EXCEPTION 'Agende ou ative primeiro as inscrições gerais'; END IF;
 IF p_cat<>'all' AND NOT EXISTS(SELECT FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
 WHERE r.event_id=p_event AND s.category=p_cat AND (p_sponsor_id IS NULL OR s.sponsor_id=p_sponsor_id) AND s.position<=r.capacity)
 THEN RAISE EXCEPTION 'Categoria sem vagas configuradas'; END IF;
 IF EXISTS(SELECT FROM tla_automation.operations x WHERE x.event_id=p_event AND x.state='scheduled' AND x.id<>p_id AND (p_sponsor_id IS NULL OR x.sponsor_id IS NULL OR p_sponsor_id=x.sponsor_id) AND (
 (x.kind=p_kind AND x.category=p_cat) OR (p_kind='publish' AND x.due_at<p_due) OR
 (p_kind='open' AND x.kind='close' AND x.category IN (p_cat,'all') AND x.due_at<=p_due) OR
 (p_kind='close' AND x.kind='open' AND p_cat IN (x.category,'all') AND x.due_at>=p_due)))
 THEN RAISE EXCEPTION 'Horário incompatível com o cronograma. Reveja as operações existentes.'; END IF;
END $function$
;
CREATE OR REPLACE FUNCTION public.tla_v5_automation_command(p_event uuid, p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid(); o tla_automation.operations; k text:=p_data->>'kind'; cat text:=p_data->>'category';
 sid uuid:=(p_data->>'sponsor_id')::uuid;
 op uuid:=(p_data->>'id')::uuid; t timestamptz; is_paused boolean; item record;
BEGIN
 PERFORM 1 FROM public.events WHERE id=p_event FOR UPDATE;
 IF NOT FOUND OR NOT tla_automation.can_manage(p_event,actor) THEN RAISE EXCEPTION 'Sem acesso ao evento' USING ERRCODE='42501'; END IF;
 IF (p_data->>'confirmed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Confirmação obrigatória'; END IF;
 IF p_action IN ('pause','resume') THEN
  is_paused:=p_action='pause';
  IF NOT is_paused AND EXISTS(SELECT FROM tla_automation.event_control WHERE event_id=p_event AND paused) THEN
   FOR item IN SELECT id FROM tla_automation.operations WHERE event_id=p_event AND state='scheduled' AND due_at<=clock_timestamp()
   LOOP PERFORM tla_automation.flag(item.id,'Vencida durante a pausa'); END LOOP;
  END IF;
  INSERT INTO tla_automation.event_control VALUES(p_event,is_paused) ON CONFLICT(event_id) DO UPDATE SET paused=excluded.paused;
  FOR item IN SELECT id FROM tla_automation.operations WHERE event_id=p_event AND state IN ('scheduled','review') LOOP
   PERFORM tla_automation.log_operation(item.id,actor,p_action); END LOOP;
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(p_event,actor,'automation_'||p_action,'event',p_event,'{}');
  RETURN jsonb_build_object('paused',is_paused);
 END IF;
 IF op IS NULL THEN RAISE EXCEPTION 'Identificador obrigatório'; END IF;
 SELECT * INTO o FROM tla_automation.operations WHERE id=op FOR UPDATE;
 IF FOUND THEN
  IF o.event_id<>p_event THEN RAISE EXCEPTION 'Programação indisponível'; END IF;
  IF p_action='create' AND o.approved_by=actor AND o.kind=k AND o.category=cat AND o.sponsor_id IS NOT DISTINCT FROM sid AND o.due_at=coalesce((p_data->>'local_at')::timestamp AT TIME ZONE 'America/Sao_Paulo',(p_data->>'at')::timestamptz) THEN RETURN to_jsonb(o); END IF;
  IF o.revision IS DISTINCT FROM (p_data->>'revision')::uuid THEN RAISE EXCEPTION 'Programação alterada. Atualize antes de confirmar.'; END IF;
 ELSIF p_action<>'create' THEN RAISE EXCEPTION 'Programação indisponível'; END IF;
 IF p_action IN ('create','edit') THEN
  IF o.state IN ('done','cancelled') THEN RAISE EXCEPTION 'Operação terminada'; END IF;
  IF coalesce(k,'') NOT IN ('publish','open','close','release') OR coalesce(cat,'') NOT IN ('all','tla','sponsor','public')
  OR (k='release' AND cat NOT IN ('tla','sponsor')) OR (k='publish' AND cat<>'all') THEN RAISE EXCEPTION 'Operação inválida'; END IF;
  t:=coalesce((p_data->>'local_at')::timestamp AT TIME ZONE 'America/Sao_Paulo',(p_data->>'at')::timestamptz);
  IF sid IS NOT NULL THEN PERFORM tla_sponsors.check_choice(p_event,cat,sid,false); END IF;
  PERFORM tla_automation.guard_sponsor_schedule(p_event,op,k,cat,t,sid);
  IF p_action='create' THEN
   INSERT INTO tla_automation.operations(id,event_id,kind,category,sponsor_id,due_at,approved_by) VALUES(op,p_event,k,cat,sid,t,actor);
  ELSE UPDATE tla_automation.operations SET kind=k,category=cat,sponsor_id=sid,due_at=t,approved_by=actor,revision=gen_random_uuid(),
   state='scheduled',reason=NULL,retry_at=NULL,attempts=0,rule=CASE WHEN (p_data->>'preserve_rule')::boolean AND o.kind=k AND o.category=cat AND o.sponsor_id IS NOT DISTINCT FROM sid THEN o.rule END,updated_at=clock_timestamp() WHERE id=op;
  END IF;
 ELSIF p_action='cancel' AND o.state IN ('draft','scheduled','review','failed') THEN
  UPDATE tla_automation.operations SET state='cancelled',revision=gen_random_uuid(),updated_at=clock_timestamp() WHERE id=op;
 ELSIF p_action IN ('now','retry') THEN
  IF EXISTS(SELECT FROM tla_automation.event_control WHERE event_id=p_event AND paused) THEN RAISE EXCEPTION 'As automatizações estão pausadas'; END IF;
  IF p_action='retry' AND o.state IN ('failed','review') THEN
   IF o.kind='release' AND tla_automation.release_window(o.due_at,clock_timestamp())='review_required' THEN RAISE EXCEPTION 'Prazo de 15 minutos terminado. Reveja e reagende a libertação.'; END IF;
   UPDATE tla_automation.operations SET state='scheduled',revision=gen_random_uuid(),approved_by=actor,reason=NULL,retry_at=NULL WHERE id=op;
  ELSIF p_action<>'now' OR o.state<>'scheduled' THEN RAISE EXCEPTION 'Estado incompatível'; END IF;
  PERFORM tla_automation.execute_op(op,actor);
 ELSE RAISE EXCEPTION 'Ação incompatível com o estado atual'; END IF;
 PERFORM tla_automation.log_operation(op,actor,p_action);
 RETURN (SELECT to_jsonb(x) FROM tla_automation.operations x WHERE x.id=op);
END $function$
;
CREATE OR REPLACE FUNCTION tla_automation.run_reserved_release(p_operation_id uuid, p_event_id uuid, p_actor uuid, p_category text, p_scheduled_at timestamp with time zone)
 RETURNS TABLE(outcome text, reason text, changed integer)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
    v_prior tla_automation.execution_results%ROWTYPE;
    v_event public.events%ROWTYPE;
    v_role text;
    v_kind text := 'release_' || p_category;
    v_sponsor uuid;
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

    SELECT sponsor_id INTO v_sponsor FROM tla_automation.operations
      WHERE revision=p_operation_id AND event_id=p_event_id AND kind='release' AND category=p_category;
    IF v_review IS NULL AND tla_automation.release_window(p_scheduled_at,clock_timestamp()) = 'due' THEN
        -- Same event -> round -> slot ordering as concurrent registrations.
        PERFORM 1 FROM public.event_rounds r WHERE r.event_id = p_event_id ORDER BY r.id FOR UPDATE;
        SELECT array_agg(eligible.id) INTO v_slots FROM (
            SELECT s.id FROM public.event_rounds r JOIN public.event_slots s ON s.round_id = r.id
            WHERE r.event_id = p_event_id AND s.position <= r.capacity
              AND s.category = p_category AND (v_sponsor IS NULL OR s.sponsor_id=v_sponsor) AND s.status = 'available'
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
$function$
;
CREATE OR REPLACE FUNCTION tla_automation.execute_op(p_id uuid, p_manual uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE o tla_automation.operations; e public.events; result record; n int:=0; allowed boolean;
 why text; prior_flag text:=current_setting('tla.automation_update',true); run_at timestamptz; 
BEGIN
 SELECT * INTO STRICT o FROM tla_automation.operations WHERE id=p_id;
 SELECT * INTO STRICT e FROM public.events WHERE id=o.event_id FOR UPDATE;
 SELECT * INTO STRICT o FROM tla_automation.operations WHERE id=p_id FOR UPDATE;
 IF o.state<>'scheduled' OR (p_manual IS NULL AND o.due_at>clock_timestamp()) THEN RETURN; END IF;
 IF EXISTS(SELECT FROM tla_automation.event_control WHERE event_id=e.id AND paused) THEN RETURN; END IF;
 -- Serialize revocation with execution for both global and event-scoped actions.
 PERFORM 1 FROM public.admin_users WHERE user_id=o.approved_by FOR SHARE;
 PERFORM 1 FROM public.event_permissions WHERE event_id=e.id AND user_id=o.approved_by FOR SHARE;
 IF NOT tla_automation.can_manage(e.id,o.approved_by) OR (p_manual IS NOT NULL AND NOT tla_automation.can_manage(e.id,p_manual)) THEN why:='Permissão revogada';
 ELSIF e.archived_at IS NOT NULL OR e.status IN ('closed','completed') THEN why:='Evento encerrado ou arquivado';
 ELSIF o.kind<>'close' AND (clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date >
 greatest(e.event_date,(SELECT max((start_time AT TIME ZONE 'America/Sao_Paulo')::date) FROM public.event_rounds WHERE event_id=e.id)) THEN why:='Prazo do evento terminado';
 ELSIF o.kind IN ('open','release') AND e.status<>'open' THEN why:='Evento indisponível para abertura';
 ELSIF o.kind='publish' AND (e.status<>'draft' OR NOT EXISTS(SELECT FROM public.event_rounds WHERE event_id=e.id)) THEN why:='Publicação inválida';
 ELSIF o.kind='open' AND o.category<>'all' AND NOT e.registration_enabled THEN why:='Inscrições gerais fechadas';
 ELSIF o.kind='open' AND EXISTS(SELECT FROM tla_automation.operations x WHERE x.event_id=e.id AND x.kind='close'
 AND (o.sponsor_id IS NULL OR x.sponsor_id IS NULL OR x.sponsor_id=o.sponsor_id) AND x.category IN (o.category,'all') AND x.state IN ('scheduled','done') AND x.due_at>=o.due_at AND x.due_at<=clock_timestamp()) THEN why:='Janela de inscrição terminada';
 END IF;
 IF why IS NOT NULL THEN PERFORM tla_automation.flag(o.id,why); RETURN; END IF;
 PERFORM set_config('tla.automation_update','on',true);
 CASE
 WHEN o.kind='publish' THEN
  UPDATE public.events SET status='open',registration_enabled=false,updated_at=now() WHERE id=e.id;
  n:=1;
 WHEN o.kind='release' THEN
  run_at:=CASE WHEN p_manual IS NOT NULL AND clock_timestamp()<o.due_at THEN clock_timestamp() ELSE o.due_at END;
  SELECT * INTO result FROM tla_automation.run_reserved_release(o.revision,e.id,o.approved_by,o.category,run_at);
  IF result.outcome<>'completed' THEN why:=result.reason; END IF;
  n:=result.changed;
 WHEN o.sponsor_id IS NOT NULL AND o.kind IN ('open','close') THEN
  UPDATE tla_sponsors.members SET is_open=(o.kind='open'),updated_at=now() WHERE id=o.sponsor_id AND event_id=e.id;
  GET DIAGNOSTICS n=ROW_COUNT;
 WHEN o.category='all' THEN
  UPDATE public.events SET registration_enabled=(o.kind='open'),updated_at=now()
  WHERE id=e.id AND registration_enabled IS DISTINCT FROM (o.kind='open');
  GET DIAGNOSTICS n=ROW_COUNT;
 ELSE
  IF o.category='sponsor' THEN UPDATE tla_sponsors.members SET is_open=(o.kind='open'),updated_at=now() WHERE event_id=e.id AND id<>e.id; END IF;
  IF o.kind='open' THEN
   UPDATE public.event_rounds r SET status='open' WHERE r.event_id=e.id AND r.status='closed'
   AND EXISTS(SELECT FROM tla_automation.new_closed_groups g WHERE g.round_id=r.id)
   AND EXISTS(SELECT FROM public.event_slots s WHERE s.round_id=r.id AND s.category=o.category AND s.position<=r.capacity)
   AND NOT EXISTS(SELECT FROM public.round_category_access a WHERE a.round_id=r.id AND a.category<>o.category AND a.is_open);
  END IF;
  INSERT INTO public.round_category_access(round_id,category,is_open,updated_at)
  SELECT r.id,o.category,o.kind='open',now() FROM public.event_rounds r WHERE r.event_id=e.id
    AND (o.kind='close' OR r.status='open')
    AND EXISTS(SELECT FROM public.event_slots s WHERE s.round_id=r.id AND s.category=o.category AND s.position<=r.capacity)
  ON CONFLICT(round_id,category) DO UPDATE SET is_open=excluded.is_open,updated_at=excluded.updated_at
  WHERE public.round_category_access.is_open IS DISTINCT FROM excluded.is_open;
  GET DIAGNOSTICS n=ROW_COUNT;
 END CASE;
 PERFORM set_config('tla.automation_update',coalesce(prior_flag,''),true);
 IF why IS NOT NULL THEN PERFORM tla_automation.flag(o.id,why); RETURN; END IF;
 UPDATE tla_automation.operations SET state='done',affected=n,reason=NULL,retry_at=NULL,updated_at=clock_timestamp() WHERE id=o.id;
 PERFORM tla_automation.log_operation(o.id,coalesce(p_manual,o.approved_by),CASE WHEN p_manual IS NULL THEN 'scheduled_execution' ELSE 'manual_execution' END,n::text);
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(e.id,coalesce(p_manual,o.approved_by),'automation_executed','automation',o.id,
 jsonb_build_object('kind',o.kind,'category',o.category,'sponsor_id',o.sponsor_id,'affected',n,'scheduled_at',o.due_at));
END $function$
;
CREATE OR REPLACE FUNCTION public.tla_v5_automation_view(p_event uuid DEFAULT NULL::uuid, p_filters jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid(); role_name text:=tla_automation.role_for(actor); result jsonb; page_no int:=greatest(0,coalesce((p_filters->>'page')::int,0));
BEGIN
 IF role_name IS NULL OR (p_event IS NOT NULL AND NOT tla_automation.can_manage(p_event,actor)) THEN RAISE EXCEPTION 'Sem acesso' USING ERRCODE='42501'; END IF;
 WITH scoped AS MATERIALIZED(SELECT o.*,(SELECT m.name FROM tla_sponsors.members m WHERE m.id=o.sponsor_id) AS sponsor_name,e.name AS event_name,coalesce(c.paused,false) AS paused,CASE WHEN o.rule->>'mode'='day' THEN ((e.event_date+(o.rule->>'offset')::int)+(o.rule->>'time')::time) AT TIME ZONE 'America/Sao_Paulo' WHEN o.rule->>'mode'='minutes' THEN (SELECT min(r.start_time) FROM public.event_rounds r WHERE r.event_id=e.id)+(o.rule->>'offset')::int*interval '1 minute' END AS suggested_at
 FROM tla_automation.operations o JOIN public.events e ON e.id=o.event_id LEFT JOIN tla_automation.event_control c ON c.event_id=e.id
 WHERE (p_event IS NULL OR e.id=p_event) AND tla_automation.can_manage(e.id,actor)),
 filtered AS (SELECT * FROM scoped WHERE (nullif(p_filters->>'kind','') IS NULL OR kind=p_filters->>'kind')
 AND (nullif(p_filters->>'state','') IS NULL OR state=p_filters->>'state')
 AND (nullif(p_filters->>'from','') IS NULL OR (due_at AT TIME ZONE 'America/Sao_Paulo')::date >= (p_filters->>'from')::date)
 AND (nullif(p_filters->>'to','') IS NULL OR (due_at AT TIME ZONE 'America/Sao_Paulo')::date <= (p_filters->>'to')::date)),
 page AS (SELECT * FROM filtered ORDER BY
 CASE WHEN p_filters->>'sort'='fail' AND state IN ('review','failed') THEN 0 ELSE 1 END,
 CASE WHEN p_filters->>'sort'='recent' THEN updated_at END DESC,due_at,id LIMIT 40 OFFSET (page_no::bigint*40)),
 top_ops AS (SELECT * FROM scoped WHERE state IN ('review','failed','scheduled','done')
 ORDER BY CASE WHEN state IN ('review','failed') THEN 1 WHEN state='scheduled' THEN 2 ELSE 3 END,
 CASE WHEN state='done' THEN updated_at END DESC,due_at,id LIMIT 5)
 SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM page p),'[]'),
 'event_counts',coalesce((SELECT jsonb_object_agg(i.event_id,jsonb_build_object('scheduled',i.n,'failed',i.f,'paused',i.paused)) FROM (SELECT event_id,count(*) FILTER(WHERE state='scheduled') n,count(*) FILTER(WHERE state IN ('review','failed')) f,bool_or(paused) paused FROM scoped GROUP BY event_id) i),'{}'),'events',CASE WHEN p_event IS NULL THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('event_id',e.id,'event_name',e.name) ORDER BY e.event_date DESC),'[]') FROM public.events e WHERE e.archived_at IS NULL AND tla_automation.can_manage(e.id,actor)) END,'total',(SELECT count(*) FROM filtered),'top',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM top_ops p),'[]'),
 'scheduled',count(*) FILTER(WHERE state='scheduled' AND NOT paused),'failed',count(*) FILTER(WHERE state IN ('review','failed')),
 'done7',count(*) FILTER(WHERE state='done' AND updated_at>=now()-interval '7 days'),
 'paused',coalesce((SELECT paused FROM tla_automation.event_control WHERE event_id=p_event),false),
 'engine',CASE WHEN role_name='super_admin' THEN (SELECT jsonb_build_object('enabled',enabled,'last',last_tick,
 'overdue',(SELECT count(*) FROM scoped WHERE state='scheduled' AND NOT paused AND due_at<now()-interval '1 minute')) FROM tla_automation.engine) END,
 'history',coalesce((SELECT jsonb_agg(to_jsonb(h)) FROM (SELECT h.action,h.reason,h.at,h.operation_id,h.details,CASE WHEN h.actor IS NOT NULL THEN coalesce(to_jsonb(a)->>'display_name','Administrador') END AS actor_name FROM tla_automation.history h LEFT JOIN public.admin_users a ON a.user_id=h.actor
 JOIN scoped sc ON sc.id=h.operation_id WHERE h.operation_id=(p_filters->>'history')::uuid ORDER BY h.id DESC LIMIT 100) h),'[]'),
 'sponsors',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'free',(SELECT count(*) FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id WHERE s.sponsor_id=m.id AND s.status='available' AND s.position<=r.capacity AND NOT EXISTS(SELECT FROM public.registrations reg WHERE reg.slot_id=s.id AND reg.status IN ('confirmed','pending')))) ORDER BY m.display_order) FROM tla_sponsors.members m WHERE m.event_id=p_event AND m.id<>p_event),'[]'),
 'first_start',(SELECT min(start_time) FROM public.event_rounds WHERE event_id=p_event),'release_counts',CASE WHEN p_event IS NOT NULL THEN (SELECT jsonb_build_object('tla',count(*) FILTER(WHERE s.category='tla'),'sponsor',count(*) FILTER(WHERE s.category='sponsor'),'public',count(*) FILTER(WHERE s.category='public'))
 FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id WHERE r.event_id=p_event AND s.position<=r.capacity AND s.status='available'
 AND NOT EXISTS(SELECT FROM public.registrations reg WHERE reg.slot_id=s.id AND reg.status IN ('confirmed','pending'))) END)
 INTO result FROM scoped;
 RETURN result;
END $function$
;
COMMIT;

