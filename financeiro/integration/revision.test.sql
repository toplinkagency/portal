begin;
set local role authenticated;
do $$
declare s jsonb;v text;w text;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 s:=public.tla_finance_catalog('read');
 v:=public.tla_finance_revision();
 if v is null or length(v)<>32 or s->>'revision' is distinct from v then raise exception 'Revision mismatch';end if;
 perform public.tla_finance_reminders('read');
 if public.tla_finance_revision() is distinct from v then raise exception 'Read invalidated finance revision';end if;
 s:=public.tla_finance_catalog('add','categories',null,null,'{"name":"Revision Demo"}');
 w:=public.tla_finance_revision();
 if w is not distinct from v or s->>'revision' is distinct from w then raise exception 'Mutation revision mismatch';end if;
 perform set_config('finance.test.revision',w,true);
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000002',true);
 begin perform public.tla_finance_revision();raise exception 'Organizer revision access';exception when insufficient_privilege then null;end;
end $$;
reset role;
update public.events set name=name||' revision test' where id='20000000-0000-0000-0000-000000000001';
do $$ begin
 if tla_finance.revision_token() is not distinct from current_setting('finance.test.revision') then raise exception 'Operational event change not detected';end if;
 if has_function_privilege('anon','public.tla_finance_revision()','EXECUTE') then raise exception 'Anonymous revision access';end if;
end $$;
rollback;