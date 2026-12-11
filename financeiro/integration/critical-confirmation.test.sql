begin;
-- The parallel test leaves a synthetic paid expense. Create an independent obligation.
set local role authenticated;
do $$
declare s jsonb;b uuid;c uuid;m uuid;e uuid;v jsonb;env jsonb;attempt uuid;req uuid:=gen_random_uuid();d date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 s:=public.tla_finance_catalog('read');
 select (x->>'id')::uuid into m from jsonb_array_elements(s->'methods') x where x->>'name'='PIX';
 select (x->>'id')::uuid into c from jsonb_array_elements(s->'categories') x where x->>'name'='Eventos';
 s:=public.tla_finance_catalog('add','beneficiaries',null,null,jsonb_build_object('name','Proof Demo','categoryId',c,'methodId',m));
 select (x->>'id')::uuid into b from jsonb_array_elements(s->'beneficiaries') x where x->>'name'='Proof Demo';
 s:=public.tla_finance_expense('create',gen_random_uuid(),null,null,jsonb_build_object('beneficiaryId',b,'categoryId',c,'methodId',m,'currency','USD','planned','50','purpose','Proof Demo','activityDate',d-10));
 select (x->>'id')::uuid into e from jsonb_array_elements(s->'expenses') x where x->>'purpose'='Proof Demo';
 perform public.tla_finance_expense('evaluate',gen_random_uuid(),e,1,'{"workState":"fulfilled"}');
 v:=jsonb_build_object('methodId',m,'currency','USD','amount','30','allocated','30','paidDate',d);
 env:=jsonb_build_object('values',v,'id',e,'expected','2');
 begin perform public.tla_finance_expense('pay',req,e,2,v);raise exception 'No proof accepted';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 attempt:=(public.tla_finance_confirmation_begin('expense:pay',req,env)->>'attempt')::uuid;
 begin perform public.tla_finance_confirmation_issue(attempt,auth.uid());raise exception 'Client could issue proof';exception when insufficient_privilege then null;end;
 begin perform public.tla_finance_expense('pay',req,e,2,v||jsonb_build_object('_proof',attempt));raise exception 'Unverified proof accepted';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 perform set_config('finance.test.attempt',attempt::text,true);perform set_config('finance.test.req',req::text,true);perform set_config('finance.test.expense',e::text,true);perform set_config('finance.test.values',v::text,true);
end $$;
reset role;
set local role service_role;
select public.tla_finance_confirmation_issue(current_setting('finance.test.attempt')::uuid,'00000000-0000-0000-0000-000000000001');
reset role;
set local role authenticated;
do $$
declare proof uuid:=current_setting('finance.test.attempt')::uuid;req uuid:=current_setting('finance.test.req')::uuid;e uuid:=current_setting('finance.test.expense')::uuid;v jsonb:=current_setting('finance.test.values')::jsonb||jsonb_build_object('_proof',proof);s jsonb;
begin
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000008',true);
 begin perform public.tla_finance_expense('pay',req,e,2,v);raise exception 'Cross-session proof accepted';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 begin perform public.tla_finance_expense('pay',req,e,2,v||'{"amount":"31"}');raise exception 'Changed amount accepted';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 begin perform public.tla_finance_expense('pay',req,e,3,v);raise exception 'Changed version accepted';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 s:=public.tla_finance_expense('pay',req,e,2,v);
 if not exists(select from jsonb_array_elements(s->'expenses') x where x->>'id'=e::text and (x->>'balance')::numeric=20) then raise exception 'Payment failed';end if;
 begin perform public.tla_finance_expense('pay',req,e,2,v);raise exception 'Proof replay accepted';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 if has_function_privilege('authenticated','tla_finance.tla_finance_expense(text,uuid,uuid,bigint,jsonb)','EXECUTE') then raise exception 'Private gateway bypass';end if;
end $$;
reset role;
do $$ begin
 if exists(select from tla_finance.requests where payload?'_proof') then raise exception 'Proof stored in request ledger';end if;
 if has_function_privilege('anon','public.tla_finance_confirmation_begin(text,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.tla_finance_confirmation_issue(uuid,uuid)','EXECUTE') then raise exception 'Proof grants';end if;
end $$;
rollback;