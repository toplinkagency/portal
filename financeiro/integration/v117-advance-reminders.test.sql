-- Isolated synthetic regression for the advance/schedule/reminder contract.
begin;
set local role authenticated;
do $$
declare s jsonb;b uuid;c uuid;m uuid;e uuid;d date:=(now() at time zone 'America/Sao_Paulo')::date;v jsonb;p jsonb;req uuid;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 s:=public.tla_finance_view('workbench',null);
 select (x->>'id')::uuid into m from jsonb_array_elements(s->'methods') x where x->>'type'='coins' and (x->>'active')::boolean limit 1;
 select (x->>'id')::uuid into c from jsonb_array_elements(s->'categories') x where x->>'name'='Eventos';
 s:=public.tla_finance_beneficiary_save(gen_random_uuid(),null,null,jsonb_build_object('name','V117 Fixture','categoryIds',jsonb_build_array(c),'methodIds',jsonb_build_array(m),'methodId',m,'profiles','[]'::jsonb));
 select (x->>'id')::uuid into b from jsonb_array_elements(s->'beneficiaries') x where x->>'name'='V117 Fixture';
 v:=jsonb_build_object('beneficiaryId',b,'categoryId',c,'methodId',m,'currency','COINS','planned','1000000','rate','10000','purpose','V117 Advance','activityDate',d+7);
 s:=public.tla_finance_workbench_mutation('expense','create',gen_random_uuid(),null,null,null,null,v);
 select (x->>'id')::uuid into e from jsonb_array_elements(s->'expenses') x where x->>'purpose'='V117 Advance';
 s:=public.tla_finance_workbench_mutation('expense','schedule',gen_random_uuid(),e,1,null,null,jsonb_build_object('scheduledPaymentDate',d+2));
 p:=public.tla_finance_expense_page('expenses',null,b,'V117 Advance',null,null,40);
 if p->'items'->0->>'scheduledPaymentDate' is distinct from (d+2)::text or jsonb_array_length(p->'items'->0->'payments')<>0 then raise exception 'Schedule was booked as actual';end if;
 v:=jsonb_build_object('methodId',m,'currency','COINS','amount','400000','allocated','400000','rate','10000','paidDate',d-1);
 req:=gen_random_uuid();s:=public.tla_finance_workbench_mutation('expense','pay',req,e,2,null,null,v);
 s:=public.tla_finance_workbench_mutation('expense','pay',req,e,2,null,null,v);
 p:=public.tla_finance_expense_page('expenses',null,b,'V117 Advance',null,null,40);
 if p->'items'->0->>'workState'<>'pending' or (p->'items'->0->>'payableBalance')::numeric<>600000 or jsonb_array_length(p->'items'->0->'payments')<>1 then raise exception 'Advance not independent of assessment/idempotency';end if;
 begin perform public.tla_finance_workbench_mutation('expense','pay',gen_random_uuid(),e,3,null,null,v||jsonb_build_object('paidDate',d+1));raise exception 'Future actual accepted';exception when invalid_parameter_value then null;end;
 begin perform public.tla_finance_workbench_mutation('expense','pay',gen_random_uuid(),e,3,null,null,v||'{"allocated":"700000","amount":"700000"}');raise exception 'Overpayment accepted';exception when invalid_parameter_value then null;end;
 s:=public.tla_finance_workbench_mutation('expense','pay',gen_random_uuid(),e,3,null,null,v||'{"allocated":"600000","amount":"600000"}');
 p:=public.tla_finance_expense_page('expenses',null,b,'V117 Advance',null,null,40);
 if (p->'items'->0->>'payableBalance')::numeric<>0 or p->'items'->0->>'scheduledPaymentDate' is not null or p->'items'->0->>'workState'<>'pending' then raise exception 'Full advance invalid';end if;
 s:=public.tla_finance_workbench_mutation('expense','create',gen_random_uuid(),null,null,null,null,jsonb_build_object('beneficiaryId',b,'categoryId',c,'methodId',m,'currency','COINS','planned','100000','rate','10000','purpose','V117 Pending reminder','activityDate',d-2,'payableDate',d-1,'dueDate',d+7));
 select (x->>'id')::uuid into e from jsonb_array_elements(s->'expenses') x where x->>'purpose'='V117 Pending reminder';
 s:=public.tla_finance_workbench_mutation('expense','evaluate',gen_random_uuid(),e,1,null,null,'{"workState":"fulfilled"}');
 s:=public.tla_finance_reminders('read',null);
 select (x->>'id')::uuid into req from jsonb_array_elements(s->'items') x where x->>'expenseId'=e::text and x->>'kind'='payment_pending';
 if req is null then raise exception 'Pending reminder missing';end if;
 s:=public.tla_finance_reminders('ack',req);
 if not exists(select from jsonb_array_elements(s->'items') x where x->>'id'=req::text and x->>'acknowledgedAt' is not null) then raise exception 'Acknowledged pending obligation hidden';end if;
end $$;
rollback;
