-- V1.1.13 candidate: void/replacement, optimistic concurrency and accounting history.
-- Review in disposable PostgreSQL first. Never apply this draft to hosted production.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
alter table tla_finance.coin_sales
 add column revision bigint not null default 1 check(revision>0),
 add column voided_at timestamptz,
 add column voided_by uuid,
 add column void_reason text,
 add column void_request uuid unique,
 add column replaced_by uuid references tla_finance.coin_sales(id) on delete restrict,
 add constraint finance_coin_void_state check(
  (voided_at is null and voided_by is null and void_reason is null and void_request is null and replaced_by is null)
  or (voided_at is not null and voided_by is not null and void_reason is not null and length(btrim(void_reason)) between 1 and 1000 and void_request is not null)
 ),
 add constraint finance_coin_no_self_replace check(replaced_by is null or replaced_by<>id);

-- All financial mutations use the same transaction advisory lock; no separate cash action.
create function tla_finance.close_coin_sale(p_id uuid,p_revision bigint,p_request uuid,p_reason text,p_replacement uuid)
returns tla_finance.coin_sales language plpgsql volatile set search_path='' as $$
declare old_sale tla_finance.coin_sales%rowtype; closed_sale tla_finance.coin_sales%rowtype; old_income tla_finance.income_entries%rowtype; old_receipt tla_finance.income_receipts%rowtype;
begin
 perform tla_finance.assert_super_admin();
 if p_id is null or p_revision is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 1 and 1000 then raise invalid_parameter_value;end if;
 select * into old_sale from tla_finance.coin_sales s where s.id=p_id for update;
 if not found then raise no_data_found;end if;
 if old_sale.voided_at is not null then
  if old_sale.void_request=p_request and old_sale.voided_by=auth.uid() and old_sale.void_reason=btrim(p_reason) and old_sale.replaced_by is not distinct from p_replacement then return old_sale;end if;
  raise serialization_failure;
 end if;
 if old_sale.revision<>p_revision then raise serialization_failure;end if;
 if old_sale.receipt_id is not null then
  select * into old_income from tla_finance.income_entries e where e.id=old_sale.income_id and e.cancelled_at is null for update;
  if not found then raise serialization_failure;end if;
  select * into old_receipt from tla_finance.income_receipts r where r.id=old_sale.receipt_id and r.income_id=old_sale.income_id and r.reversed_at is null for update;
  if not found or exists(select from tla_finance.income_receipts r where r.income_id=old_sale.income_id and r.id<>old_sale.receipt_id and r.reversed_at is null) then raise serialization_failure;end if;
  update tla_finance.income_receipts r set reversed_at=clock_timestamp(),reversed_by=auth.uid(),reversal_reason=btrim(p_reason) where r.id=old_sale.receipt_id;
  -- Existing finance_coin_receipt_reversed trigger cancels the parent income.
  update tla_finance.income_entries e set version=e.version+1 where e.id=old_sale.income_id and e.cancelled_at is not null;
  if not found then raise serialization_failure;end if;
  insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state)
  values(auth.uid(),'coin_sale_ledger_reverse','income_entries',old_sale.income_id,jsonb_build_object('receiptId',old_sale.receipt_id,'amount',old_income.amount),jsonb_build_object('reason',btrim(p_reason),'cancelled',true));
 end if;
 update tla_finance.coin_sales s set voided_at=clock_timestamp(),voided_by=auth.uid(),void_reason=btrim(p_reason),void_request=p_request,replaced_by=p_replacement,revision=s.revision+1
 where s.id=p_id returning * into closed_sale;
 insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state)
 values(auth.uid(),case when p_replacement is null then 'coin_sale_void' else 'coin_sale_replace' end,'coin_sales',p_id,to_jsonb(old_sale)-'payload'-'actor',to_jsonb(closed_sale)-'payload'-'actor');
 return closed_sale;
end $$;
revoke all on function tla_finance.close_coin_sale(uuid,bigint,uuid,text,uuid) from public,anon,authenticated,service_role;

create or replace function public.tla_finance_commercial(p_action text,p_values jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare v jsonb:=p_values; rec tla_finance.coin_sales%rowtype; old_sale tla_finance.coin_sales%rowtype; closed_sale tla_finance.coin_sales%rowtype; original_id uuid; why text; same_day boolean:=false; t tla_finance.coin_price_tables%rowtype; c tla_finance.coin_cost_rates%rowtype; m tla_finance.methods%rowtype;
 partner tla_finance.financial_partners%rowtype; category tla_finance.income_categories%rowtype;
 rid uuid; iid uuid; receipt uuid; month_start date; dt timestamptz; day date; k text; val text; nm text; pkg jsonb; item jsonb; list jsonb;
 units bigint; quantity int; price numeric; fx numeric; fee numeric; cost numeric; income_rate numeric; msg text; old_version bigint; prior jsonb; result jsonb; fx_day date;
 begin
 perform tla_finance.assert_super_admin();
 if v is null or jsonb_typeof(v)<>'object' or octet_length(v::text)>262144 then raise invalid_parameter_value;end if;
 if p_action='fields' then
  return coalesce((select jsonb_agg(to_jsonb(f) order by f.kind,f.value) from tla_finance.saved_fields f),'[]'::jsonb);
 elsif p_action='read' then
  month_start:=coalesce(nullif(v->>'month','')::date,date_trunc('month',statement_timestamp() at time zone 'Europe/Lisbon')::date);
  if extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' then raise invalid_parameter_value;end if;
  if (select count(*) from tla_finance.coin_sales s where s.sale_at>=month_start::timestamp at time zone 'Europe/Lisbon' and s.sale_at<(month_start+interval '1 month') at time zone 'Europe/Lisbon')>5000 then raise program_limit_exceeded;end if;
  return jsonb_build_object('now',to_char(statement_timestamp() at time zone 'Europe/Lisbon','YYYY-MM-DD"T"HH24:MI'),'month',month_start,
   'tables',(select coalesce(jsonb_agg((to_jsonb(q)-'image_data')||jsonb_build_object('has_image',q.image_data is not null) order by q.priority desc,q.name),'[]') from (select p.*,to_char(p.starts_at at time zone 'Europe/Lisbon','YYYY-MM-DD"T"HH24:MI') as start_local,to_char(p.ends_at at time zone 'Europe/Lisbon','YYYY-MM-DD"T"HH24:MI') as end_local from tla_finance.coin_price_tables p) q),
   'costs',(select jsonb_agg(to_jsonb(q) order by q.effective_date desc) from tla_finance.coin_cost_rates q),
   'preferences',(select to_jsonb(p) from tla_finance.coin_preferences p where p.singleton),
   'lastFx',(select s.usd_eur::text from tla_finance.coin_sales s left join tla_finance.income_receipts r on r.id=s.receipt_id where s.usd_eur is not null and s.voided_at is null and r.reversed_at is null order by s.sale_at desc limit 1),
   'lastMethod',(select s.method_id from tla_finance.coin_sales s left join tla_finance.income_receipts r on r.id=s.receipt_id where s.voided_at is null and r.reversed_at is null order by s.sale_at desc limit 1),
   'lastQuote',(select jsonb_build_object('rate',s.usd_eur::text,'date',s.fx_date,'source',s.fx_source) from tla_finance.coin_sales s left join tla_finance.income_receipts r on r.id=s.receipt_id where s.voided_at is null and r.reversed_at is null and s.fx_source in ('reference','cached') and s.fx_date is not null order by s.fx_date desc,s.sale_at desc limit 1),
   'sales',(select coalesce(jsonb_agg((to_jsonb(s)-'payload'-'actor')||jsonb_build_object('reversed',s.voided_at is not null or r.reversed_at is not null,'localDate',to_char(s.sale_at at time zone 'Europe/Lisbon','DD/MM/YYYY HH24:MI')) order by s.sale_at desc),'[]') from tla_finance.coin_sales s left join tla_finance.income_receipts r on r.id=s.receipt_id where s.sale_at>=month_start::timestamp at time zone 'Europe/Lisbon' and s.sale_at<(month_start+interval '1 month') at time zone 'Europe/Lisbon'),
   'historical',(select to_jsonb(i)-'actor' from tla_finance.coin_imports i where i.month=month_start));
 elsif p_action='annual' then
  if coalesce(v->>'year','') !~ '^[0-9]{4}$' or (v->>'year')::int not between 2000 and 2100 then raise invalid_parameter_value;end if;
  month_start:=make_date((v->>'year')::int,1,1);
  with sales as materialized (
    select s.*,date_trunc('month',s.sale_at at time zone 'Europe/Lisbon')::date as month
    from tla_finance.coin_sales s left join tla_finance.income_receipts r on r.id=s.receipt_id
    where s.voided_at is null and r.reversed_at is null and s.sale_at>=month_start::timestamp at time zone 'Europe/Lisbon'
      and s.sale_at<(month_start+interval '1 year') at time zone 'Europe/Lisbon'
  ), live_months as (
    select month,count(*) as sales,sum(coins) as coins,sum(price_eur) as revenue,sum(cost_eur) as cost,sum(fee_eur) as fees,sum(profit_eur) as profit,count(*) filter(where usd_eur is null) as pending_fx
    from sales group by month
  ), historical as (
    select i.month,sum((x->>'quantity')::numeric) as packages,sum((x->>'quantity')::numeric*(x->>'coins')::numeric) as coins,
      sum((x->>'quantity')::numeric*(x->>'price')::numeric) as revenue,
      sum((x->>'quantity')::numeric*(x->>'profit')::numeric) as profit,
      coalesce(sum((x->>'quantity')::numeric) filter(where x->>'profit' is null),0) as unknown
    from tla_finance.coin_imports i cross join lateral jsonb_array_elements(i.rows) x
    where i.month>=month_start and i.month<month_start+interval '1 year' group by i.month
  ), months as (
    select to_char(g.month,'YYYY-MM') as month,coalesce(l.sales,0)::text as sales,coalesce(l.coins,0)::text as coins,
      coalesce(l.revenue,0)::text as revenue,coalesce(l.cost,0)::text as cost,coalesce(l.fees,0)::text as fees,coalesce(l.profit,0)::text as profit,coalesce(l.pending_fx,0)::text as pending_fx,
      coalesce(h.packages,0)::text as historical_packages,coalesce(h.coins,0)::text as historical_coins,coalesce(h.revenue,0)::text as historical_revenue,
      coalesce(h.profit,0)::text as historical_profit,coalesce(h.unknown,0)::text as historical_unknown
    from generate_series(month_start::timestamp,month_start::timestamp+interval '11 months',interval '1 month') g(month)
    left join live_months l on l.month=g.month::date left join historical h on h.month=g.month::date
  ), customers as (
    select poppo_id,(array_agg(customer_name order by sale_at desc) filter(where customer_name is not null))[1] as name,count(*) as sales,
      sum(coins)::text as coins,sum(price_eur)::text as revenue
    from sales group by poppo_id order by sum(price_eur) desc,poppo_id limit 20
  ), packages as (
    select (array_agg(price_table_name order by sale_at desc,id))[1] as price_table_name,coins::text as coins,price_eur::text as price,count(*) as sales,sum(price_eur)::text as revenue,sum(profit_eur)::text as profit,count(*) filter(where usd_eur is null) as pending_fx
    from sales group by price_table_id,coins,price_eur order by count(*) desc,sum(price_eur) desc,price_table_id,coins,price_eur limit 20
  ), promotions as (
    select (array_agg(price_table_name order by sale_at desc,id))[1] as name,count(*) as sales,sum(coins)::text as coins,sum(price_eur)::text as revenue,sum(profit_eur)::text as profit,count(*) filter(where usd_eur is null) as pending_fx
    from sales group by price_table_id order by sum(price_eur) desc,price_table_id limit 100
  )
  select jsonb_build_object('months',(select jsonb_agg(to_jsonb(q) order by q.month) from months q),
    'customers',(select coalesce(jsonb_agg(to_jsonb(q) order by q.revenue::numeric desc,q.poppo_id),'[]') from customers q),
    'packages',(select coalesce(jsonb_agg(to_jsonb(q) order by q.sales desc,q.revenue::numeric desc,q.price_table_name,q.coins::numeric,q.price::numeric),'[]') from packages q),
    'promotions',(select coalesce(jsonb_agg(to_jsonb(q) order by q.revenue::numeric desc,q.name),'[]') from promotions q)) into result;
  return result;
 elsif p_action='sale_read' then
  select s.* into rec from tla_finance.coin_sales s left join tla_finance.income_receipts r on r.id=s.receipt_id where s.id=(v->>'id')::uuid and s.voided_at is null and r.reversed_at is null;
  if not found then raise no_data_found;end if;
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='picture_read' then
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'id')::uuid;if not found then raise no_data_found;end if;
  return jsonb_build_object('image',t.image_data,'version',t.version);
 elsif p_action='customer' then
  val:=v->>'id';if val is null or val !~ '^[0-9]{1,32}$' then raise invalid_parameter_value;end if;
  return jsonb_build_object('name',(select s.customer_name from tla_finance.coin_sales s left join tla_finance.income_receipts r on r.id=s.receipt_id where s.voided_at is null and r.reversed_at is null and s.poppo_id=val and s.customer_name is not null order by s.sale_at desc limit 1));
 end if;
 perform pg_advisory_xact_lock(173951,1);perform tla_finance.assert_super_admin();
 if p_action='field_save' then
  k:=v->>'kind';val:=btrim(coalesce(v->>'value',''));rid:=nullif(v->>'id','')::uuid;
  if k is null or k not in ('purpose','eventReference') or length(val) not between 1 and 200 then raise invalid_parameter_value;end if;
  if rid is null then insert into tla_finance.saved_fields(kind,value) values(k,val) on conflict (kind,lower(btrim(value))) do update set archived_at=null,version=tla_finance.saved_fields.version+1 returning id into rid;
  else update tla_finance.saved_fields f set value=val,version=f.version+1 where f.id=rid and f.kind=k and f.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;end if;
 elsif p_action='field_archive' then
  rid:=(v->>'id')::uuid;update tla_finance.saved_fields f set archived_at=clock_timestamp(),version=f.version+1 where f.id=rid and f.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='table_save' then
  rid:=nullif(v->>'id','')::uuid;nm:=btrim(coalesce(v->>'name',''));list:=v->'packages';
  if length(nm) not between 1 and 100 or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 100 or v->>'active' is null or v->>'priority' is null then raise invalid_parameter_value;end if;
  for pkg in select value from jsonb_array_elements(list) loop
   if coalesce(pkg->>'coins','') !~ '^[0-9]{1,12}$' or coalesce(pkg->>'price','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' or (pkg->>'coins')::bigint<=0 or (pkg->>'price')::numeric<=0 then raise invalid_parameter_value;end if;
  end loop;
  if (select count(distinct (x->>'coins')::bigint) from jsonb_array_elements(list) x)<>jsonb_array_length(list) then raise invalid_parameter_value;end if;
  if rid is null then insert into tla_finance.coin_price_tables(name,active,starts_at,ends_at,priority,packages) values(nm,(v->>'active')::boolean,nullif(v->>'start','')::timestamp at time zone 'Europe/Lisbon',case when nullif(v->>'end','') is not null then ((v->>'end')::timestamp at time zone 'Europe/Lisbon')+interval '1 minute'-interval '1 microsecond' end,(v->>'priority')::int,list) returning id into rid;
  else update tla_finance.coin_price_tables p set name=nm,active=(v->>'active')::boolean,starts_at=nullif(v->>'start','')::timestamp at time zone 'Europe/Lisbon',ends_at=case when nullif(v->>'end','') is not null then ((v->>'end')::timestamp at time zone 'Europe/Lisbon')+interval '1 minute'-interval '1 microsecond' end,priority=(v->>'priority')::int,packages=list,version=p.version+1 where p.id=rid and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;end if;
 elsif p_action='picture_save' then
  rid:=(v->>'id')::uuid;val:=v->>'image';
  if not (v?'image') then raise invalid_parameter_value;end if;
  if val is not null then
   if octet_length(val)>240000 or val !~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$' then raise invalid_parameter_value;end if;
   if right(encode(decode(substring(val from 24),'base64'),'hex'),4)<>'ffd9' then raise invalid_parameter_value;end if;
  end if;
  update tla_finance.coin_price_tables p set image_data=val,version=p.version+1 where p.id=rid and p.version=(v->>'version')::bigint;
  if not found then raise serialization_failure;end if;
 elsif p_action='cost_add' then
  if coalesce(v->>'usdAmount','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' or coalesce(v->>'coins','') !~ '^[0-9]{1,12}$' then raise invalid_parameter_value;end if;
  day:=(v->>'effectiveDate')::date;price:=(v->>'usdAmount')::numeric;units:=(v->>'coins')::bigint;
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='fx_settings' then
  fx:=nullif(v->>'rate','')::numeric;day:=nullif(v->>'effectiveDate','')::date;
  if (fx is null)<>(day is null) or (fx is not null and (fx<=0 or fx>1000 or fx<>round(fx,6) or day<date '2000-01-01' or day>date '2100-01-01')) then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set fixed_fx=fx,fixed_fx_from=day,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;
  if not found then raise serialization_failure;end if;
 elsif p_action='sale_void' then
  closed_sale:=tla_finance.close_coin_sale((v->>'id')::uuid,(v->>'revision')::bigint,(v->>'request')::uuid,v->>'reason',null);
  return to_jsonb(closed_sale)-'payload'-'actor';
 elsif p_action='sale_reconcile' then
  rid:=(v->>'id')::uuid;select * into rec from tla_finance.coin_sales s where s.id=rid for update;
  if not found or rec.voided_at is not null or exists(select from tla_finance.income_receipts r where r.id=rec.receipt_id and r.reversed_at is not null) then raise no_data_found;end if;
  if rec.usd_eur is not null then return to_jsonb(rec)-'payload'-'actor';end if;
  day:=(rec.sale_at at time zone 'Europe/Lisbon')::date;
  fx:=nullif(v->>'usdEur','')::numeric;k:=v->>'fxSource';dt:=(v->>'fxDate')::date::timestamp at time zone 'Europe/Lisbon';
  if fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or k is null or k not in ('reference','cached','fixed','manual') or dt is null or (dt at time zone 'Europe/Lisbon')::date>day or (k in ('reference','cached') and (dt at time zone 'Europe/Lisbon')::date<day-7) then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where q.id=(select p.partner_id from tla_finance.coin_preferences p where p.singleton);if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where q.id=(select p.category_id from tla_finance.coin_preferences p where p.singleton);if not found then raise invalid_parameter_value;end if;
  cost:=round(rec.coins::numeric*rec.cost_usd_amount/rec.cost_coins*fx,2);
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,rec.method_id,partner.name,category.name,rec.method_name,'Venda de moedas · ID '||rec.poppo_id,day,day,'EUR',rec.price_eur,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by)
  values(receipt,iid,rec.method_id,rec.method_name,'EUR',rec.price_eur-rec.fee_eur,income_rate,rec.price_eur,day,auth.uid());
  update tla_finance.coin_sales s set usd_eur=fx,cost_eur=cost,income_id=iid,receipt_id=receipt,fx_source=k,fx_date=(dt at time zone 'Europe/Lisbon')::date,revision=s.revision+1 where s.id=rid returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale_fx','coin_sales',rid,jsonb_build_object('rate',fx,'source',k,'date',rec.fx_date,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action in ('sale_create','sale_replace') then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then
   if rec.actor is distinct from auth.uid() or rec.payload is distinct from v or rec.voided_at is not null or exists(select from tla_finance.income_receipts r where r.id=rec.receipt_id and r.reversed_at is not null) then raise invalid_parameter_value;end if;
   if p_action='sale_replace' and not exists(select from tla_finance.coin_sales s where s.id=(v->>'originalId')::uuid and s.replaced_by=rid and s.void_request=rid) then raise serialization_failure;end if;
   return to_jsonb(rec)-'payload'-'actor';
  end if;
  if p_action='sale_replace' then
   original_id:=(v->>'originalId')::uuid;why:=btrim(coalesce(v->>'reason',''));
   if original_id is null or original_id=rid or length(why) not between 1 and 1000 or v->>'revision' is null then raise invalid_parameter_value;end if;
   select * into old_sale from tla_finance.coin_sales s where s.id=original_id for update;
   if not found or old_sale.voided_at is not null or old_sale.revision is distinct from (v->>'revision')::bigint or exists(select from tla_finance.income_receipts r where r.id=old_sale.receipt_id and r.reversed_at is not null) then raise serialization_failure;end if;
  end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  if coalesce(v->>'coins','') !~ '^[0-9]{1,12}$' or coalesce(v->>'price','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' or (nullif(v->>'usdEur','') is not null and (v->>'usdEur') !~ '^[0-9]{1,4}(\.[0-9]{1,6})?$') or coalesce(v->>'fee','0') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise invalid_parameter_value;end if;
  if exists(select from tla_finance.coin_imports i where i.month=date_trunc('month',day::timestamp)::date) then raise invalid_parameter_value;end if;
  same_day:=p_action='sale_replace' and day=(old_sale.sale_at at time zone 'Europe/Lisbon')::date;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=nullif(v->>'usdEur','')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or (fx is not null and (fx<=0 or fx>1000 or fx<>round(fx,6))) or fee<0 or fee>=price or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and ((same_day and p.id=old_sale.price_table_id) or (p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt)));
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  if same_day then
   if old_sale.cost_rate_id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
   select * into c from tla_finance.coin_cost_rates q where q.id=old_sale.cost_rate_id;
   c.usd_amount:=old_sale.cost_usd_amount;c.coins:=old_sale.cost_coins;
   if t.id=old_sale.price_table_id then t.name:=old_sale.price_table_name;end if;
  else
   select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and ((p_action='sale_replace' and q.id=old_sale.method_id) or (q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies))));
  if not found then raise invalid_parameter_value;end if;
  if p_action='sale_replace' and m.id=old_sale.method_id then m.name:=old_sale.method_name;end if;
  select * into partner from tla_finance.financial_partners q where q.id=(select p.partner_id from tla_finance.coin_preferences p where p.singleton) and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where q.id=(select p.category_id from tla_finance.coin_preferences p where p.singleton) and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  -- The browser supplies a dated reference; old clients remain compatible (legacy manual rate).
  k:=v->>'fxSource';val:=v->>'poppoId';
  if fx is not null and k is not null then
   if k not in ('reference','cached','fixed','manual') or nullif(v->>'fxDate','') is null or (v->>'fxDate')::date>day or (k in ('reference','cached') and (v->>'fxDate')::date<day-7) then raise invalid_parameter_value;end if;
  elsif fx is null then
   -- Fixed setting applies only from its effective date, and only if no explicit quote.
   select p.fixed_fx,p.fixed_fx_from into fx,fx_day from tla_finance.coin_preferences p where p.singleton and p.fixed_fx_from<=day;
   if fx is not null then k:='fixed';else
    select s.usd_eur,s.fx_date into fx,fx_day from tla_finance.coin_sales s left join tla_finance.income_receipts r on r.id=s.receipt_id where s.voided_at is null and r.reversed_at is null and s.fx_source in ('reference','cached') and s.fx_date between day-7 and day order by s.fx_date desc,s.sale_at desc limit 1;
    if fx is not null then k:='cached';else k:=null;end if;
   end if;
  end if;
  if fx is not null and k is not null and fx_day is null then fx_day:=(v->>'fxDate')::date;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  if p_action='sale_replace' then msg:=old_sale.message;end if;
  if fx is not null then
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '||val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price-fee,income_rate,price,day,auth.uid());
  end if;
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message,fx_source,fx_date)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg,k,fx_day) returning * into rec;
  if p_action='sale_replace' then closed_sale:=tla_finance.close_coin_sale(original_id,(v->>'revision')::bigint,rid,why,rid);end if;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or month_start>=date_trunc('month',statement_timestamp() at time zone 'Europe/Lisbon')::date or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
  if exists(select from tla_finance.coin_sales s where s.sale_at>=month_start::timestamp at time zone 'Europe/Lisbon' and s.sale_at<(month_start+interval '1 month') at time zone 'Europe/Lisbon') then raise invalid_parameter_value;end if;
  for item in select value from jsonb_array_elements(list) loop
   if coalesce(item->>'quantity','') !~ '^[0-9]{1,6}$' or coalesce(item->>'coins','') !~ '^[0-9]{1,12}$' or (item->>'quantity')::int<1 or (item->>'coins')::bigint<1 or coalesce(item->>'price','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' or (item->>'price')::numeric<=0 or (item->>'profit' is not null and (item->>'profit' !~ '^-?[0-9]{1,12}(\.[0-9]{1,2})?$' or (item->>'profit')::numeric>(item->>'price')::numeric)) then raise invalid_parameter_value;end if;
  end loop;
  select to_jsonb(i) into prior from tla_finance.coin_imports i where i.id=rid;
  if found then if prior->>'actor' is distinct from auth.uid()::text or prior->>'month' is distinct from month_start::text or prior->'rows' is distinct from list or prior->>'source' is distinct from k then raise invalid_parameter_value;end if;return jsonb_build_object('id',rid);end if;
  insert into tla_finance.coin_imports(id,actor,month,source,rows) values(rid,auth.uid(),month_start,k,list);
 else raise invalid_parameter_value;end if;
 insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),p_action,'commercial',rid,jsonb_build_object('action',p_action));
 return jsonb_build_object('id',rid,'ok',true);
 end $$;
revoke all on function public.tla_finance_commercial(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_commercial(text,jsonb) to authenticated;
commit;
