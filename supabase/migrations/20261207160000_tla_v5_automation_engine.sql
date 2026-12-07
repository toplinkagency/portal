BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE tla_automation.operations (
 id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES public.events ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('publish','open','close','release')),
 category text NOT NULL CHECK(category IN ('all','tla','sponsor','public')),
 due_at timestamptz NOT NULL CHECK(isfinite(due_at)), approved_by uuid NOT NULL,
 revision uuid NOT NULL DEFAULT gen_random_uuid(), state text NOT NULL DEFAULT 'scheduled'
 CHECK(state IN ('draft','scheduled','done','review','failed','cancelled')),
 reason text, affected integer, attempts integer NOT NULL DEFAULT 0, retry_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), rule jsonb,
 CHECK((kind <> 'release' OR category IN ('tla','sponsor')) AND (kind <> 'publish' OR category='all'))
);
CREATE UNIQUE INDEX tla_schedule_unique ON tla_automation.operations(event_id,kind,category)
 WHERE state='scheduled';
CREATE INDEX tla_schedule_due ON tla_automation.operations(due_at,retry_at) WHERE state='scheduled';
CREATE INDEX tla_schedule_event ON tla_automation.operations(event_id,due_at);
-- Historical closed groups retain the conservative interpretation of an explicit closure.
CREATE TABLE tla_automation.new_closed_groups(round_id uuid PRIMARY KEY REFERENCES public.event_rounds ON DELETE CASCADE);
CREATE FUNCTION tla_automation.track_group_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' AND NEW.status='closed' THEN INSERT INTO tla_automation.new_closed_groups VALUES(NEW.id);
 ELSIF TG_OP='UPDATE' THEN DELETE FROM tla_automation.new_closed_groups WHERE round_id=NEW.id; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tla_v5_group_default AFTER INSERT OR UPDATE OF status ON public.event_rounds
 FOR EACH ROW EXECUTE FUNCTION tla_automation.track_group_gate();
CREATE TABLE tla_automation.event_control(event_id uuid PRIMARY KEY REFERENCES public.events ON DELETE CASCADE,
 paused boolean NOT NULL DEFAULT false);
CREATE TABLE tla_automation.history(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 operation_id uuid NOT NULL REFERENCES tla_automation.operations ON DELETE CASCADE,
 revision uuid NOT NULL, actor uuid, action text NOT NULL, reason text, details jsonb NOT NULL DEFAULT '{}',
 at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX tla_history_operation ON tla_automation.history(operation_id,id DESC);
CREATE TABLE tla_automation.engine(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false, last_tick timestamptz);
INSERT INTO tla_automation.engine DEFAULT VALUES;
CREATE TABLE tla_automation.notices(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 event_id uuid NOT NULL REFERENCES public.events ON DELETE CASCADE, recipient uuid NOT NULL REFERENCES public.admin_users(user_id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('full','failure')), operation_id uuid REFERENCES tla_automation.operations ON DELETE CASCADE,
 key uuid NOT NULL, at timestamptz DEFAULT clock_timestamp() NOT NULL, read_at timestamptz,
 UNIQUE(recipient,key));
CREATE INDEX tla_notices_recipient ON tla_automation.notices(recipient,id DESC);
CREATE TABLE tla_automation.occupancy(event_id uuid PRIMARY KEY REFERENCES public.events ON DELETE CASCADE, full_now boolean NOT NULL);
CREATE FUNCTION tla_automation.role_for(p_actor uuid) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT role FROM public.admin_users WHERE user_id=p_actor AND is_active AND account_status='active'
 AND NOT must_change_password AND role IN ('organizer','super_admin')
$$;
CREATE FUNCTION tla_automation.can_manage(p_event uuid,p_actor uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(tla_automation.role_for(p_actor)='super_admin' OR
 (tla_automation.role_for(p_actor)='organizer' AND EXISTS(SELECT FROM public.events WHERE id=p_event AND archived_at IS NULL) AND EXISTS(SELECT 1 FROM public.event_permissions
 WHERE event_id=p_event AND user_id=p_actor AND can_manage)),false)
$$;
CREATE FUNCTION tla_automation.log_operation(p_id uuid,p_actor uuid,p_action text,p_reason text DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path='' AS $$
 INSERT INTO tla_automation.history(operation_id,revision,actor,action,reason,details)
 SELECT o.id,o.revision,p_actor,p_action,p_reason,jsonb_build_object('kind',o.kind,'category',o.category,
 'scheduled_at',o.due_at,'state',o.state,'affected',o.affected,'attempts',o.attempts,
 'previous_state',prev.details->>'state','previous_time',prev.details->>'scheduled_at')
 FROM tla_automation.operations o LEFT JOIN LATERAL (SELECT h.details FROM tla_automation.history h
 WHERE h.operation_id=o.id ORDER BY h.id DESC LIMIT 1) prev ON true WHERE o.id=p_id
$$;
CREATE FUNCTION tla_automation.notify_event(p_event uuid,p_kind text,p_key uuid,p_op uuid DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path='' AS $$
 INSERT INTO tla_automation.notices(event_id,recipient,kind,key,operation_id)
 SELECT p_event,a.user_id,p_kind,p_key,p_op FROM public.admin_users a
 WHERE tla_automation.can_manage(p_event,a.user_id) ON CONFLICT(recipient,key) DO NOTHING
$$;
CREATE FUNCTION tla_automation.flag(p_id uuid,p_reason text,p_state text DEFAULT 'review')
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE o tla_automation.operations;
BEGIN
 UPDATE tla_automation.operations SET state=p_state,reason=p_reason,updated_at=clock_timestamp(),retry_at=NULL
 WHERE id=p_id AND state='scheduled' RETURNING * INTO o;
 IF FOUND THEN
  PERFORM tla_automation.log_operation(o.id,NULL,p_state,p_reason);
  PERFORM tla_automation.notify_event(o.event_id,'failure',o.revision,o.id);
 END IF;
END $$;
CREATE FUNCTION tla_automation.guard_schedule(p_event uuid,p_id uuid,p_kind text,p_cat text,p_due timestamptz)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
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
 WHERE r.event_id=p_event AND s.category=p_cat AND s.position<=r.capacity)
 THEN RAISE EXCEPTION 'Categoria sem vagas configuradas'; END IF;
 IF EXISTS(SELECT FROM tla_automation.operations x WHERE x.event_id=p_event AND x.state='scheduled' AND x.id<>p_id AND (
 (x.kind=p_kind AND x.category=p_cat) OR (p_kind='publish' AND x.due_at<p_due) OR
 (p_kind='open' AND x.kind='close' AND x.category IN (p_cat,'all') AND x.due_at<=p_due) OR
 (p_kind='close' AND x.kind='open' AND p_cat IN (x.category,'all') AND x.due_at>=p_due)))
 THEN RAISE EXCEPTION 'Horário incompatível com o cronograma. Reveja as operações existentes.'; END IF;
END $$;
CREATE FUNCTION tla_automation.execute_op(p_id uuid,p_manual uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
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
 AND x.category IN (o.category,'all') AND x.state IN ('scheduled','done') AND x.due_at>=o.due_at AND x.due_at<=clock_timestamp()) THEN why:='Janela de inscrição terminada';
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
 WHEN o.category='all' THEN
  UPDATE public.events SET registration_enabled=(o.kind='open'),updated_at=now()
  WHERE id=e.id AND registration_enabled IS DISTINCT FROM (o.kind='open');
  GET DIAGNOSTICS n=ROW_COUNT;
 ELSE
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
 jsonb_build_object('kind',o.kind,'category',o.category,'affected',n,'scheduled_at',o.due_at));
END $$;
CREATE FUNCTION tla_automation.tick() RETURNS integer LANGUAGE plpgsql SET lock_timeout='1200ms' SET search_path='' AS $$
DECLARE job record; n integer:=0;
BEGIN
 IF NOT pg_try_advisory_xact_lock(526074439891::bigint) OR NOT EXISTS(SELECT FROM tla_automation.engine WHERE enabled) THEN RETURN 0; END IF;
 FOR job IN SELECT o.id,o.event_id,o.attempts FROM tla_automation.operations o
 WHERE o.state='scheduled' AND o.due_at<=clock_timestamp() AND coalesce(o.retry_at,o.due_at)<=clock_timestamp()
 AND NOT EXISTS(SELECT FROM tla_automation.event_control c WHERE c.event_id=o.event_id AND c.paused)
 ORDER BY o.due_at,CASE WHEN kind='close' THEN 0 WHEN kind='publish' THEN 1 WHEN kind='open' AND category='all' THEN 2 WHEN kind='open' THEN 3 ELSE 4 END,o.id LIMIT 20
 LOOP
  BEGIN
   PERFORM 1 FROM public.events WHERE id=job.event_id FOR UPDATE NOWAIT;
   PERFORM tla_automation.execute_op(job.id); n:=n+1;
  EXCEPTION WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
   IF job.attempts>=3 THEN PERFORM tla_automation.flag(job.id,'Conflito de execução repetido','failed');
   ELSE UPDATE tla_automation.operations SET attempts=attempts+1,retry_at=clock_timestamp()+interval '1 minute'*(1+job.attempts) WHERE id=job.id AND state='scheduled'; PERFORM tla_automation.log_operation(job.id,NULL,'transient_retry','Conflito temporário'); END IF;
  WHEN OTHERS THEN PERFORM tla_automation.flag(job.id,'Falha de execução ('||SQLSTATE||')','failed');
  END;
 END LOOP;
 UPDATE tla_automation.engine SET last_tick=clock_timestamp(); RETURN n;
END $$;
CREATE FUNCTION public.tla_v5_automation_command(p_event uuid,p_action text,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); o tla_automation.operations; k text:=p_data->>'kind'; cat text:=p_data->>'category';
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
  IF p_action='create' AND o.approved_by=actor AND o.kind=k AND o.category=cat AND o.due_at=coalesce((p_data->>'local_at')::timestamp AT TIME ZONE 'America/Sao_Paulo',(p_data->>'at')::timestamptz) THEN RETURN to_jsonb(o); END IF;
  IF o.revision IS DISTINCT FROM (p_data->>'revision')::uuid THEN RAISE EXCEPTION 'Programação alterada. Atualize antes de confirmar.'; END IF;
 ELSIF p_action<>'create' THEN RAISE EXCEPTION 'Programação indisponível'; END IF;
 IF p_action IN ('create','edit') THEN
  IF o.state IN ('done','cancelled') THEN RAISE EXCEPTION 'Operação terminada'; END IF;
  IF coalesce(k,'') NOT IN ('publish','open','close','release') OR coalesce(cat,'') NOT IN ('all','tla','sponsor','public')
  OR (k='release' AND cat NOT IN ('tla','sponsor')) OR (k='publish' AND cat<>'all') THEN RAISE EXCEPTION 'Operação inválida'; END IF;
  t:=coalesce((p_data->>'local_at')::timestamp AT TIME ZONE 'America/Sao_Paulo',(p_data->>'at')::timestamptz);
  PERFORM tla_automation.guard_schedule(p_event,op,k,cat,t);
  IF p_action='create' THEN
   INSERT INTO tla_automation.operations(id,event_id,kind,category,due_at,approved_by) VALUES(op,p_event,k,cat,t,actor);
  ELSE UPDATE tla_automation.operations SET kind=k,category=cat,due_at=t,approved_by=actor,revision=gen_random_uuid(),
   state='scheduled',reason=NULL,retry_at=NULL,attempts=0,rule=CASE WHEN (p_data->>'preserve_rule')::boolean AND o.kind=k AND o.category=cat THEN o.rule END,updated_at=clock_timestamp() WHERE id=op;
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
END $$;

CREATE FUNCTION public.tla_v5_automation_view(p_event uuid DEFAULT NULL,p_filters jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); role_name text:=tla_automation.role_for(actor); result jsonb; page_no int:=greatest(0,coalesce((p_filters->>'page')::int,0));
BEGIN
 IF role_name IS NULL OR (p_event IS NOT NULL AND NOT tla_automation.can_manage(p_event,actor)) THEN RAISE EXCEPTION 'Sem acesso' USING ERRCODE='42501'; END IF;
 WITH scoped AS MATERIALIZED(SELECT o.*,e.name AS event_name,coalesce(c.paused,false) AS paused,CASE WHEN o.rule->>'mode'='day' THEN ((e.event_date+(o.rule->>'offset')::int)+(o.rule->>'time')::time) AT TIME ZONE 'America/Sao_Paulo' WHEN o.rule->>'mode'='minutes' THEN (SELECT min(r.start_time) FROM public.event_rounds r WHERE r.event_id=e.id)+(o.rule->>'offset')::int*interval '1 minute' END AS suggested_at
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
 'first_start',(SELECT min(start_time) FROM public.event_rounds WHERE event_id=p_event),'release_counts',CASE WHEN p_event IS NOT NULL THEN (SELECT jsonb_build_object('tla',count(*) FILTER(WHERE s.category='tla'),'sponsor',count(*) FILTER(WHERE s.category='sponsor'),'public',count(*) FILTER(WHERE s.category='public'))
 FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id WHERE r.event_id=p_event AND s.position<=r.capacity AND s.status='available'
 AND NOT EXISTS(SELECT FROM public.registrations reg WHERE reg.slot_id=s.id AND reg.status IN ('confirmed','pending'))) END)
 INTO result FROM scoped;
 RETURN result;
END $$;
CREATE FUNCTION public.tla_v5_automation_notices(p_read bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF tla_automation.role_for(actor) IS NULL THEN RAISE EXCEPTION 'Sem acesso' USING ERRCODE='42501'; END IF;
 IF p_read IS NOT NULL THEN UPDATE tla_automation.notices SET read_at=now() WHERE recipient=actor AND read_at IS NULL AND (id=p_read OR p_read=-1) AND tla_automation.can_manage(event_id,actor); END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(n)),'[]') FROM (SELECT a.id,e.id AS event_id,e.name AS event_name,a.kind,a.operation_id,a.at
 FROM tla_automation.notices a JOIN public.events e ON e.id=a.event_id WHERE a.recipient=actor AND a.read_at IS NULL
 AND tla_automation.can_manage(e.id,actor) ORDER BY a.id DESC LIMIT 50) n);
END $$;
CREATE OR REPLACE FUNCTION public.tla_v42_bulk_group_status(p_event_id uuid, p_open boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_actor uuid := auth.uid();
 v_event_status text;
 v_archived timestamptz;
 v_changed integer;
 v_total integer;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão para este evento' USING ERRCODE='42501'; END IF;
 IF p_open IS NULL THEN RAISE EXCEPTION 'Estado de grupos inválido'; END IF;
 SELECT status,archived_at INTO v_event_status,v_archived
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_archived IS NOT NULL THEN RAISE EXCEPTION 'Evento indisponível'; END IF;
 IF p_open AND v_event_status<>'open' THEN
   RAISE EXCEPTION 'Abra o evento antes de abrir os grupos';
 END IF;

 IF NOT p_open THEN
   DELETE FROM tla_automation.new_closed_groups g USING public.event_rounds r WHERE g.round_id=r.id AND r.event_id=p_event_id;
 END IF;
 UPDATE public.event_rounds r
 SET status=CASE WHEN p_open THEN 'open' ELSE 'closed' END
 WHERE r.event_id=p_event_id
   AND r.status IS DISTINCT FROM CASE WHEN p_open THEN 'open' ELSE 'closed' END;
 GET DIAGNOSTICS v_changed=ROW_COUNT;
 SELECT count(*) INTO v_total FROM public.event_rounds WHERE event_id=p_event_id;
 IF v_total=0 THEN RAISE EXCEPTION 'Configure os grupos primeiro'; END IF;

 IF v_changed>0 THEN
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(p_event_id,v_actor,'bulk_group_status_changed','event',p_event_id,
     jsonb_build_object('is_open',p_open,'groups_changed',v_changed));
 END IF;
 RETURN jsonb_build_object('success',true,'groups_processed',v_total,
   'groups_changed',v_changed,'is_open',p_open);
END
$function$
;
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

  IF p_new_status='closed' THEN DELETE FROM tla_automation.new_closed_groups WHERE round_id=p_round_id; END IF;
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
$function$
;
CREATE FUNCTION tla_automation.is_full(p_event uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT count(*)>0 AND count(reg.id)=count(*) FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
 LEFT JOIN public.registrations reg ON reg.slot_id=s.id AND reg.status IN ('pending','confirmed')
 WHERE r.event_id=p_event AND s.position<=r.capacity
$$;
CREATE FUNCTION tla_automation.check_full() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ev uuid; old_full boolean; new_full boolean;
BEGIN
 ev:=CASE WHEN TG_OP='DELETE' THEN OLD.event_id ELSE NEW.event_id END;
 IF NOT EXISTS(SELECT FROM public.events WHERE id=ev AND archived_at IS NULL AND status='open') THEN RETURN NULL; END IF;
 INSERT INTO tla_automation.occupancy VALUES(ev,false) ON CONFLICT DO NOTHING;
 SELECT full_now INTO old_full FROM tla_automation.occupancy WHERE event_id=ev FOR UPDATE;
 new_full:=tla_automation.is_full(ev);
 IF new_full IS DISTINCT FROM old_full THEN
  UPDATE tla_automation.occupancy SET full_now=new_full WHERE event_id=ev;
  IF new_full THEN PERFORM tla_automation.notify_event(ev,'full',gen_random_uuid()); END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER tla_v5_registration_full AFTER INSERT OR UPDATE OF status,slot_id OR DELETE ON public.registrations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION tla_automation.check_full();
-- CREATE TRIGGER now holds the write-conflicting table lock. This snapshot
-- includes signups committed before installation; later ones use the trigger.
INSERT INTO tla_automation.occupancy SELECT id,tla_automation.is_full(id) FROM public.events WHERE archived_at IS NULL;

CREATE FUNCTION tla_automation.manual_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ev uuid; item record; target text; why text;
BEGIN
 IF current_setting('tla.automation_update',true)='on' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='events' THEN
  ev:=NEW.id;
  IF (NEW.event_date,NEW.status,NEW.registration_enabled,NEW.archived_at) IS NOT DISTINCT FROM
    (OLD.event_date,OLD.status,OLD.registration_enabled,OLD.archived_at) THEN RETURN NEW; END IF;
  why:=CASE WHEN NEW.event_date<>OLD.event_date THEN 'Data do evento alterada' ELSE 'Alteração manual do evento' END;
 ELSIF TG_TABLE_NAME='event_rounds' THEN
  IF (OLD.start_time,OLD.status) IS NOT DISTINCT FROM (NEW.start_time,NEW.status) THEN RETURN NEW; END IF;
  ev:=NEW.event_id; why:='Horário ou estado de grupo alterado';
 ELSE
  IF NEW.is_open IS NOT DISTINCT FROM OLD.is_open THEN RETURN NEW; END IF;
  SELECT event_id INTO ev FROM public.event_rounds WHERE id=NEW.round_id;
  target:=NEW.category; why:='Alteração manual da categoria';
 END IF;
 FOR item IN SELECT id FROM tla_automation.operations WHERE event_id=ev AND state='scheduled'
 AND (target IS NULL OR category IN (target,'all')) LOOP PERFORM tla_automation.flag(item.id,why); END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER tla_v5_manual_event AFTER UPDATE OF event_date,status,registration_enabled,archived_at ON public.events
 FOR EACH ROW EXECUTE FUNCTION tla_automation.manual_change();
CREATE TRIGGER tla_v5_manual_round AFTER UPDATE OF start_time,status ON public.event_rounds FOR EACH ROW EXECUTE FUNCTION tla_automation.manual_change();
CREATE TRIGGER tla_v5_manual_category AFTER UPDATE OF is_open ON public.round_category_access FOR EACH ROW EXECUTE FUNCTION tla_automation.manual_change();
ALTER TABLE tla_automation.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tla_automation.new_closed_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE tla_automation.event_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE tla_automation.history ENABLE ROW LEVEL SECURITY;
ALTER TABLE tla_automation.engine ENABLE ROW LEVEL SECURITY;
ALTER TABLE tla_automation.notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE tla_automation.occupancy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA tla_automation FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA tla_automation FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v5_automation_command(uuid,text,jsonb), public.tla_v5_automation_view(uuid,jsonb),public.tla_v5_automation_notices(bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v5_automation_command(uuid,text,jsonb), public.tla_v5_automation_view(uuid,jsonb),public.tla_v5_automation_notices(bigint) TO authenticated;
COMMIT;
