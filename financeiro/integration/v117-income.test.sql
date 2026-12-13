-- Synthetic income and event-sponsor regression, including private ACLs and idempotency.
begin;
set local role authenticated;
do $$
declare s jsonb;p uuid;c uuid;m uuid;e uuid;ev uuid;sp uuid;d date:=(now() at time zone 'America/Sao_Paulo')::date;v jsonb;req uuid;r uuid;attempt uuid;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 s:=public.tla_finance_workbench_mutation('income','partner_create',gen_random_uuid(),null,null,null,null,'{"name":"V117 Partner","kind":"sponsor"}');
 select (x->>'id')::uuid into p from jsonb_array_elements(s->'financialPartners') x where x->>'name'='V117 Partner';
 select (x->>'id')::uuid into c from jsonb_array_elements(s->'incomeCategories') x where x->>'name'='Patrocínio';
 select (x->>'id')::uuid into m from jsonb_array_elements(s->'methods') x where x->>'detailKind'='pix';
 if p is null or c is null or m is null then raise exception 'Income catalog missing';end if;
 v:=jsonb_build_object('partnerId',p,'categoryId',c,'methodId',m,'currency','USD','amount','100','rate','1','purpose','V117 Income','activityDate',d,'dueDate',d+3);
 req:=gen_random_uuid();
 s:=public.tla_finance_workbench_mutation('income','create',req,null,null,null,null,v);
 s:=public.tla_finance_workbench_mutation('income','create',req,null,null,null,null,v);
 if (select count(*) from jsonb_array_elements(s->'incomeEntries') x where x->>'purpose'='V117 Income')<>1 then raise exception 'Income creation duplicated';end if;
 select (x->>'id')::uuid into e from jsonb_array_elements(s->'incomeEntries') x where x->>'purpose'='V117 Income';
 v:=jsonb_build_object('methodId',m,'currency','BRL','amount','200','rate','5','allocated','40','date',d);
 begin perform public.tla_finance_workbench_mutation('income','receive',gen_random_uuid(),e,1,null,null,v||jsonb_build_object('date',d+1));raise exception 'Future cash accepted';exception when invalid_parameter_value then null;end;
 begin perform public.tla_finance_workbench_mutation('income','receive',gen_random_uuid(),e,1,null,null,v||'{"allocated":"101"}');raise exception 'Excess allocation accepted';exception when invalid_parameter_value then null;end;
 req:=gen_random_uuid();
 s:=public.tla_finance_workbench_mutation('income','receive',req,e,1,null,null,v);
 s:=public.tla_finance_workbench_mutation('income','receive',req,e,1,null,null,v);
 select x into v from jsonb_array_elements(s->'incomeEntries') x where x->>'id'=e::text;
 if v->>'status'<>'partial' or (v->>'balanceUsd')::numeric<>60 or (v->>'receivedUsd')::numeric<>40 or jsonb_array_length(v->'receipts')<>1 then raise exception 'Partial receipt incorrect';end if;
 r:=(v->'receipts'->0->>'id')::uuid;
 begin perform public.tla_finance_workbench_mutation('income','reverse',gen_random_uuid(),e,2,null,null,jsonb_build_object('receiptId',r,'reason','Test'));raise exception 'Missing proof accepted';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 s:=public.tla_finance_workbench_mutation('event','create',gen_random_uuid(),null,null,null,null,jsonb_build_object('name','V117 Sponsor Event','activityDate',d+7,'prizeCurrency','USD','prizeAmount','200','prizeRate','1'));
 select (x->>'id')::uuid into ev from jsonb_array_elements(s->'financialEvents') x where x->>'name'='V117 Sponsor Event';
 s:=public.tla_finance_workbench_mutation('event','sponsor',gen_random_uuid(),ev,1,null,null,jsonb_build_object('name','V117 Partner','partnerId',p,'promisedUsd','100','cashTargetUsd','50','cashDueDate',d+3));
 select x into v from jsonb_array_elements(s->'financialEvents') x where x->>'id'=ev::text;
 sp:=(v->'sponsors'->0->>'id')::uuid;
 if v->'sponsors'->0->>'partnerId' is distinct from p::text or (v->'sponsors'->0->>'cashTargetUsd')::numeric<>50 then raise exception 'Event cash allocation missing';end if;
 begin perform public.tla_finance_workbench_mutation('income','create',gen_random_uuid(),null,null,null,null,jsonb_build_object('partnerId',p,'categoryId',c,'methodId',m,'eventId',ev,'currency','USD','amount','100','rate','1','purpose','Duplicate sponsorship','activityDate',d,'dueDate',d+3));raise exception 'Duplicate event sponsorship accepted';exception when invalid_parameter_value then null;end;
 v:=jsonb_build_object('kind','received','sponsorId',sp,'methodId',m,'currency','BRL','rate','5','amount','250','allocatedUsd','50','date',d);
 s:=public.tla_finance_workbench_mutation('event','movement',gen_random_uuid(),ev,2,null,null,v);
 select x into v from jsonb_array_elements(s->'financialEvents') x where x->>'id'=ev::text;
 if (v->>'sponsorReceivedUsd')::numeric<>50 then raise exception 'Event receipt incorrect';end if;
 req:=gen_random_uuid();v:=jsonb_build_object('receiptId',r,'reason','Fixture reversal');
 attempt:=(public.tla_finance_confirmation_begin('income:reverse',req,jsonb_build_object('id',e,'expected','2','values',v))->>'attempt')::uuid;
 perform set_config('finance.test.v117attempt',attempt::text,true);perform set_config('finance.test.v117req',req::text,true);perform set_config('finance.test.v117id',e::text,true);perform set_config('finance.test.v117values',v::text,true);
end $$;
reset role;
set local role service_role;
select public.tla_finance_confirmation_issue(current_setting('finance.test.v117attempt')::uuid,'00000000-0000-0000-0000-000000000001');
reset role;
set local role authenticated;
do $$
declare s jsonb;e uuid:=current_setting('finance.test.v117id')::uuid;req uuid:=current_setting('finance.test.v117req')::uuid;v jsonb:=current_setting('finance.test.v117values')::jsonb||jsonb_build_object('_proof',current_setting('finance.test.v117attempt'));item jsonb;
begin
 s:=public.tla_finance_workbench_mutation('income','reverse',req,e,2,null,null,v);
 s:=public.tla_finance_workbench_mutation('income','reverse',req,e,2,null,null,v);
 select x into item from jsonb_array_elements(s->'incomeEntries') x where x->>'id'=e::text;
 if (item->>'receivedUsd')::numeric<>0 or (item->>'balanceUsd')::numeric<>100 or item->'receipts'->0->>'reversedAt' is null then raise exception 'Reversal incorrect';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000002',true);
 begin perform public.tla_finance_workbench_mutation('income','partner_create',gen_random_uuid(),null,null,null,null,'{"name":"Unauthorized","kind":"partner"}');raise exception 'Organizer income mutation accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if exists(select from tla_finance.requests where action like 'income:%' and payload?'_proof') then raise exception 'Proof retained';end if;
 if exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='tla_finance' and c.relkind='r' and not c.relrowsecurity) then raise exception 'Missing RLS';end if;
end $$;
rollback;
