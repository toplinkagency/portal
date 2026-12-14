-- Synthetic data only. Test the actual authorization, price snapshot, idempotency and ledger linkage.
begin;
set local role authenticated;
do $$
declare d jsonb;t jsonb;c jsonb;m uuid;v jsonb;s jsonb;r jsonb;req uuid:=gen_random_uuid();day text;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000001',true);
 d:=public.tla_finance_commercial('read','{}');
 if jsonb_array_length(d->'tables')<>2 or jsonb_array_length(d->'costs')<>1 then raise exception 'Missing seeded catalog';end if;
 select x into t from jsonb_array_elements(d->'tables') x where x->>'name'='Tabela normal';
 select x into c from jsonb_array_elements(d->'costs') x limit 1;
 if (c->>'coins')::bigint<>9900000 or (c->>'usd_amount')::numeric<>1000 then raise exception 'Wrong acquisition cost';end if;
 s:=public.tla_finance_view('workbench',null);
 select (x->>'id')::uuid into m from jsonb_array_elements(s->'methods') x where x->>'detailKind'='mbway' and (x->>'active')::boolean limit 1;
 if m is null then raise exception 'Missing EUR method';end if;
 day:=d->>'now';v:=jsonb_build_object('id',req,'poppoId','0000123','customerName','Fixture','saleAt',day,'tableId',t->>'id','tableVersion',t->>'version','costId',c->>'id','coins','500000','price','52.00','fee','1.00','usdEur','0.85','methodId',m,'custom',false);
 r:=public.tla_finance_commercial('sale_create',v);
 if (r->>'cost_eur')::numeric<>42.93 or (r->>'profit_eur')::numeric<>8.07 then raise exception 'Coin sale monetary arithmetic';end if;
 if public.tla_finance_commercial('sale_create',v)->>'id'<>r->>'id' then raise exception 'Idempotency';end if;
 begin perform public.tla_finance_commercial('sale_create',v||'{"price":"51"}');raise exception 'Changed retry accepted';exception when invalid_parameter_value then null;end;
 begin perform public.tla_finance_commercial('sale_create',v||jsonb_build_object('id',gen_random_uuid(),'poppoId',''));raise exception 'Empty ID accepted';exception when invalid_parameter_value then null;end;
 perform public.tla_finance_commercial('field_save','{"kind":"purpose","value":"Instagram"}');
 perform public.tla_finance_commercial('field_save','{"kind":"purpose","value":"instagram"}');
 if jsonb_array_length(public.tla_finance_commercial('fields','{}'))<>1 then raise exception 'Reusable duplicate accepted';end if;
 perform public.tla_finance_commercial('import',jsonb_build_object('id',gen_random_uuid(),'month','2025-11-01','source','xlsx','rows',jsonb_build_array(jsonb_build_object('quantity',2,'coins',500000,'price','52','profit','6.27'))));
 if coalesce(public.tla_finance_commercial('read','{"month":"2025-11-01"}')->'historical','null'::jsonb)='null'::jsonb then raise exception 'Historical import missing';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 perform set_config('request.jwt.claim.sid','10000000-0000-0000-0000-000000000002',true);
 begin perform public.tla_finance_commercial('read','{}');raise exception 'Organizer data exposure';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from tla_finance.coin_sales)<>1 or (select count(*) from tla_finance.income_receipts r join tla_finance.coin_sales s on s.receipt_id=r.id where r.amount=51 and r.allocated=52)<>1 then raise exception 'Ledger duplication or fee mismatch';end if;
 if exists(select from tla_finance.coin_sales s join tla_finance.income_entries e on e.id=s.income_id where e.amount<>s.price_eur) then raise exception 'Ledger price mismatch';end if;
 update tla_finance.income_receipts r set reversed_at=clock_timestamp(),reversed_by='00000000-0000-0000-0000-000000000001',reversal_reason='Synthetic reversal' where exists(select from tla_finance.coin_sales s where s.receipt_id=r.id);
 if exists(select from tla_finance.coin_sales s join tla_finance.income_entries e on e.id=s.income_id where e.cancelled_at is null) then raise exception 'Linked reversal did not close income';end if;
 if has_function_privilege('anon','public.tla_finance_commercial(text,jsonb)','EXECUTE') or has_table_privilege('authenticated','tla_finance.coin_sales','SELECT') then raise exception 'Commercial ACL exposure';end if;
end $$;
rollback;
