-- V4.8.1 rollback-only integration test. No production participant changes survive.
BEGIN;
DO $test$
DECLARE
 v_actor uuid;v_event uuid:=gen_random_uuid();v_round uuid:=gen_random_uuid();
 v_public1 uuid:=gen_random_uuid();v_public2 uuid:=gen_random_uuid();
 v_sponsor1 uuid:=gen_random_uuid();v_sponsor2 uuid:=gen_random_uuid();
 v_tla1 uuid:=gen_random_uuid();v_old uuid:=gen_random_uuid();
 v_new uuid;v_current uuid;v_result jsonb;v_rows jsonb;
 v_category text;v_status text;v_payment text;v_count integer;v_start timestamptz;
 v_before timestamptz;v_after timestamptz;v_release integer;
BEGIN
 SELECT user_id INTO v_actor FROM public.admin_users
  WHERE role='super_admin' AND is_active=true
  AND account_status='active' AND must_change_password=false LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'Missing super admin fixture';END IF;
 PERFORM set_config('request.jwt.claim.sub',v_actor::text,true);
 INSERT INTO public.events(id,name,slug,event_date,status,
   registration_enabled,waitlist_enabled,registration_fee_coins)
 VALUES(v_event,'V481 ROLLBACK TEST','v481-test-'||replace(v_event::text,'-',''),
   date '2026-12-15','open',true,true,20000);
 INSERT INTO public.event_rounds(id,event_id,round_number,start_time,capacity,status)
 VALUES(v_round,v_event,1,timestamptz '2026-12-15 22:00:00+00',5,'open');
 INSERT INTO public.event_slots(id,round_id,position,category,status) VALUES
 (v_public1,v_round,1,'public','available'),
 (v_public2,v_round,2,'public','available'),
 (v_sponsor1,v_round,3,'sponsor','available'),
 (v_sponsor2,v_round,4,'sponsor','available'),
 (v_tla1,v_round,5,'tla','available');
 INSERT INTO public.registrations(id,event_id,round_id,slot_id,poppo_id,
   participant_name,category,status,payment_status,public_fee_coins_at_registration)
 VALUES(v_old,v_event,v_round,v_public1,'899990001','Paid Old Participant',
   'public','confirmed','paid',20000);
 -- Only one participant should appear in the admin roster.
 v_rows:=public.tla_admin_list_registrations(v_event);
 IF jsonb_array_length(v_rows)<>1 THEN RAISE EXCEPTION 'Incorrect initial participant count';END IF;
 -- Cross-category change: public PAID -> sponsor (no inherited payment).
 v_result:=public.tla_v481_admin_replace_registration(
   v_old,'New Sponsor','899990002','sponsor');
 v_new:=(v_result->>'registration_id')::uuid;
 SELECT category,status,payment_status INTO v_category,v_status,v_payment
 FROM public.registrations WHERE id=v_new;
 IF v_category<>'sponsor' OR v_status<>'confirmed' OR v_payment IS NOT NULL
 THEN RAISE EXCEPTION 'Replacement category or payment error';END IF;
 SELECT status,payment_status INTO v_status,v_payment
 FROM public.registrations WHERE id=v_old;
 IF v_status<>'cancelled' OR v_payment<>'paid'
 THEN RAISE EXCEPTION 'Historical paid participant changed';END IF;
 v_rows:=public.tla_admin_list_registrations(v_event);
 IF jsonb_array_length(v_rows)<>1 OR v_rows->0->>'poppo_id'<>'899990002'
 THEN RAISE EXCEPTION 'Cancelled participant still visible/counted';END IF;
 -- Cross-category replacement again: sponsor -> public incurs PENDING.
 v_result:=public.tla_v481_admin_replace_registration(
   v_new,'New Public','899990003','public');
 v_current:=(v_result->>'registration_id')::uuid;
 IF v_result->>'payment_status'<>'pending'
 THEN RAISE EXCEPTION 'New public payment not pending';END IF;
 v_rows:=public.tla_admin_list_registrations(v_event);
 IF jsonb_array_length(v_rows)<>1 OR v_rows->0->>'poppo_id'<>'899990003'
 THEN RAISE EXCEPTION 'Second replaced participant still visible';END IF;
 -- Delete active participant and confirm zero counted, preserving history.
 v_result:=public.tla_v481_admin_remove_registration(v_current);
 IF (v_result->>'success')::boolean IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Removal rejected';END IF;
 v_rows:=public.tla_admin_list_registrations(v_event);
 IF jsonb_array_length(v_rows)<>0 THEN RAISE EXCEPTION 'Removed participant still counted';END IF;
 -- Promotion to public, independently of declared category.
 v_result:=public.tla_v471_waitlist_join(
   v_event,'TLA Waiter','899990004',v_round,'tla',true,false);
 v_result:=public.tla_v471_admin_promote_waitlist(
   (v_result->>'waitlist_id')::uuid,v_round,'public',
   'Admin assignment for integration regression');
 v_current:=(v_result->>'registration_id')::uuid;
 SELECT payment_status INTO v_payment FROM public.registrations WHERE id=v_current;
 IF v_payment<>'pending' THEN RAISE EXCEPTION 'Promotion public payment not pending';END IF;
 -- Date shift preserves São Paulo local time and moves an active registration.
 SELECT start_time INTO v_before FROM public.event_rounds WHERE id=v_round;
 v_result:=public.tla_v481_update_event_details(
   v_event,date '2026-12-18','V481 Rescheduled Event',
   'Testing event edit','TLA Host','70007','Prizes',
   'Sponsor Name','Event rules','https://wa.me/5511999999999',20000);
 SELECT start_time INTO v_after FROM public.event_rounds WHERE id=v_round;
 IF v_after IS DISTINCT FROM (v_before+interval '3 days')
 THEN RAISE EXCEPTION 'Round date not shifted correctly';END IF;
 IF (SELECT event_date FROM public.events WHERE id=v_event)<>date '2026-12-18'
 THEN RAISE EXCEPTION 'Event date failed';END IF;
 IF (v_result->>'affected_registrations')::integer<>1
 THEN RAISE EXCEPTION 'Reschedule audit participant count failed';END IF;
 -- Release all remaining unoccupied Sponsor/TLA slots atomically.
 v_result:=public.tla_v481_release_all_groups(v_event);
 v_release:=(v_result->>'released')::integer;
 IF v_release<>3 THEN RAISE EXCEPTION 'Expected 3 free reserved slots, got %',v_release;END IF;
 SELECT count(*) INTO v_count FROM public.event_slots
 WHERE round_id=v_round AND category IN ('sponsor','tla') AND status='available';
 IF v_count<>0 THEN RAISE EXCEPTION 'Reserved slots were not converted';END IF;
 -- Reject unauthorized access even with a syntactically valid JWT subject.
 PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 BEGIN
  PERFORM public.tla_v481_admin_remove_registration(v_current);
  RAISE EXCEPTION 'UNAUTHORIZED_MUTATION_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('request.jwt.claim.sub',v_actor::text,true);
 SELECT count(*) INTO v_count FROM public.audit_logs
 WHERE event_id=v_event AND action IN (
   'registration_replaced_by_admin','registration_removed_by_admin',
   'event_date_rescheduled','all_groups_free_slots_released');
 IF v_count<>5 THEN RAISE EXCEPTION 'Missing audit actions: %',v_count;END IF;
END $test$;
ROLLBACK;
SELECT 'PASS: v481 replacement/category, active counts, payment, bulk release, date shift, auth/audit (rolled back)' AS result;
