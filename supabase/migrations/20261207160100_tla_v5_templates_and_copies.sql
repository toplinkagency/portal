BEGIN;
CREATE TABLE tla_automation.templates(
 id uuid PRIMARY KEY, title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 100), config jsonb NOT NULL,
 version uuid NOT NULL DEFAULT gen_random_uuid(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE tla_automation.copies(
 id uuid PRIMARY KEY, actor uuid NOT NULL, target uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 mode text NOT NULL CHECK(mode IN ('event','template')), source_event uuid, source_template uuid, source_version uuid, editing uuid,
 config jsonb NOT NULL, title text NOT NULL, event_day date, asset_from text,asset_to text,
 created_at timestamptz NOT NULL DEFAULT now(), completed boolean NOT NULL DEFAULT false);
CREATE INDEX tla_copies_actor ON tla_automation.copies(actor,created_at);
CREATE FUNCTION tla_automation.event_config(p_event uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('base',e.name,'description',e.description,'rules',e.rules,'prize',e.prize_description,
 'fee',e.registration_fee_coins,'waiting',e.waitlist_enabled,'banner',e.event_banner_path,'groups',
 coalesce((SELECT jsonb_agg(jsonb_build_object('time',to_char(r.start_time AT TIME ZONE 'America/Sao_Paulo','HH24:MI'),
 'day',(r.start_time AT TIME ZONE 'America/Sao_Paulo')::date-e.event_date,'tla',mix.tla,'sponsor',mix.sponsor,'public',mix.pub) ORDER BY r.round_number)
 FROM public.event_rounds r CROSS JOIN LATERAL (
 SELECT count(*) FILTER(WHERE typ='tla') AS tla,count(*) FILTER(WHERE typ='sponsor') AS sponsor,count(*) FILTER(WHERE typ='public') AS pub
 FROM (SELECT coalesce((SELECT a.details->>'previous_category' FROM public.audit_logs a WHERE a.entity_id=s.id AND a.event_id=e.id
 AND a.action='slot_released_to_public' AND a.details->>'previous_category' IN ('tla','sponsor') ORDER BY a.created_at,a.id LIMIT 1),s.category) AS typ
 FROM public.event_slots s WHERE s.round_id=r.id AND s.position<=r.capacity) source) mix WHERE r.event_id=e.id),'[]'),
 'automations',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',o.kind,'category',o.category,'mode','day',
 'offset',(o.due_at AT TIME ZONE 'America/Sao_Paulo')::date-e.event_date,'time',to_char(o.due_at AT TIME ZONE 'America/Sao_Paulo','HH24:MI')) ORDER BY o.due_at)
 FROM tla_automation.operations o WHERE o.event_id=e.id AND o.state IN ('draft','scheduled')),'[]')) FROM public.events e WHERE id=p_event
$$;
CREATE FUNCTION public.tla_v5_library(p_action text DEFAULT 'list',p_data jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); role_name text:=tla_automation.role_for(actor); src uuid:=(p_data->>'event')::uuid;
 tmpl uuid:=(p_data->>'template')::uuid; t tla_automation.templates; v jsonb; change jsonb;
BEGIN
 IF role_name IS NULL THEN RAISE EXCEPTION 'Sem acesso' USING ERRCODE='42501'; END IF;
 IF p_action='list' THEN RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'version',version,
 'updated',updated_at,'groups',jsonb_array_length(config->'groups'),'rules',jsonb_array_length(config->'automations'),
 'capacity',(SELECT coalesce(sum((g->>'tla')::int+(g->>'sponsor')::int+(g->>'public')::int),0) FROM jsonb_array_elements(config->'groups') g))
 ORDER BY lower(title),id),'[]') FROM tla_automation.templates); END IF;
 IF src IS NOT NULL AND tmpl IS NOT NULL THEN RAISE EXCEPTION 'Origem ambígua'; END IF;
 IF p_action='source' AND src IS NOT NULL THEN
  IF NOT tla_automation.can_manage(src,actor) OR NOT EXISTS(SELECT FROM public.events WHERE id=src AND (archived_at IS NULL OR role_name='super_admin'))
  THEN RAISE EXCEPTION 'Origem indisponível' USING ERRCODE='42501'; END IF;
  RETURN tla_automation.event_config(src);
 END IF;
 SELECT * INTO STRICT t FROM tla_automation.templates WHERE id=tmpl;
 IF p_action='source' THEN RETURN t.config||jsonb_build_object('version',t.version,'title',t.title); END IF;
 IF role_name<>'super_admin' THEN RAISE EXCEPTION 'Apenas Super Admin' USING ERRCODE='42501'; END IF;
 IF (p_data->>'confirmed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Confirmação obrigatória'; END IF;
 IF p_action='delete' THEN DELETE FROM tla_automation.templates WHERE id=t.id AND version=(p_data->>'version')::uuid;
 ELSIF p_action='edit' THEN
  change:=p_data->'config';
  v:=t.config || jsonb_build_object('base',coalesce(change->>'base',t.config->>'base'),
   'description',change->>'description','rules',change->>'rules','prize',change->>'prize',
   'fee',(change->>'fee')::int,'waiting',coalesce((change->>'waiting')::boolean,false),'groups',change->'groups','automations',change->'automations');
  PERFORM tla_automation.build_preview(v,current_date,NULL);
  UPDATE tla_automation.templates SET title=btrim(p_data->>'title'),config=v,version=gen_random_uuid(),updated_at=now()
  WHERE id=t.id AND version=(p_data->>'version')::uuid;
 ELSE RAISE EXCEPTION 'Ação inválida'; END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'O template foi alterado. Atualize antes de confirmar.'; END IF;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,details) VALUES(actor,'template_'||p_action,'template',t.id,'{}');
 RETURN jsonb_build_object('success',true);
END $$;
CREATE FUNCTION tla_automation.build_preview(c jsonb,d date,first_time time)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE g jsonb; a jsonb; ts timestamp; first_ts timestamp; shift interval:=interval '0'; previous timestamp;
 groups jsonb:='[]'; ops jsonb:='[]'; due timestamptz; t int; s int; p int; fixed_cap int;offset_n int;
BEGIN
 IF d IS NULL OR jsonb_typeof(c->'groups') IS DISTINCT FROM 'array' OR jsonb_array_length(c->'groups')>20
 OR jsonb_typeof(c->'automations') IS DISTINCT FROM 'array' OR jsonb_array_length(c->'automations')>20
 THEN RAISE EXCEPTION 'Configuração inválida'; END IF;
 IF (c->>'fee')::int IS NOT NULL AND ((c->>'fee')::int NOT BETWEEN 1000 AND 10000000 OR (c->>'fee')::int%1000<>0) THEN RAISE EXCEPTION 'Taxa inválida'; END IF;
 FOR g IN SELECT value FROM jsonb_array_elements(c->'groups') LOOP
  IF jsonb_typeof(g)<>'object' OR (g-ARRAY['day','time','tla','sponsor','public'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Grupo inválido'; END IF;
  t:=(g->>'tla')::int;s:=(g->>'sponsor')::int;p:=(g->>'public')::int;
  IF t IS NULL OR s IS NULL OR p IS NULL OR least(t,s,p)<0 OR t+s+p NOT BETWEEN 1 AND 8
   OR (fixed_cap IS NOT NULL AND fixed_cap<>t+s+p) OR coalesce(g->>'day','') NOT IN ('0','1','2') OR coalesce(g->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  THEN RAISE EXCEPTION 'Distribuição ou horário de grupo inválido'; END IF;
  fixed_cap:=t+s+p; ts:=(d+(g->>'day')::int)+(g->>'time')::time;
  IF previous IS NULL AND first_time IS NOT NULL THEN shift:=first_time-(g->>'time')::time; END IF;
  ts:=ts+shift; first_ts:=coalesce(first_ts,ts);
  IF ts::date NOT BETWEEN d AND d+2 OR ts<=previous THEN RAISE EXCEPTION 'Ordem ou data dos grupos inválida'; END IF;
  groups:=groups||jsonb_build_array(jsonb_build_object('local_start',to_char(ts,'YYYY-MM-DD"T"HH24:MI:SS'),
   'starts_at',ts AT TIME ZONE 'America/Sao_Paulo','tla',t,'sponsor',s,'public',p));
  previous:=ts;
 END LOOP;
 FOR a IN SELECT value FROM jsonb_array_elements(c->'automations') LOOP
  IF jsonb_typeof(a)<>'object' OR (a-ARRAY['kind','category','mode','offset','time'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Regra inválida'; END IF;
  IF coalesce(a->>'kind','') NOT IN ('open','close','publish','release') OR coalesce(a->>'category','') NOT IN ('all','tla','sponsor','public')
  OR (a->>'kind'='publish' AND a->>'category'<>'all') OR (a->>'kind'='release' AND a->>'category' NOT IN ('tla','sponsor'))
  OR coalesce(a->>'offset','') !~ '^-?[0-9]{1,6}$' THEN RAISE EXCEPTION 'Regra relativa inválida'; END IF;
  offset_n:=(a->>'offset')::int;
  IF a->>'mode'='day' AND abs(offset_n)<=365 AND coalesce(a->>'time','') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
   due:=((d+offset_n)+(a->>'time')::time) AT TIME ZONE 'America/Sao_Paulo';
  ELSIF a->>'mode'='minutes' AND first_ts IS NOT NULL AND abs(offset_n)<=525600 THEN
   due:=(first_ts AT TIME ZONE 'America/Sao_Paulo') + offset_n * interval '1 minute';
  ELSE RAISE EXCEPTION 'Referência temporal inválida'; END IF;
  ops:=ops||jsonb_build_array(jsonb_build_object('kind',a->>'kind','category',a->>'category','due_at',due,'rule',a));
 END LOOP;
 RETURN jsonb_build_object('groups',groups,'operations',ops);
END $$;
CREATE FUNCTION public.tla_v5_copy(p_action text,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); role_name text:=tla_automation.role_for(actor); req uuid:=(p_data->>'request')::uuid;
 c tla_automation.copies; src uuid:=(p_data->>'event')::uuid; tmpl uuid:=(p_data->>'template')::uuid;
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
  cfg:=cfg||coalesce(p_data->'settings','{}');
  cfg:=jsonb_build_object('keep_banner',editing_id IS NOT NULL AND (fields ? 'banner') AND upload_ext IS NULL,'base',left(coalesce(cfg->>'base',title),150),'description',CASE WHEN fields ? 'description' THEN left(cfg->>'description',16000) END,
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
  'day',(g->>'local_start')::timestamp::date-c.event_day,'tla',g->'tla','sponsor',g->'sponsor','public',g->'public') ORDER BY ord),'[]') FROM jsonb_array_elements(cfg#>'{preview,groups}') WITH ORDINALITY AS x(g,ord)));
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
  IF jsonb_array_length(cfg#>'{preview,groups}')>0 THEN PERFORM public.tla_configure_rounds(target,cfg#>'{preview,groups}'); END IF;
  FOR a IN SELECT value FROM jsonb_array_elements(cfg#>'{preview,operations}') LOOP
   INSERT INTO tla_automation.operations(id,event_id,kind,category,due_at,approved_by,state,rule)
   VALUES(gen_random_uuid(),target,a->>'kind',a->>'category',(a->>'due_at')::timestamptz,actor,'draft',a->'rule');
  END LOOP;
 END IF;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(CASE WHEN c.mode='event' THEN target END,actor,CASE WHEN c.editing IS NULL THEN 'automation_copy_created' ELSE 'template_edit' END,c.mode,coalesce(c.editing,target),jsonb_build_object('source_event',c.source_event,'source_template',c.source_template));
 UPDATE tla_automation.copies SET completed=true,config='{}' WHERE id=req;
 RETURN jsonb_build_object('complete',true,'id',coalesce(c.editing,target),'mode',c.mode);
END $$;
CREATE FUNCTION public.tla_v5_copy_destination(p_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT FROM tla_automation.copies c WHERE c.actor=auth.uid() AND c.asset_to=p_path AND NOT c.completed
 AND c.created_at>now()-interval '1 hour' AND tla_automation.role_for(c.actor) IS NOT NULL
 AND (c.source_event IS NULL OR tla_automation.can_manage(c.source_event,c.actor)) AND (c.mode='event' OR tla_automation.role_for(c.actor)='super_admin'))
$$;
CREATE FUNCTION public.tla_v5_copy_source(p_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT FROM tla_automation.copies c WHERE c.actor=auth.uid() AND c.asset_from=p_path AND NOT c.completed
 AND c.created_at>now()-interval '1 hour' AND tla_automation.role_for(c.actor) IS NOT NULL AND
 ((c.source_event IS NOT NULL AND tla_automation.can_manage(c.source_event,c.actor)) OR
 EXISTS(SELECT FROM tla_automation.templates t WHERE t.id=c.source_template AND t.version=c.source_version)))
$$;
REVOKE ALL ON FUNCTION public.tla_v5_copy_source(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v5_copy_source(text) TO authenticated;
CREATE POLICY tla_v5_copy_banner_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='tla-event-banners' AND public.tla_v5_copy_source(name));
-- Reclaim only independently staged objects without live event, template or in-flight source references.
CREATE FUNCTION public.tla_v5_retired_banner(p_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT tla_automation.role_for(auth.uid()) IS NOT NULL AND EXISTS(
 SELECT FROM tla_automation.copies c WHERE c.asset_to=p_path
 AND (c.actor=auth.uid() OR tla_automation.role_for(auth.uid())='super_admin')
 AND ((NOT c.completed AND c.created_at<now()-interval '1 hour') OR (c.completed AND c.mode='template'
 )))
 AND NOT EXISTS(SELECT FROM public.events WHERE event_banner_path=p_path)
 AND NOT EXISTS(SELECT FROM tla_automation.templates WHERE config->>'banner'=p_path)
 AND NOT EXISTS(SELECT FROM tla_automation.copies WHERE NOT completed AND created_at>=now()-interval '1 hour' AND asset_from=p_path)
$$;
CREATE FUNCTION public.tla_v5_asset_cleanup() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE paths jsonb;
BEGIN
 IF tla_automation.role_for(auth.uid()) IS NULL THEN RAISE EXCEPTION 'Sem acesso' USING ERRCODE='42501'; END IF;
 UPDATE tla_automation.copies c SET asset_to=NULL WHERE c.asset_to IS NOT NULL AND public.tla_v5_retired_banner(c.asset_to)
 AND NOT EXISTS(SELECT FROM storage.objects s WHERE s.bucket_id='tla-event-banners' AND s.name=c.asset_to);
 SELECT coalesce(jsonb_agg(x.asset_to),'[]') INTO paths FROM (SELECT c.asset_to FROM tla_automation.copies c
 WHERE c.asset_to IS NOT NULL AND public.tla_v5_retired_banner(c.asset_to) ORDER BY c.created_at LIMIT 10) x;
 RETURN paths;
END $$;
CREATE POLICY tla_v5_retired_banner_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='tla-event-banners' AND public.tla_v5_retired_banner(name));
CREATE POLICY tla_v5_retired_banner_delete ON storage.objects FOR DELETE TO authenticated
 USING(bucket_id='tla-event-banners' AND public.tla_v5_retired_banner(name));
REVOKE ALL ON FUNCTION public.tla_v5_retired_banner(text),public.tla_v5_asset_cleanup() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v5_retired_banner(text),public.tla_v5_asset_cleanup() TO authenticated;
CREATE INDEX tla_copy_asset ON tla_automation.copies(asset_to) WHERE NOT completed;
CREATE POLICY tla_v5_copy_banner_insert ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='tla-event-banners' AND public.tla_v5_copy_destination(name));
ALTER TABLE tla_automation.templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE tla_automation.copies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA tla_automation FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA tla_automation FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v5_library(text,jsonb), public.tla_v5_copy(text,jsonb), public.tla_v5_copy_destination(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v5_library(text,jsonb), public.tla_v5_copy(text,jsonb), public.tla_v5_copy_destination(text) TO authenticated;
COMMIT;
