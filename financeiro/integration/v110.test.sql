-- Rehearsal after V1.0 scoped gateway; use only synthetic database.
begin;
do $$ begin
 if exists(select from tla_finance.beneficiaries b where not exists(select from tla_finance.beneficiary_methods m where m.beneficiary_id=b.id and m.method_id=b.method_id) or not exists(select from tla_finance.beneficiary_categories c where c.beneficiary_id=b.id and c.category_id=b.category_id)) then raise exception 'Primary backfill failed';end if;
 if has_table_privilege('authenticated','tla_finance.beneficiary_methods','SELECT') or has_table_privilege('anon','tla_finance.beneficiary_categories','SELECT') or has_function_privilege('anon','public.tla_finance_beneficiary_save(uuid,uuid,bigint,jsonb)','EXECUTE') then raise exception 'Association exposure';end if;
end $$;
set local role authenticated;
do $$
declare s jsonb;b uuid;c uuid;c2 uuid;m uuid;m2 uuid;req uuid:=gen_random_uuid();d date:=(now() at time zone 'America/Sao_Paulo')::date;e uuid;v jsonb;batch jsonb;row1 jsonb;row2 jsonb;batch_req uuid:=gen_random_uuid();coins_id uuid;pix_id uuid;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 s:=public.tla_finance_view('workbench',null);
 select (x->>'id')::uuid into m from jsonb_array_elements(s->'methods') x where x->>'name'='PIX';
 select (x->>'id')::uuid into m2 from jsonb_array_elements(s->'methods') x where x->>'name'='Moedas Poppo';
 select (x->>'id')::uuid into c from jsonb_array_elements(s->'categories') x where x->>'name'='Eventos';
 select (x->>'id')::uuid into c2 from jsonb_array_elements(s->'categories') x where x->>'id'<>c::text and (x->>'active')::boolean limit 1;
 v:=jsonb_build_object('name','V110 Test','categoryIds',jsonb_build_array(c,c2),'methodIds',jsonb_build_array(m,m2),'methodId',m,'profiles','[]'::jsonb);
 s:=public.tla_finance_beneficiary_save(req,null,null,v);
 select (x->>'id')::uuid into b from jsonb_array_elements(s->'beneficiaries') x where x->>'name'='V110 Test' and jsonb_array_length(x->'methodIds')=2 and jsonb_array_length(x->'categoryIds')=2 and x?'createdAt';
 if b is null then raise exception 'Missing association data';end if;
 s:=public.tla_finance_beneficiary_save(req,null,null,v);
 if (select count(*) from jsonb_array_elements(s->'beneficiaries') x where x->>'name'='V110 Test')<>1 then raise exception 'Duplicate request';end if;
 begin perform public.tla_finance_beneficiary_save(gen_random_uuid(),b,0,v);raise exception 'Stale beneficiary write';exception when serialization_failure then null;end;
 begin perform public.tla_finance_beneficiary_save(gen_random_uuid(),b,1,v||jsonb_build_object('profiles',jsonb_build_array(jsonb_build_object('action','save','methodId',m,'values',jsonb_build_object('identifierType','Email','identifier','private@example.invalid','holder','Fixture')))));raise exception 'Profile proof missing';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 -- One atomic batch: same date, same beneficiary, same event, distinct methods.
 row1:=jsonb_build_object('categoryId',c,'methodId',m2,'currency','COINS','planned','500000','purpose','V115 Same Day','eventReference','Auction','activityDate',d-10);
 row2:=row1||jsonb_build_object('methodId',m,'currency','USD','planned','100','rate','1');
 batch:=jsonb_build_object('beneficiaryId',b,'month',to_char(d-10,'YYYY-MM'),'rows',jsonb_build_array(row1,row2));
 s:=public.tla_finance_workbench_mutation('plan','create',batch_req,null,null,null,null,batch);
 s:=public.tla_finance_workbench_mutation('plan','create',batch_req,null,null,null,null,batch);
 if (select count(*) from jsonb_array_elements(s->'expenses') x where x->>'purpose'='V115 Same Day')<>2 then raise exception 'Same-day batch count or idempotency';end if;
 select (x->>'id')::uuid into coins_id from jsonb_array_elements(s->'expenses') x where x->>'purpose'='V115 Same Day' and x->>'methodId'=m2::text and (x->>'planned')::numeric=500000;
 select (x->>'id')::uuid into pix_id from jsonb_array_elements(s->'expenses') x where x->>'purpose'='V115 Same Day' and x->>'methodId'=m::text and (x->>'planned')::numeric=100;
 if coins_id is null or pix_id is null or coins_id=pix_id then raise exception 'Independent entries required';end if;
 s:=public.tla_finance_workbench_mutation('expense','evaluate',gen_random_uuid(),pix_id,1,null,null,'{"workState":"fulfilled"}');
 s:=public.tla_finance_workbench_mutation('expense','pay',gen_random_uuid(),pix_id,2,null,null,jsonb_build_object('methodId',m,'currency','BRL','amount','500','allocated','100','rate','5','paidDate',d,'fxSource','BCB PTAX venda','fxQuoteDate',d));
 if exists(select from jsonb_array_elements(s->'expenses') x where x->>'id'=pix_id::text and (x->>'balance')::numeric>0) or not exists(select from jsonb_array_elements(s->'expenses') x where x->>'id'=coins_id::text and x->>'workState'='pending' and (x->>'planned')::numeric=500000) then raise exception 'Independent evaluation and payment';end if;
 s:=public.tla_finance_workbench_mutation('expense','create',gen_random_uuid(),null,null,null,null,jsonb_build_object('beneficiaryId',b,'categoryId',c,'methodId',m,'currency','USD','planned','50','purpose','V110 Payment','activityDate',d-10));
 select (x->>'id')::uuid into e from jsonb_array_elements(s->'expenses') x where x->>'purpose'='V110 Payment';
 s:=public.tla_finance_workbench_mutation('expense','evaluate',gen_random_uuid(),e,1,null,null,'{"workState":"partial","due":"30","reason":""}');
 if not exists(select from jsonb_array_elements(s->'expenses') x where x->>'id'=e::text and x->>'workState'='partial') then raise exception 'Optional evaluation reason failed';end if;
 s:=public.tla_finance_workbench_mutation('expense','pay',gen_random_uuid(),e,2,null,null,jsonb_build_object('methodId',m,'currency','USD','amount','10','allocated','10','paidDate',d));
 if not exists(select from jsonb_array_elements(s->'expenses') x where x->>'id'=e::text and (x->>'balance')::numeric=20) then raise exception 'Payment without proof failed';end if;
 begin perform public.tla_finance_workbench_mutation('expense','reverse',gen_random_uuid(),e,3,null,null,'{}');raise exception 'Reverse proof missing';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
end $$;
reset role;
do $$ begin
 if not exists(select from tla_finance.requests where action='pay' and payload->>'fxSource'='BCB PTAX venda' and payload?'fxQuoteDate' and payload->>'currency'='BRL') then raise exception 'Missing exchange-rate provenance in audited request';end if;
 if exists(select from tla_finance.requests where action='beneficiary:save' and (payload?'profiles' or payload?'_proof')) then raise exception 'Sensitive request payload retained';end if;
end $$;
rollback;
