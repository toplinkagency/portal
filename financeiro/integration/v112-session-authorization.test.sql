begin;
set local role authenticated;
do $$
declare s jsonb;b uuid;c uuid;m uuid;p jsonb;v jsonb;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 s:=public.tla_finance_view('workbench',null);
 select (x->>'id')::uuid into m from jsonb_array_elements(s->'methods') x where x->>'name'='PIX';
 select (x->>'id')::uuid into c from jsonb_array_elements(s->'categories') x where x->>'name'='Eventos';
 p:=jsonb_build_object('identifierType','Email','identifier','session@example.invalid','holder','Fixture');
 v:=jsonb_build_object('name','V112 Fixture','categoryIds',jsonb_build_array(c),'methodIds',jsonb_build_array(m),'methodId',m,'profiles',jsonb_build_array(jsonb_build_object('action','save','methodId',m,'values',p)));
 s:=public.tla_finance_beneficiary_save(gen_random_uuid(),null,null,v);
 select (x->>'id')::uuid into b from jsonb_array_elements(s->'beneficiaries') x where x->>'name'='V112 Fixture';
 if b is null or (public.tla_finance_profile_read(b,m)->'profile'->>'identifier') is distinct from 'session@example.invalid' then raise exception 'Integrated profile save failed';end if;
 s:=public.tla_finance_workbench_mutation('profile','save',null,b,1,null,m,p||jsonb_build_object('identifier','edited@example.invalid'));
 if (public.tla_finance_profile_read(b,m)->'profile'->>'identifier') is distinct from 'edited@example.invalid' then raise exception 'Standalone profile edit failed';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000002',true);
 begin perform public.tla_finance_workbench_mutation('profile','delete',null,b,2,null,m,'{}');raise exception 'Organizer bypass';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000004',true);
 begin perform public.tla_finance_workbench_mutation('profile','delete',null,b,2,null,m,'{}');raise exception 'Revoked session bypass';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 begin perform public.tla_finance_workbench_mutation('profile','delete',null,b,2,null,m,jsonb_build_object('_proof',gen_random_uuid()));raise exception 'Forged proof accepted';exception when raise_exception then if sqlerrm<>'FINANCE_CONFIRMATION_REQUIRED' then raise;end if;end;
 s:=public.tla_finance_workbench_mutation('profile','delete',null,b,2,null,m,'{}');
 if public.tla_finance_profile_read(b,m)->'profile'<>'null'::jsonb then raise exception 'Profile not deleted';end if;
end $$;
reset role;
do $$ begin
 if not exists(select from tla_finance.audit where action='session_authorized' and after_state->>'operation'='beneficiary:save') then raise exception 'Session authorization audit missing';end if;
 if has_function_privilege('authenticated','tla_finance.consume_confirmation(uuid,text,uuid,jsonb)','execute') then raise exception 'Private gate exposed';end if;
end $$;
rollback;
