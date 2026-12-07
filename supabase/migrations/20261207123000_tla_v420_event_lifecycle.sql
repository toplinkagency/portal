-- TLA Events V4.20 — audited permanent deletion, recoverable banner cleanup and
-- minimal aggregate snapshot for archived events. No existing event is touched.
CREATE TABLE IF NOT EXISTS public.tla_event_metric_snapshots (
 event_id uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
 event_name text NOT NULL,
 event_date date,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 metrics jsonb NOT NULL
);
ALTER TABLE public.tla_event_metric_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tla_event_metric_snapshots FROM PUBLIC,anon,authenticated;

-- Deliberately no FK to events: physical deletion must not erase the cleanup
-- job while the associated Storage objects are still waiting to be removed.
CREATE TABLE IF NOT EXISTS public.tla_event_asset_cleanup (
 event_id uuid PRIMARY KEY,
 operation text NOT NULL CHECK (operation IN ('archive','delete')),
 requested_by uuid NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 last_error text
);
CREATE INDEX IF NOT EXISTS tla_event_asset_cleanup_pending
 ON public.tla_event_asset_cleanup(requested_at)
 WHERE completed_at IS NULL;
ALTER TABLE public.tla_event_asset_cleanup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tla_event_asset_cleanup FROM PUBLIC,anon,authenticated;

-- The existing archive implementation still holds the original operational
-- history to support recovery. The snapshot is PII-free and can be used by a
-- future dashboard without counting deleted events.
CREATE OR REPLACE FUNCTION public.tla_v420_archive_event(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_actor uuid:=auth.uid();
 v_name text;
 v_date date;
 v_status text;
 v_archived timestamptz;
 v_metrics jsonb;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_v49_is_super_admin()
 THEN RAISE EXCEPTION 'Apenas Super Admin pode validar e arquivar'
  USING ERRCODE='42501'; END IF;
 SELECT name,event_date,status,archived_at
 INTO v_name,v_date,v_status,v_archived
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado' USING ERRCODE='P0002'; END IF;
 IF v_archived IS NOT NULL OR v_status<>'completed'
 THEN RAISE EXCEPTION 'Só é possível validar eventos concluídos e não arquivados'; END IF;

 SELECT jsonb_build_object(
   'rounds', (SELECT count(*) FROM public.event_rounds r WHERE r.event_id=p_event_id),
   'capacity', (SELECT coalesce(sum(r.capacity),0) FROM public.event_rounds r WHERE r.event_id=p_event_id),
   'slots', (SELECT count(*) FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id WHERE r.event_id=p_event_id),
   'registrations_total', (SELECT count(*) FROM public.registrations reg WHERE reg.event_id=p_event_id),
   'confirmed', (SELECT count(*) FROM public.registrations reg WHERE reg.event_id=p_event_id AND reg.status='confirmed'),
   'pending', (SELECT count(*) FROM public.registrations reg WHERE reg.event_id=p_event_id AND reg.status='pending'),
   'categories', (SELECT coalesce(jsonb_object_agg(category,n),'{}'::jsonb)
     FROM (SELECT reg.category,count(*) n FROM public.registrations reg
       WHERE reg.event_id=p_event_id AND reg.status='confirmed' GROUP BY reg.category) by_category),
   'public_paid', (SELECT count(*) FROM public.registrations reg
     WHERE reg.event_id=p_event_id AND reg.category='public' AND reg.payment_status='paid'),
   'public_payment_pending', (SELECT count(*) FROM public.registrations reg
     WHERE reg.event_id=p_event_id AND reg.category='public' AND reg.payment_status='pending'),
   'waitlist_total', (SELECT count(*) FROM public.event_waitlist w WHERE w.event_id=p_event_id),
   'waitlist_promoted', (SELECT count(*) FROM public.event_waitlist w WHERE w.event_id=p_event_id AND w.status='promoted')
 ) INTO v_metrics;

 INSERT INTO public.tla_event_metric_snapshots(event_id,event_name,event_date,metrics)
 VALUES(p_event_id,v_name,v_date,v_metrics)
 ON CONFLICT(event_id) DO UPDATE SET
  event_name=excluded.event_name,event_date=excluded.event_date,
  metrics=excluded.metrics,recorded_at=now();

 -- Existing SQL enforces no pending approvals and writes the immutable audit.
 PERFORM public.tla_archive_event(p_event_id);
 -- The path must not remain referenced after archive; deleting the binary
 -- requires Storage API, never a direct DELETE against storage.objects.
 UPDATE public.events
 SET event_banner_path=NULL,updated_at=now()
 WHERE id=p_event_id;
 INSERT INTO public.tla_event_asset_cleanup(event_id,operation,requested_by)
 VALUES(p_event_id,'archive',v_actor)
 ON CONFLICT(event_id) DO UPDATE SET operation='archive',requested_by=v_actor,
   requested_at=now(),completed_at=NULL,last_error=NULL;
 RETURN jsonb_build_object('success',true,'event_id',p_event_id,
   'archived',true,'metrics',v_metrics,'cleanup_pending',true);
END $$;

-- Physically delete an explicitly selected event (including those containing
-- registrations, waitlists and notifications). All referential deletes below
-- are in a single transaction. A minimal tombstone remains for accountability.
CREATE OR REPLACE FUNCTION public.tla_v420_delete_event(
 p_event_id uuid,p_confirm_slug text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_actor uuid:=auth.uid();
 v_slug text; v_name text;v_status text;
 v_reg integer;v_wait integer;v_notification integer;v_audit integer;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_v49_is_super_admin()
 THEN RAISE EXCEPTION 'Apenas Super Admin pode eliminar eventos'
  USING ERRCODE='42501'; END IF;
 SELECT slug,name,status INTO v_slug,v_name,v_status
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento inexistente' USING ERRCODE='P0002'; END IF;
 IF p_confirm_slug IS DISTINCT FROM v_slug
 THEN RAISE EXCEPTION 'Identificador incorreto. Exclusão cancelada'
  USING ERRCODE='22023'; END IF;
 SELECT count(*) INTO v_reg FROM public.registrations WHERE event_id=p_event_id;
 SELECT count(*) INTO v_wait FROM public.event_waitlist WHERE event_id=p_event_id;
 SELECT count(*) INTO v_notification FROM public.tla_event_notifications WHERE event_id=p_event_id;
 SELECT count(*) INTO v_audit FROM public.audit_logs WHERE event_id=p_event_id;

 -- If an archive cleanup job exists, deletion supersedes it and inherits all
 -- remaining objects under the event's isolated Storage folder.
 INSERT INTO public.tla_event_asset_cleanup(event_id,operation,requested_by)
 VALUES(p_event_id,'delete',v_actor)
 ON CONFLICT(event_id) DO UPDATE SET operation='delete',requested_by=v_actor,
   requested_at=now(),completed_at=NULL,last_error=NULL;

 -- Explicit order is required because registrations / notifications have
 -- restrictive FKs, and events cascades only rounds/slots/access/permissions.
 DELETE FROM public.tla_event_notifications WHERE event_id=p_event_id;
 DELETE FROM public.event_waitlist WHERE event_id=p_event_id;
 DELETE FROM public.registrations WHERE event_id=p_event_id;
 DELETE FROM public.audit_logs WHERE event_id=p_event_id;
 DELETE FROM public.events WHERE id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'A eliminação não foi confirmada'; END IF;

 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(NULL,v_actor,'event_permanently_deleted','event',p_event_id,
   jsonb_build_object('slug',v_slug,'previous_status',v_status,
      'registrations_deleted',v_reg,'waitlist_deleted',v_wait,
      'notifications_deleted',v_notification,'audit_entries_deleted',v_audit));
 RETURN jsonb_build_object('success',true,'deleted_event_id',p_event_id,
   'registrations_deleted',v_reg,'waitlist_deleted',v_wait,
   'cleanup_pending',true);
END $$;

-- This RPC returns exact authorized paths to erase using Supabase Storage API.
-- Limit each batch; repeated requests allow retries after partial failures.
CREATE OR REPLACE FUNCTION public.tla_v420_pending_cleanup(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_job public.tla_event_asset_cleanup%ROWTYPE;v_files jsonb;v_count integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_v49_is_super_admin()
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT * INTO v_job FROM public.tla_event_asset_cleanup WHERE event_id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Limpeza não encontrada' USING ERRCODE='P0002';END IF;
 IF v_job.completed_at IS NOT NULL THEN
  RETURN jsonb_build_object('success',true,'complete',true,'files','[]'::jsonb,'remaining',0);
 END IF;
 IF v_job.operation='archive' AND NOT EXISTS
    (SELECT 1 FROM public.events WHERE id=p_event_id AND archived_at IS NOT NULL)
 THEN RAISE EXCEPTION 'Evento já não está arquivado; limpeza bloqueada';END IF;
 IF v_job.operation='delete' AND EXISTS
    (SELECT 1 FROM public.events WHERE id=p_event_id)
 THEN RAISE EXCEPTION 'Evento ainda existe; limpeza bloqueada';END IF;
 SELECT count(*) INTO v_count FROM storage.objects obj
 WHERE obj.bucket_id='tla-event-banners' AND obj.name LIKE p_event_id::text||'/%';
 SELECT coalesce(jsonb_agg(name),'[]'::jsonb) INTO v_files FROM (
   SELECT obj.name FROM storage.objects obj
   WHERE obj.bucket_id='tla-event-banners'
     AND obj.name LIKE p_event_id::text||'/%'
   ORDER BY obj.name LIMIT 100
 ) batch;
 RETURN jsonb_build_object('success',true,'complete',false,
    'operation',v_job.operation,'remaining',v_count,'files',v_files);
END $$;

CREATE OR REPLACE FUNCTION public.tla_v420_finish_cleanup(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_job public.tla_event_asset_cleanup%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_v49_is_super_admin()
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT * INTO v_job FROM public.tla_event_asset_cleanup WHERE event_id=p_event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Limpeza não encontrada' USING ERRCODE='P0002';END IF;
 IF EXISTS(SELECT 1 FROM storage.objects obj
  WHERE obj.bucket_id='tla-event-banners' AND obj.name LIKE p_event_id::text||'/%')
 THEN RAISE EXCEPTION 'Existem ficheiros por remover; limpeza não confirmada';END IF;
 UPDATE public.tla_event_asset_cleanup SET completed_at=now(),last_error=NULL
 WHERE event_id=p_event_id AND completed_at IS NULL;
 RETURN jsonb_build_object('success',true,'complete',true);
END $$;

CREATE OR REPLACE FUNCTION public.tla_v420_list_cleanup()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT CASE WHEN auth.uid() IS NOT NULL AND public.tla_v49_is_super_admin()
 THEN jsonb_build_object('success',true,'items',
   COALESCE((SELECT jsonb_agg(jsonb_build_object(
     'event_id',j.event_id,'operation',j.operation,
     'event_name',coalesce(e.name,'Evento eliminado'),
     'requested_at',j.requested_at) ORDER BY j.requested_at DESC)
    FROM (SELECT * FROM public.tla_event_asset_cleanup
      WHERE completed_at IS NULL ORDER BY requested_at DESC LIMIT 100) j
    LEFT JOIN public.events e ON e.id=j.event_id),'[]'::jsonb))
 ELSE jsonb_build_object('success',false,'error','Acesso negado') END;
$$;

CREATE OR REPLACE FUNCTION public.tla_v420_unarchive_event(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_v49_is_super_admin()
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento inexistente'; END IF;
 IF EXISTS(SELECT 1 FROM public.tla_event_asset_cleanup
   WHERE event_id=p_event_id AND completed_at IS NULL)
 THEN RAISE EXCEPTION 'Conclua a limpeza de ficheiros antes de recuperar o evento';END IF;
 PERFORM public.tla_unarchive_event(p_event_id);
 DELETE FROM public.tla_event_metric_snapshots WHERE event_id=p_event_id;
 RETURN jsonb_build_object('success',true,'restored',true);
END $$;

-- No blanket authorization. Every privileged RPC independently validates
-- the currently active Super Admin account via tla_v49_is_super_admin().
REVOKE ALL ON FUNCTION public.tla_v420_archive_event(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v420_delete_event(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v420_pending_cleanup(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v420_finish_cleanup(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v420_list_cleanup() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v420_unarchive_event(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v420_archive_event(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v420_delete_event(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v420_pending_cleanup(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v420_finish_cleanup(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v420_list_cleanup() TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v420_unarchive_event(uuid) TO authenticated;