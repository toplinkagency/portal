-- TLA Events V4.21 — Repair real archived-delete trigger conflict.
-- No data is deleted during deployment. Do not remove archive protections.
-- The prior V4.20 migration created a deletion RPC but the older guard trigger
-- rejected every DELETE on events and dependent tables, causing the user error.
CREATE OR REPLACE FUNCTION public.tla_protect_archived_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_old_event uuid;
 v_new_event uuid;
 v_archived_at timestamptz;
BEGIN
 IF TG_TABLE_NAME='events' THEN
   IF TG_OP='DELETE' THEN
     IF auth.uid() IS NOT NULL AND public.tla_v49_is_super_admin()
       AND current_setting('tla.permanent_delete_event_id',true)=OLD.id::text
     THEN RETURN OLD; END IF;
     RAISE EXCEPTION 'Eliminação definitiva não autorizada'
       USING ERRCODE='42501';
   END IF;

   IF OLD.archived_at IS NULL THEN RETURN NEW; END IF;
   -- Keep the exact existing unarchive-only exception.
   IF auth.uid() IS NOT NULL AND public.tla_v49_is_super_admin()
     AND current_setting('tla.unarchive_event_id',true)=OLD.id::text
     AND NEW.archived_at IS NULL
     AND (to_jsonb(NEW)-'archived_at'-'updated_at')=
         (to_jsonb(OLD)-'archived_at'-'updated_at')
   THEN RETURN NEW; END IF;
   RAISE EXCEPTION 'Evento arquivado: alteracao bloqueada'
     USING ERRCODE='42501';
 END IF;

 IF TG_OP<>'INSERT' THEN
   IF TG_TABLE_NAME IN ('event_rounds','registrations') THEN
     v_old_event:=OLD.event_id;
   ELSIF TG_TABLE_NAME IN ('event_slots','round_category_access') THEN
     SELECT event_id INTO v_old_event
     FROM public.event_rounds WHERE id=OLD.round_id;
   END IF;
 END IF;
 IF TG_OP<>'DELETE' THEN
   IF TG_TABLE_NAME IN ('event_rounds','registrations') THEN
     v_new_event:=NEW.event_id;
   ELSIF TG_TABLE_NAME IN ('event_slots','round_category_access') THEN
     SELECT event_id INTO v_new_event
     FROM public.event_rounds WHERE id=NEW.round_id;
   END IF;
 END IF;

 -- Allow deletion of dependent rows ONLY inside the matching, explicitly
 -- confirmed Super Admin purge. Normal archived-row protections remain.
 IF TG_OP='DELETE' AND v_old_event IS NOT NULL
    AND auth.uid() IS NOT NULL AND public.tla_v49_is_super_admin()
    AND current_setting('tla.permanent_delete_event_id',true)=v_old_event::text
 THEN RETURN OLD; END IF;

 FOR v_archived_at IN
   SELECT archived_at FROM public.events
   WHERE id IN (v_old_event,v_new_event)
   ORDER BY id FOR SHARE
 LOOP
   IF v_archived_at IS NOT NULL THEN
     RAISE EXCEPTION 'Evento arquivado: alteracao bloqueada'
       USING ERRCODE='42501';
   END IF;
 END LOOP;

 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;

-- Fix another V4.20 lifecycle ordering bug: the banner reference must be
-- cleared before archive, because archived rows may not be updated.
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

 -- The existing archive guard forbids post-archive updates.
 -- Clear the banner reference BEFORE archiving, in the same transaction:
 -- if archive validation fails, the whole transaction is rolled back.
 UPDATE public.events
 SET event_banner_path=NULL,updated_at=now()
 WHERE id=p_event_id;
 PERFORM public.tla_archive_event(p_event_id);
 INSERT INTO public.tla_event_asset_cleanup(event_id,operation,requested_by)
 VALUES(p_event_id,'archive',v_actor)
 ON CONFLICT(event_id) DO UPDATE SET operation='archive',requested_by=v_actor,
   requested_at=now(),completed_at=NULL,last_error=NULL;
 RETURN jsonb_build_object('success',true,'event_id',p_event_id,
   'archived',true,'metrics',v_metrics,'cleanup_pending',true);
END $$;

-- Preserve the existing transactional physical-delete logic, now authorize
-- the trigger override ONLY for this precise event and require "SIM".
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
 -- Only literal SIM confirms destructive deletion. Never accept event slugs.
 IF p_confirm_slug IS DISTINCT FROM 'SIM'
 THEN RAISE EXCEPTION 'Para eliminar definitivamente, escreva SIM'
  USING ERRCODE='22023'; END IF;
 -- A transaction-scoped, exact-event exception is required for archive guards.
 -- The trigger ALSO checks a currently active Super Admin; a GUC alone grants
 -- no permission. PostgreSQL resets this value when the request commits.
 PERFORM set_config('tla.permanent_delete_event_id',p_event_id::text,true);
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

-- The signature stays (uuid,text) for existing PostgREST clients; p_confirm_slug
-- is a legacy argument name, now carrying the literal word SIM.
REVOKE ALL ON FUNCTION public.tla_v420_delete_event(uuid,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v420_delete_event(uuid,text)
  TO authenticated;
REVOKE ALL ON FUNCTION public.tla_v420_archive_event(uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v420_archive_event(uuid)
  TO authenticated;
REVOKE ALL ON FUNCTION public.tla_protect_archived_event()
  FROM PUBLIC,anon,authenticated;
