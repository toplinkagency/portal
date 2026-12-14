-- Rollback-only fixture; new sales must work with and without FX.
begin;
set local role authenticated;
do $$
declare d jsonb;t jsonb;c jsonb;m uuid;v jsonb;s jsonb;r jsonb;req uuid:=gen_random_uuid();known uuid:=gen_random_uuid();day text;q jsonb;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 d:=public.tla_finance_commercial('read','{}');
 select x into t from jsonb_array_elements(d->'tables') x where x->>'name'='Tabela normal';
 select x into c from jsonb_array_elements(d->'costs') x limit 1;
 s:=public.tla_finance_view('workbench',null);
 select (x->>'id')::uuid into m from jsonb_array_elements(s->'methods') x where x->>'detailKind'='mbway' and (x->>'active')::boolean limit 1;
 day:=d->>'now';v:=jsonb_build_object('id',req,'poppoId','0000123','saleAt',day,'tableId',t->>'id','tableVersion',t->>'version','costId',c->>'id','coins','500000','price','52.00','fee','0','usdEur',null,'methodId',m,'custom',false);
 r:=public.tla_finance_commercial('sale_create',v);
 if r->>'usd_eur' is not null or r->>'cost_eur' is not null or r->>'profit_eur' is not null or r->>'income_id' is not null then raise exception 'Missing FX must remain unknown';end if;
 if public.tla_finance_commercial('sale_read',jsonb_build_object('id',req))->>'poppo_id'<>'0000123' then raise exception 'Pending receipt unavailable';end if;
 if public.tla_finance_commercial('sale_create',v)->>'id'<>req::text then raise exception 'Pending retry failed';end if;
 d:=public.tla_finance_commercial('read','{}');if jsonb_array_length(d->'sales')<>1 or d->>'lastMethod'<>m::text then raise exception 'Pending sale missing from history';end if;
 d:=public.tla_finance_commercial('annual',jsonb_build_object('year',left(day,4)));
 if not exists(select from jsonb_array_elements(d->'months') x where x->>'month'=left(day,7) and (x->>'pending_fx')::int=1 and (x->>'revenue')::numeric=52) then raise exception 'Pending annual report wrong';end if;
 q:=jsonb_build_object('id',req,'usdEur','0.85','fxSource','reference','fxDate',left(day,10));
 r:=public.tla_finance_commercial('sale_reconcile',q);
 if (r->>'cost_eur')::numeric<>42.93 or (r->>'profit_eur')::numeric<>9.07 or r->>'income_id' is null then raise exception 'Reconciliation arithmetic wrong';end if;
 if public.tla_finance_commercial('sale_reconcile',q)->>'income_id'<>r->>'income_id' then raise exception 'Duplicate ledger';end if;
 r:=public.tla_finance_commercial('sale_create',v||jsonb_build_object('id',known,'usdEur','0.85','fxSource','reference','fxDate',left(day,10)));
 if r->>'fx_source'<>'reference' or r->>'income_id' is null then raise exception 'Automatic quote not saved';end if;
 d:=public.tla_finance_commercial('read','{}');if d->'lastQuote'->>'rate' is null then raise exception 'Quote fallback missing';end if;
 perform public.tla_finance_commercial('fx_settings',jsonb_build_object('rate','0.84','effectiveDate',left(day,10),'version',d->'preferences'->>'version'));
 r:=public.tla_finance_commercial('sale_create',v||jsonb_build_object('id',gen_random_uuid()));
 if r->>'fx_source'<>'fixed' or (r->>'usd_eur')::numeric<>0.84 then raise exception 'Fixed rate fallback failed';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000002',true);
 begin perform public.tla_finance_commercial('sale_reconcile',q);raise exception 'Organizer reconcile accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from tla_finance.coin_sales)<>3 or (select count(*) from tla_finance.income_receipts r join tla_finance.coin_sales s on s.receipt_id=r.id)<>3 then raise exception 'Ledger reconciliation duplicated';end if;
end $$;
rollback;
