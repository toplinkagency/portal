-- Transactional tests with fixture claims, not live Supabase Auth. Roll back all changes.
begin;
set local role authenticated;
do $$
declare
 s jsonb; m uuid; c uuid; b uuid; v bigint; sid text; aid text;
begin
 -- all these accounts/sessions must be denied before reading or mutating.
 for aid,sid in select * from (values
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000005'),
 ('00000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000006'),
 ('00000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000007')
 ) x(a,s) loop
   perform set_config('request.jwt.claim.sub',aid,true);
   perform set_config('request.jwt.claim.sid',sid,true);
   begin perform public.tla_finance_catalog('read');raise exception 'Denied session read';exception when insufficient_privilege then null;end;
   begin perform public.tla_finance_catalog('add','methods',null,null,'{"name":"Forbidden","type":"money"}');raise exception 'Denied session write';exception when insufficient_privilege then null;end;
 end loop;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 s:=public.tla_finance_catalog('read');
 if jsonb_array_length(s->'methods')<>7 or jsonb_array_length(s->'categories')<>9 then raise exception 'Seed read';end if;
 begin perform public.tla_finance_catalog('add','methods',null,null,'{"name":" pix ","type":"money"}');raise exception 'Duplicate accepted';exception when unique_violation then null;end;
 s:=public.tla_finance_catalog('add','methods',null,null,'{"name":"Cartao Demo","type":"money"}');
 select (x->>'id')::uuid,(x->>'version')::bigint into m,v from jsonb_array_elements(s->'methods') x where x->>'name'='Cartao Demo';
 if m is null or v<>1 then raise exception 'Method add';end if;
 s:=public.tla_finance_catalog('add','categories',null,null,'{"name":"Operacoes Demo"}');
 select (x->>'id')::uuid into c from jsonb_array_elements(s->'categories') x where x->>'name'='Operacoes Demo';
 s:=public.tla_finance_catalog('add','beneficiaries',null,null,jsonb_build_object('name','Beneficiario Demo','poppo','000123','categoryId',c,'methodId',m));
 select (x->>'id')::uuid into b from jsonb_array_elements(s->'beneficiaries') x where x->>'poppo'='000123';
 if b is null then raise exception 'New references not usable';end if;
 begin perform public.tla_finance_catalog('delete','methods',m,1);raise exception 'Referenced delete accepted';exception when foreign_key_violation then null;end;
 s:=public.tla_finance_catalog('edit','methods',m,1,'{"name":"Cartao Renomeado","type":"money"}');
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000008',true);
 begin perform public.tla_finance_catalog('edit','methods',m,1,'{"name":"Stale","type":"money"}');raise exception 'Stale write accepted';exception when serialization_failure then null;end;
 s:=public.tla_finance_catalog('archive','methods',m,2);
 if not exists(select from jsonb_array_elements(s->'methods') x where x->>'id'=m::text and x->>'active'='false' and x->>'usage'='1') then raise exception 'Archive/reference';end if;
 begin perform public.tla_finance_catalog('add','beneficiaries',null,null,jsonb_build_object('name','Inactive','categoryId',c,'methodId',m));raise exception 'Inactive reference accepted';exception when invalid_parameter_value then null;end;
 s:=public.tla_finance_catalog('restore','methods',m,3);
 if not exists(select from jsonb_array_elements(s->'methods') x where x->>'id'=m::text and x->>'active'='true') then raise exception 'Restore';end if;
 s:=public.tla_finance_catalog('settings',null,null,1,'{"coinsPerUsd":"9900.123456","payableAfterDays":"1","dueAfterDays":"5","reminderLeadDays":"1","reminderTime":"10:00"}');
 if s->'settings'->>'coinsPerUsd'<>'9900.123456' then raise exception 'Decimal precision';end if;
 begin perform public.tla_finance_catalog('settings',null,null,2,'{"coinsPerUsd":"9900","payableAfterDays":"5","dueAfterDays":"1","reminderLeadDays":"1","reminderTime":"10:00"}');raise exception 'Invalid dates accepted';exception when invalid_parameter_value then null;end;
 s:=public.tla_finance_catalog('delete','beneficiaries',b,1);
 s:=public.tla_finance_catalog('delete','methods',m,4);
 s:=public.tla_finance_catalog('delete','categories',c,1);
 if jsonb_array_length(s->'methods')<>7 then raise exception 'Unused delete';end if;
end $$;
reset role;
do $$ begin
 if (select count(*) from tla_finance.audit)<>10 then raise exception 'Audit transaction count: %',(select count(*) from tla_finance.audit);end if;
 if exists(select from tla_finance.audit where actor<>'00000000-0000-0000-0000-000000000001') then raise exception 'Wrong actor';end if;
end $$;
rollback;
