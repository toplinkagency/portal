begin;
-- Seed 10,000 synthetic rows directly, not through the whole-snapshot mutation endpoint.
insert into tla_finance.expenses(beneficiary_id,category_id,method_id,beneficiary_name,category_name,method_name,purpose,activity_date,payable_date,due_date,currency,units_per_usd,planned,created_by)
select b.id,b.category_id,b.method_id,b.name,c.name,m.name,'Load Demo '||n, date '2026-10-01'+(n%31),date '2026-10-02'+(n%31),date '2026-10-06'+(n%31),'USD',1,50,'00000000-0000-0000-0000-000000000001'
from generate_series(1,10000) n cross join tla_finance.beneficiaries b join tla_finance.categories c on c.id=b.category_id join tla_finance.methods m on m.id=b.method_id where b.name='Concurrency Demo';
analyze tla_finance.expenses;
set local role authenticated;
do $$
declare first_page jsonb;next_page jsonb;v_cursor jsonb;v_time timestamptz:=clock_timestamp();
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 first_page:=public.tla_finance_expense_page('expenses','2026-10-01',null,'Load Demo',null,null,40);
 if jsonb_array_length(first_page->'items')<>40 or first_page->'next'='null'::jsonb then raise exception 'First page';end if;
 v_cursor:=first_page->'next';
 next_page:=public.tla_finance_expense_page('expenses','2026-10-01',null,'Load Demo',(v_cursor->>'date')::date,(v_cursor->>'id')::uuid,40);
 if jsonb_array_length(next_page->'items')<>40 or exists(select from jsonb_array_elements(first_page->'items') a join jsonb_array_elements(next_page->'items') b on a->>'id'=b->>'id') then raise exception 'Cursor overlap';end if;
 if jsonb_array_length(public.tla_finance_expense_page('expenses','2026-09-01',null,'Load Demo',null,null,40)->'items')<>0 then raise exception 'Month filter';end if;
 begin perform public.tla_finance_expense_page('expenses',null,null,'',null,null,101);raise exception 'Unbounded page allowed';exception when invalid_parameter_value then null;end;
 raise notice 'Two 40-row pages from 10,000 fixture rows: % ms',extract(epoch from clock_timestamp()-v_time)*1000;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000002',true);
 begin perform public.tla_finance_expense_page('expenses');raise exception 'Organizer page access';exception when insufficient_privilege then null;end;
end $$;
rollback;