-- Fixed-clock business rules; real RPC uses database time, never browser time.
begin;
set local role authenticated;
do $$ declare s jsonb;b uuid;c uuid;m uuid;e uuid;v jsonb;begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 s:=public.tla_finance_catalog('read');
 select (x->>'id')::uuid into m from jsonb_array_elements(s->'methods') x where x->>'name'='Moedas Poppo';
 select (x->>'id')::uuid into c from jsonb_array_elements(s->'categories') x where x->>'name'='Eventos';
 s:=public.tla_finance_catalog('add','beneficiaries',null,null,jsonb_build_object('name','Demo Reminder','categoryId',c,'methodId',m));
 select (x->>'id')::uuid into b from jsonb_array_elements(s->'beneficiaries') x where x->>'name'='Demo Reminder';
 v:=jsonb_build_object('beneficiaryId',b,'categoryId',c,'methodId',m,'currency','COINS','planned','400000','purpose','Demo','activityDate','2026-12-09');
 s:=public.tla_finance_expense('create',gen_random_uuid(),null,null,v);
 select (x->>'id')::uuid into e from jsonb_array_elements(s->'expenses') x where x->>'purpose'='Demo';
 s:=public.tla_finance_expense('evaluate',gen_random_uuid(),e,1,'{"workState":"fulfilled"}');
 s:=public.tla_finance_expense('create',gen_random_uuid(),null,null,v||'{"purpose":"Future","activityDate":"2026-12-13"}');
 s:=public.tla_finance_expense('create',gen_random_uuid(),null,null,v||'{"purpose":"Assessment","planned":null}');
 perform public.tla_finance_reminders('read');
end $$;
reset role;
do $$ declare e uuid;a uuid;f uuid;rid uuid;begin
 select id into e from tla_finance.expenses where purpose='Demo';
 select id into a from tla_finance.expenses where purpose='Assessment';
 select id into f from tla_finance.expenses where purpose='Future';
 if tla_finance.next_rollover('2026-12-13 15:59:00+00')<>timestamp '2026-12-13 13:00:00' then raise exception 'Before Sunday rollover';end if;
 if tla_finance.next_rollover('2026-12-13 16:00:00+00')<>timestamp '2026-12-20 13:00:00' then raise exception 'After Sunday rollover';end if;
 if not exists(select from tla_finance.reminder_candidates('2026-12-12 12:00:00+00') where expense_id=e and kind='rollover') then raise exception 'Rollover alert';end if;
 if exists(select from tla_finance.reminder_candidates('2026-12-13 15:59:00+00') where expense_id=f and kind='rollover') then raise exception 'Impossible future rollover alert';end if;
 if exists(select from tla_finance.reminder_candidates('2026-12-12 11:59:00+00') where expense_id=e and kind='rollover') then raise exception 'Before configured reminder time';end if;
 if not exists(select from tla_finance.reminder_candidates('2026-12-13 12:00:00+00') where expense_id=e and kind='payment_due') then raise exception 'Due lead';end if;
 if not exists(select from tla_finance.reminder_candidates('2026-12-15 01:00:00-03') where expense_id=e and kind='overdue') then raise exception 'Overdue';end if;
 if not exists(select from tla_finance.reminder_candidates('2026-12-12 12:00:00+00') where expense_id=a and kind='assessment') then raise exception 'Assessment';end if;
 perform tla_finance.sync_reminders('2026-12-12 12:00:00+00');
 select id into rid from tla_finance.reminders where expense_id=e and kind='rollover';
 update tla_finance.reminders set acknowledged_at=now() where id=rid;
 perform tla_finance.sync_reminders('2026-12-12 13:00:00+00');
 if (select count(*) from tla_finance.reminders where expense_id=e and kind='rollover')<>1 or not exists(select from tla_finance.reminders where id=rid and acknowledged_at is not null) then raise exception 'Acknowledged reminder duplicated';end if;
 if has_function_privilege('anon','public.tla_finance_reminders(text,uuid)','EXECUTE') then raise exception 'Anon exposure';end if;
end $$;
set local role authenticated;
do $$ begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000002',true);
 begin perform public.tla_finance_reminders();raise exception 'Organizer access';exception when insufficient_privilege then null;end;
end $$;
rollback;