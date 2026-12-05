-- TLA Events V4.8 transactional smoke tests.
-- Intentionally rolls back *all* fixtures and audit entries; no participant data remains.
BEGIN;
DO $$
DECLARE
 v_actor uuid; v_event uuid:=gen_random_uuid();v_round uuid:=gen_random_uuid();
 v_public uuid:=gen_random_uuid();v_sponsor uuid:=gen_random_uuid();
 v_tla uuid:=gen_random_uuid();v_old uuid:=gen_random_uuid();
 v_new uuid;v_wait_public jsonb;v_wait_tla jsonb;v_result jsonb;
 v_rows jsonb;v_queue jsonb;v_id uuid;v_count integer;v_status text;v_paid text;
BEGIN
 SELECT user_id INTO v_actor FROM public.admin_users
 WHERE role='super_admin' AND is_active=true
  AND account_status='active' AND must_change_password=false LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'No active super admin test identity';END IF;
 PERFORM set_config('request.jwt.claim.sub',v_actor::text,true);
 INSERT INTO public.events(id,name,slug,event_date,status,registration_enabled,
   waitlist_enabled,registration_fee_coins)
 VALUES(v_event,'V48 ROLLBACK TEST','v48-rollback-'||replace(v_event::text,'-',''),
   current_date,'open',true,true,20000);
 INSERT INTO public.event_rounds(id,event_id,round_number,start_time,capacity,status)
 VALUES(v_round,v_event,1,now()+interval '7 days',3,'open');
 INSERT INTO public.event_slots(id,round_id,position,category,status) VALUES
 (v_public,v_round,1,'public','available'),
 (v_sponsor,v_round,2,'sponsor','available'),
 (v_tla,v_round,3,'tla','available');
 INSERT INTO public.registrations(id,event_id,round_id,slot_id,poppo_id,
   participant_name,category,status,payment_status,public_fee_coins_at_registration)
 VALUES(v_old,v_event,v_round,v_public,'899999001','Old Paid','public',
   'confirmed','paid',20000);
 v_result:=public.tla_v471_admin_replace_registration(
   v_old,'New Participant','899999002','V48 test replacement');
 IF (v_result->>'success')::boolean IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'replacement did not report success';END IF;
 v_new:=(v_result->>'registration_id')::uuid;
 SELECT status,payment_status INTO v_status,v_paid FROM public.registrations
 WHERE id=v_new;
 IF v_status<>'confirmed' OR v_paid<>'pending'
 THEN RAISE EXCEPTION 'replacement inherited payment or invalid status';END IF;
 SELECT status,payment_status INTO v_status,v_paid FROM public.registrations
 WHERE id=v_old;
 IF v_status<>'cancelled' OR v_paid<>'paid'
 THEN RAISE EXCEPTION 'historical paid registration was not preserved';END IF;
 v_result:=public.tla_v471_admin_remove_registration(
   v_new,'V48 test removing participant');
 IF (v_result->>'released_category')<>'public'
 THEN RAISE EXCEPTION 'released category mismatch';END IF;
 SELECT count(*) INTO v_count FROM public.registrations
 WHERE slot_id=v_public AND status IN ('pending','confirmed');
 IF v_count<>0 THEN RAISE EXCEPTION 'removed participant still occupies slot';END IF;
 v_wait_public:=public.tla_v471_waitlist_join(
   v_event,'Public Waiting','899999003',v_round,'public',true,false);
 v_wait_tla:=public.tla_v471_waitlist_join(
   v_event,'TLA Waiting','899999004',v_round,'tla',true,false);
 v_rows:=public.tla_v471_list_waitlist(v_event);
 IF jsonb_array_length(v_rows)<>2
   OR v_rows->0->>'declared_category'<>'tla'
   OR (v_rows->0->>'queue_rank')::integer<>1
   OR (v_rows->0->>'position')::integer<>2
 THEN RAISE EXCEPTION 'priority queue does not preserve original sequence';END IF;
 v_result:=public.tla_v471_admin_promote_waitlist(
   (v_wait_tla->>'waitlist_id')::uuid,v_round,'sponsor','V48 admin override of category');
 v_id:=(v_result->>'registration_id')::uuid;
 SELECT category,status INTO v_status,v_paid FROM public.registrations WHERE id=v_id;
 IF v_status<>'sponsor' OR v_paid<>'confirmed'
 THEN RAISE EXCEPTION 'promotion did not allocate requested category';END IF;
 SELECT status INTO v_status FROM public.event_waitlist
 WHERE id=(v_wait_tla->>'waitlist_id')::uuid;
 IF v_status<>'promoted' THEN RAISE EXCEPTION 'waitlist entry was not promoted';END IF;
 v_rows:=public.tla_v471_list_waitlist(v_event);
 IF jsonb_array_length(v_rows)<>1 OR v_rows->0->>'declared_category'<>'public'
   OR (v_rows->0->>'queue_rank')::integer<>1
 THEN RAISE EXCEPTION 'queue did not re-rank after promotion';END IF;
 -- No overbooking or duplicate promotion.
 BEGIN
   PERFORM public.tla_v471_admin_promote_waitlist(
     (v_wait_tla->>'waitlist_id')::uuid,v_round,'sponsor',
     'V48 duplicate promotion rejection');
   RAISE EXCEPTION 'DUPLICATE_PROMOTION_ACCEPTED';
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM='DUPLICATE_PROMOTION_ACCEPTED' THEN RAISE;END IF;
 END;
 -- Test denial without using a real participant or real user session.
 PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 BEGIN
   PERFORM public.tla_v471_admin_remove_registration(v_id,'V48 anonymous actor denial');
   RAISE EXCEPTION 'UNAUTHORIZED_MUTATION_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('request.jwt.claim.sub',v_actor::text,true);
 SELECT count(*) INTO v_count FROM public.audit_logs
 WHERE event_id=v_event AND action IN (
   'registration_removed_by_admin','registration_replaced_by_admin',
   'waitlist_promoted_to_registration');
 IF v_count<>3 THEN RAISE EXCEPTION 'missing transaction audit logs';END IF;
END $$;
ROLLBACK;
SELECT 'PASS: rollback-backed administrative and queue regression' AS result;
