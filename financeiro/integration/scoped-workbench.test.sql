begin;
-- Seed old settled history, one cross-month payment and open work. All fixture data.
insert into tla_finance.expenses(beneficiary_id,category_id,method_id,beneficiary_name,category_name,method_name,purpose,activity_date,payable_date,due_date,currency,units_per_usd,planned,due,work_state,evaluation_reason,created_by)
select b.id,b.category_id,b.method_id,b.name,c.name,m.name,'Closed History '||n,date '2025-01-01',date '2025-01-02',date '2025-01-06','USD',1,10,0,'no_payment','Fixture','00000000-0000-0000-0000-000000000001'
from generate_series(1,10000) n cross join tla_finance.beneficiaries b join tla_finance.categories c on c.id=b.category_id join tla_finance.methods m on m.id=b.method_id where b.name='Concurrency Demo';
with e as (
 insert into tla_finance.expenses(beneficiary_id,category_id,method_id,beneficiary_name,category_name,method_name,purpose,activity_date,payable_date,due_date,currency,units_per_usd,planned,due,work_state,created_by)
 select b.id,b.category_id,b.method_id,b.name,c.name,m.name,'Cross Month Demo',date '2025-02-25',date '2025-02-26',date '2025-03-02','USD',1,50,50,'fulfilled','00000000-0000-0000-0000-000000000001'
 from tla_finance.beneficiaries b join tla_finance.categories c on c.id=b.category_id join tla_finance.methods m on m.id=b.method_id where b.name='Concurrency Demo' returning id,method_id,method_name
) insert into tla_finance.payments(expense_id,method_id,method_name,currency,original_amount,units_per_usd,allocated_amount,paid_date,recorded_by)
select id,method_id,method_name,'USD',50,1,50,date '2025-03-01','00000000-0000-0000-0000-000000000001' from e;
analyze tla_finance.expenses;
set local role authenticated;
do $$
declare s jsonb;r jsonb;page jsonb;v_b uuid;v_c uuid;v_m uuid;v_open uuid;v_event uuid;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 begin perform public.tla_finance_catalog('read');raise exception 'Legacy gateway accessible';exception when insufficient_privilege then null;end;
 s:=public.tla_finance_view();
 if jsonb_array_length(s->'expenses')<>0 then raise exception 'Closed history leaked into workbench';end if;
 r:=public.tla_finance_view('report','2025-03-01');
 if jsonb_array_length(r->'expenses')<>1 or r->'expenses'->0->>'purpose'<>'Cross Month Demo' or (r->'expenses'->0->'payments'->0->>'usd')::numeric<>50 then raise exception 'Cross-month cash missing';end if;
 begin perform public.tla_finance_view('report','2025-01-01');raise exception 'Silent truncation';exception when program_limit_exceeded then null;end;
 page:=public.tla_finance_expense_page('expenses','2025-01-01',null,'Closed History',null,null,40);
 if jsonb_array_length(page->'items')<>40 or (page->'totals'->>'count')::int<>10000 or (page->'totals'->>'plannedUsd')::numeric<>100000 then raise exception 'Filtered totals incomplete';end if;
 select (x->>'id')::uuid into v_b from jsonb_array_elements(s->'beneficiaries') x where x->>'name'='Concurrency Demo';
 select (x->>'id')::uuid into v_c from jsonb_array_elements(s->'categories') x where x->>'name'='Eventos';
 select (x->>'id')::uuid into v_m from jsonb_array_elements(s->'methods') x where x->>'name'='PIX';
 s:=public.tla_finance_workbench_mutation('expense','create',gen_random_uuid(),null,null,null,null,jsonb_build_object('beneficiaryId',v_b,'categoryId',v_c,'methodId',v_m,'currency','USD','planned','10','purpose','Open Demo','activityDate',s->>'today'));
 if jsonb_array_length(s->'expenses')<>1 or s->'expenses'->0->>'purpose'<>'Open Demo' then raise exception 'Mutation returned wrong scope';end if;
 v_open:=(s->'expenses'->0->>'id')::uuid;
 begin perform public.tla_finance_workbench_mutation('expense','pay',gen_random_uuid(),v_open,1,null,null,'{}');raise exception 'Confirmation bypass';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 s:=public.tla_finance_workbench_mutation('event','create',gen_random_uuid(),null,null,null,null,'{"name":"Past Demo","activityDate":"2025-02-25","prizeUsd":"0"}');
 v_event:=(s->'financialEvents'->0->>'id')::uuid;
 r:=public.tla_finance_event_expenses(v_event);
 if jsonb_array_length(r)<>1 or r->0->>'purpose'<>'Cross Month Demo' then raise exception 'Past presentation not found';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000002',true);
 begin perform public.tla_finance_view();raise exception 'Organizer view';exception when insufficient_privilege then null;end;
 begin perform public.tla_finance_event_expenses(v_event);raise exception 'Organizer event scope';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.tla_finance_catalog(text,text,uuid,bigint,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.tla_finance_expense(text,uuid,uuid,bigint,jsonb)','EXECUTE') then raise exception 'Legacy gateway grant';end if;
 if has_function_privilege('anon','public.tla_finance_view(text,date)','EXECUTE') or has_function_privilege('anon','public.tla_finance_workbench_mutation(text,text,uuid,uuid,bigint,text,uuid,jsonb)','EXECUTE') then raise exception 'Anonymous exposure';end if;
end $$;
rollback;