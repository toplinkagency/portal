-- Regression: the selected due period, not the current payable day, controls the assessed list.
begin;
set local role authenticated;
do $$
declare s jsonb;b uuid;c uuid;m uuid;e uuid;pending_id uuid;cancel_id uuid;d date:=(now() at time zone 'America/Sao_Paulo')::date;v jsonb;l jsonb;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 s:=public.tla_finance_view('workbench',null);
 select (x->>'id')::uuid into m from jsonb_array_elements(s->'methods') x where x->>'detailKind'='pix' and (x->>'active')::boolean limit 1;
 select (x->>'id')::uuid into c from jsonb_array_elements(s->'categories') x where x->>'name'='Eventos';
 s:=public.tla_finance_beneficiary_save(gen_random_uuid(),null,null,jsonb_build_object('name','V119 Fixture','categoryIds',jsonb_build_array(c),'methodIds',jsonb_build_array(m),'methodId',m,'profiles','[]'::jsonb));
 select (x->>'id')::uuid into b from jsonb_array_elements(s->'beneficiaries') x where x->>'name'='V119 Fixture';
 v:=jsonb_build_object('beneficiaryId',b,'categoryId',c,'methodId',m,'currency','USD','planned','50','rate','1','purpose','V119 Future','activityDate',d,'payableDate',d+1,'dueDate',d+5);
 s:=public.tla_finance_workbench_mutation('expense','create',gen_random_uuid(),null,null,null,null,v);
 select (x->>'id')::uuid into e from jsonb_array_elements(s->'expenses') x where x->>'purpose'='V119 Future';
 s:=public.tla_finance_workbench_mutation('expense','evaluate',gen_random_uuid(),e,1,null,null,'{"workState":"fulfilled"}');
 l:=public.tla_finance_payment_list_v119(m,d+7,null,false);
 if not exists(select from jsonb_array_elements(l->'rows') x where x->>'id'=e::text and (x->>'balance')::numeric=50 and (x->>'advance')::boolean and x->'identifier'='null'::jsonb) then raise exception 'V119 future assessed obligation not present';end if;
 if exists(select from jsonb_array_elements(public.tla_finance_payment_list_v119(m,d,null,false)->'rows') x where x->>'id'=e::text) then raise exception 'V119 outside range';end if;
 if exists(select from jsonb_array_elements(public.tla_finance_payment_list(m,d+7)->'rows') x where x->>'id'=e::text) then raise exception 'Legacy strict export changed';end if;
 s:=public.tla_finance_workbench_mutation('expense','create',gen_random_uuid(),null,null,null,null,v||'{"purpose":"V119 Unassessed"}');
 select (x->>'id')::uuid into pending_id from jsonb_array_elements(s->'expenses') x where x->>'purpose'='V119 Unassessed';
 if exists(select from jsonb_array_elements(public.tla_finance_payment_list_v119(m,d+7,null,false)->'rows') x where x->>'id'=pending_id::text) then raise exception 'V119 unassessed opt-in ignored';end if;
 if not exists(select from jsonb_array_elements(public.tla_finance_payment_list_v119(m,null,null,true)->'rows') x where x->>'id'=pending_id::text and (x->>'balance')::numeric=50 and x->>'workState'='pending') then raise exception 'V119 unassessed balance missing';end if;
 s:=public.tla_finance_workbench_mutation('expense','pay',gen_random_uuid(),e,2,null,null,jsonb_build_object('methodId',m,'currency','BRL','amount','104','allocated','20','rate','5.2','paidDate',d,'fxSource','BCB PTAX venda','fxQuoteDate',d));
 if not exists(select from jsonb_array_elements(public.tla_finance_payment_list_v119(m,null,null,false)->'rows') x where x->>'id'=e::text and (x->>'balance')::numeric=30) then raise exception 'V119 partial balance';end if;
 s:=public.tla_finance_workbench_mutation('expense','pay',gen_random_uuid(),e,3,null,null,jsonb_build_object('methodId',m,'currency','BRL','amount','156','allocated','30','rate','5.2','paidDate',d,'fxSource','BCB PTAX venda','fxQuoteDate',d));
 if exists(select from jsonb_array_elements(public.tla_finance_payment_list_v119(m,null,null,true)->'rows') x where x->>'id'=e::text) then raise exception 'V119 fully paid exported';end if;
 s:=public.tla_finance_workbench_mutation('expense','create',gen_random_uuid(),null,null,null,null,v||'{"purpose":"V119 Cancel"}');
 select (x->>'id')::uuid into cancel_id from jsonb_array_elements(s->'expenses') x where x->>'purpose'='V119 Cancel';
 s:=public.tla_finance_workbench_mutation('expense','evaluate',gen_random_uuid(),cancel_id,1,null,null,'{"workState":"no_payment","reason":"Cancelado · Erro"}');
 if exists(select from jsonb_array_elements(public.tla_finance_payment_list_v119(m,null,null,true)->'rows') x where x->>'id'=cancel_id::text) then raise exception 'V119 cancelled exported';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000002',true);
 begin perform public.tla_finance_payment_list_v119(m,null,null,true);raise exception 'V119 organizer access';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if has_function_privilege('anon','public.tla_finance_payment_list_v119(uuid,date,date,boolean)','EXECUTE') or has_function_privilege('service_role','public.tla_finance_payment_list_v119(uuid,date,date,boolean)','EXECUTE') then raise exception 'V119 RPC exposure';end if;
end $$;
rollback;
