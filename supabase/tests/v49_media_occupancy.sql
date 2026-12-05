-- TLA Events V4.9 media & occupancy regression, all fixtures rolled back.
BEGIN;
DO $$
DECLARE
 v_actor uuid;v_event uuid:=gen_random_uuid();v_round uuid:=gen_random_uuid();
 v_slot1 uuid:=gen_random_uuid();v_slot2 uuid:=gen_random_uuid();
 v_slot3 uuid:=gen_random_uuid();v_slot4 uuid:=gen_random_uuid();
 v_result jsonb;v_group jsonb;v_categories jsonb;v_catalog jsonb;
 v_path text;v_count integer;v_unauthorized boolean:=false;
BEGIN
 SELECT user_id INTO v_actor FROM public.admin_users
 WHERE role='super_admin' AND is_active=true
  AND account_status='active' AND must_change_password=false LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'No active super admin fixture';END IF;
 PERFORM set_config('request.jwt.claim.sub',v_actor::text,true);
 IF NOT public.tla_v49_is_super_admin()
 THEN RAISE EXCEPTION 'Superadmin guard incorrect';END IF;
 INSERT INTO public.events(id,name,slug,event_date,status,registration_enabled)
 VALUES(v_event,'V49 ROLLBACK EVENT','v49-rollback-'||replace(v_event::text,'-',''),
  current_date+interval '14 days','open',true);
 INSERT INTO public.event_rounds(id,event_id,round_number,start_time,capacity,status)
 VALUES(v_round,v_event,1,now()+interval '14 days',4,'open');
 INSERT INTO public.event_slots(id,round_id,position,category,status) VALUES
 (v_slot1,v_round,1,'tla','available'),
 (v_slot2,v_round,2,'sponsor','blocked'),
 (v_slot3,v_round,3,'public','available'),
 (v_slot4,v_round,4,'public','available');
 INSERT INTO public.registrations(event_id,round_id,slot_id,poppo_id,
  participant_name,category,status)
 VALUES(v_event,v_round,v_slot1,'89998001','V49 TLA User','tla','pending'),
       (v_event,v_round,v_slot3,'89998002','V49 Public User','public','confirmed');
 v_result:=public.tla_v49_event_occupancy(v_event);
 IF (v_result->>'total')::integer<>4 OR (v_result->>'occupied')::integer<>2
   OR (v_result->>'blocked')::integer<>1 OR (v_result->>'free')::integer<>1
   OR (v_result->>'percentage')::numeric<>50.0
 THEN RAISE EXCEPTION 'Overview totals incorrect: %',v_result;END IF;
 v_group:=v_result->'rounds'->0;
 v_categories:=v_group->'categories';
 IF v_categories->0->>'category'<>'tla'
   OR (v_categories->0->>'occupied')::integer<>1
   OR (v_categories->1->>'blocked')::integer<>1
   OR (v_categories->2->>'occupied')::integer<>1
   OR (v_categories->2->>'free')::integer<>1
 THEN RAISE EXCEPTION 'Category breakdown incorrect: %',v_categories;END IF;
 SELECT count(*) INTO v_count FROM storage.buckets
 WHERE id IN ('tla-event-banners','tla-neo-poses') AND public=true;
 IF v_count<>2 THEN RAISE EXCEPTION 'Media buckets not ready';END IF;
 SELECT count(*) INTO v_count FROM pg_policies
 WHERE schemaname='storage' AND tablename='objects'
   AND policyname IN('tla_v49_banner_insert','tla_v49_banner_delete',
     'tla_v49_neo_upload','tla_v49_neo_update');
 IF v_count<>4 THEN RAISE EXCEPTION 'Media storage policies missing: %',v_count;END IF;
 IF has_function_privilege('anon','public.tla_v49_set_event_banner(uuid,text)','EXECUTE')
    OR has_function_privilege('anon','public.tla_v49_event_occupancy(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Anonymous media/overview mutation unexpectedly allowed';END IF;
 BEGIN
   PERFORM public.tla_v49_set_event_banner(v_event,'random/banner.png');
   RAISE EXCEPTION 'INVALID_BANNER_PATH_ACCEPTED';
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM='INVALID_BANNER_PATH_ACCEPTED' THEN RAISE;END IF;
 END;
 -- Catalog returns its public banner reference and does not expose object keys beyond an event path.
 v_path:=v_event::text||'/'||gen_random_uuid()::text||'.png';
 UPDATE public.events SET event_banner_path=v_path WHERE id=v_event;
 v_catalog:=public.tla_public_catalog();
 IF NOT EXISTS(
   SELECT 1 FROM jsonb_array_elements(v_catalog) x
   WHERE x->>'slug'='v49-rollback-'||replace(v_event::text,'-','')
   AND x->>'banner_path'=v_path
 ) THEN RAISE EXCEPTION 'Catalog banner reference missing';END IF;
 PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 IF public.tla_v49_is_super_admin() THEN RAISE EXCEPTION 'Invalid superadmin role accepted';END IF;
 BEGIN
   PERFORM public.tla_v49_event_occupancy(v_event);
   RAISE EXCEPTION 'UNAUTHORIZED_READ_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
   PERFORM public.tla_v49_set_event_banner(v_event,NULL);
   RAISE EXCEPTION 'UNAUTHORIZED_WRITE_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
ROLLBACK;
SELECT 'PASS: v49 occupancy/free/blocked, media permissions, public catalog, unauthorized denial (rolled back)' AS result;
