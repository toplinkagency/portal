-- V1.1.10 additive commercial candidate. No production execution before release gates.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
create table tla_finance.saved_fields(
 id uuid primary key default gen_random_uuid(),kind text not null check(kind in ('purpose','eventReference')),
 value text not null check(length(btrim(value)) between 1 and 200),archived_at timestamptz,version bigint not null default 1
);
create unique index finance_saved_fields_unique on tla_finance.saved_fields(kind,lower(btrim(value)));
create table tla_finance.coin_price_tables(
 id uuid primary key default gen_random_uuid(),name text not null check(length(btrim(name)) between 1 and 100),
 active boolean not null default false,starts_at timestamptz,ends_at timestamptz,priority integer not null default 0 check(priority between 0 and 1000),
 packages jsonb not null check(jsonb_typeof(packages)='array'),version bigint not null default 1,
 check(starts_at is null or ends_at is null or starts_at<ends_at)
);
create unique index finance_coin_price_name on tla_finance.coin_price_tables(lower(btrim(name)));
create table tla_finance.coin_cost_rates(
 id uuid primary key default gen_random_uuid(),effective_date date not null unique,
 usd_amount numeric(18,2) not null check(usd_amount>0),coins bigint not null check(coins>0),
 created_at timestamptz not null default clock_timestamp()
);
create table tla_finance.coin_preferences(
 singleton boolean primary key default true check(singleton),partner_id uuid not null references tla_finance.financial_partners on delete restrict,category_id uuid not null references tla_finance.income_categories on delete restrict,message text not null check(length(message) between 1 and 2000),version bigint not null default 1
);
create table tla_finance.coin_sales(
 id uuid primary key,actor uuid not null,payload jsonb not null,sale_at timestamptz not null,
 poppo_id text not null check(poppo_id ~ '^[0-9]{1,32}$'),customer_name text check(length(customer_name)<=100),
 price_table_id uuid references tla_finance.coin_price_tables on delete restrict,price_table_name text not null,
 coins bigint not null check(coins>0),price_eur numeric(18,2) not null check(price_eur>0),
 cost_rate_id uuid not null references tla_finance.coin_cost_rates on delete restrict,
 cost_usd_amount numeric(18,2) not null,cost_coins bigint not null,usd_eur numeric(18,6) not null check(usd_eur>0),
 cost_eur numeric(18,2) not null check(cost_eur>=0),fee_eur numeric(18,2) not null check(fee_eur>=0),
 profit_eur numeric(18,2) generated always as (price_eur-cost_eur-fee_eur) stored,
 method_id uuid not null references tla_finance.methods on delete restrict,method_name text not null,
 income_id uuid not null unique references tla_finance.income_entries on delete restrict,
 receipt_id uuid not null unique references tla_finance.income_receipts on delete restrict,
 message text not null,created_at timestamptz not null default clock_timestamp()
);
create index finance_coin_sales_date on tla_finance.coin_sales(sale_at desc);
create index finance_coin_sales_customer on tla_finance.coin_sales(poppo_id,sale_at desc);
create table tla_finance.coin_imports(
 id uuid primary key,actor uuid not null,month date not null unique check(extract(day from month)=1),source text not null check(source in ('xlsx','notes')),
 rows jsonb not null,created_at timestamptz not null default clock_timestamp()
);
alter table tla_finance.saved_fields enable row level security;
alter table tla_finance.coin_price_tables enable row level security;
alter table tla_finance.coin_cost_rates enable row level security;
alter table tla_finance.coin_preferences enable row level security;
alter table tla_finance.coin_sales enable row level security;
alter table tla_finance.coin_imports enable row level security;
revoke all on tla_finance.saved_fields,tla_finance.coin_price_tables,tla_finance.coin_cost_rates,tla_finance.coin_preferences,tla_finance.coin_sales,tla_finance.coin_imports from public,anon,authenticated,service_role;
insert into tla_finance.coin_price_tables(name,active,priority,packages) values ('Tabela normal',true,0,'[{"price":"20","coins":190000},{"price":"30","coins":285000},{"price":"40","coins":385000},{"price":"50","coins":483000},{"price":"52","coins":500000},{"price":"100","coins":980000},{"price":"102","coins":1000000},{"price":"200","coins":2000000},{"price":"300","coins":3000000},{"price":"400","coins":4000000},{"price":"500","coins":5000000}]');
insert into tla_finance.coin_price_tables(name,active,priority,starts_at,ends_at,packages) values ('Promoção de Natal 2026',true,100,'2026-12-09 18:00 Europe/Lisbon','2026-12-27 23:59:59.999999 Europe/Lisbon','[{"price":"20","coins":200000},{"price":"30","coins":300000},{"price":"40","coins":400000},{"price":"50","coins":500000},{"price":"100","coins":1020000},{"price":"150","coins":1530000},{"price":"200","coins":2040000},{"price":"300","coins":3060000},{"price":"400","coins":4080000},{"price":"500","coins":5100000}]');
insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values('2000-01-01',1000,9900000);
insert into tla_finance.financial_partners(name,kind) values('Clientes · Venda de moedas','other') on conflict do nothing;
insert into tla_finance.income_categories(name) values('Venda de moedas') on conflict do nothing;
insert into tla_finance.coin_preferences(partner_id,category_id,message)
 select p.id,c.id,$message$✅ *CARREGAMENTO CONCLUÍDO COM SUCESSO!*
🆔 *ID Poppo:* {poppo_id}
🪙 *Moedas creditadas:* {coins}

💎 Obrigado pela confiança!

🔗 *TOP LINK AGENCY* ᵀᴸᴬ
📸 Instagram: www.instagram.com/toplinkagency$message$ from tla_finance.financial_partners p cross join tla_finance.income_categories c where lower(p.name)=lower('Clientes · Venda de moedas') and lower(c.name)=lower('Venda de moedas');
-- A reversal in the existing password-protected income gateway also closes the linked commercial entry.
create function tla_finance.coin_receipt_reversed() returns trigger language plpgsql set search_path='' as $$
begin
 if old.reversed_at is null and new.reversed_at is not null and exists(select from tla_finance.coin_sales s where s.receipt_id=new.id) then
  update tla_finance.income_entries set cancelled_at=new.reversed_at,cancellation_reason=new.reversal_reason where id=new.income_id and cancelled_at is null;
 end if;
 return new;
end $$;
revoke all on function tla_finance.coin_receipt_reversed() from public,anon,authenticated,service_role;
create trigger finance_coin_receipt_reversed after update of reversed_at on tla_finance.income_receipts for each row execute function tla_finance.coin_receipt_reversed();
create function public.tla_finance_commercial(p_action text,p_values jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare v jsonb:=p_values; rec tla_finance.coin_sales%rowtype; t tla_finance.coin_price_tables%rowtype; c tla_finance.coin_cost_rates%rowtype; m tla_finance.methods%rowtype;
 partner tla_finance.financial_partners%rowtype; category tla_finance.income_categories%rowtype;
 rid uuid; iid uuid; receipt uuid; month_start date; dt timestamptz; day date; k text; val text; nm text; pkg jsonb; item jsonb; list jsonb;
 units bigint; quantity int; price numeric; fx numeric; fee numeric; cost numeric; income_rate numeric; msg text; old_version bigint; prior jsonb; result jsonb;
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
   'tables',(select coalesce(jsonb_agg(to_jsonb(q) order by q.priority desc,q.name),'[]') from (select p.*,to_char(p.starts_at at time zone 'Europe/Lisbon','YYYY-MM-DD"T"HH24:MI') as start_local,to_char(p.ends_at at time zone 'Europe/Lisbon','YYYY-MM-DD"T"HH24:MI') as end_local from tla_finance.coin_price_tables p) q),
   'costs',(select jsonb_agg(to_jsonb(q) order by q.effective_date desc) from tla_finance.coin_cost_rates q),
   'preferences',(select to_jsonb(p) from tla_finance.coin_preferences p where p.singleton),
   'lastFx',(select s.usd_eur::text from tla_finance.coin_sales s order by s.sale_at desc limit 1),
   'sales',(select coalesce(jsonb_agg((to_jsonb(s)-'payload'-'actor')||jsonb_build_object('reversed',r.reversed_at is not null,'localDate',to_char(s.sale_at at time zone 'Europe/Lisbon','DD/MM/YYYY HH24:MI')) order by s.sale_at desc),'[]') from tla_finance.coin_sales s join tla_finance.income_receipts r on r.id=s.receipt_id where s.sale_at>=month_start::timestamp at time zone 'Europe/Lisbon' and s.sale_at<(month_start+interval '1 month') at time zone 'Europe/Lisbon'),
   'historical',(select to_jsonb(i)-'actor' from tla_finance.coin_imports i where i.month=month_start));
 elsif p_action='customer' then
  val:=v->>'id';if val is null or val !~ '^[0-9]{1,32}$' then raise invalid_parameter_value;end if;
  return jsonb_build_object('name',(select s.customer_name from tla_finance.coin_sales s where s.poppo_id=val and s.customer_name is not null order by s.sale_at desc limit 1));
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
 elsif p_action='cost_add' then
  if coalesce(v->>'usdAmount','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  if coalesce(v->>'coins','') !~ '^[0-9]{1,12}
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee>=price or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where q.id=(select p.partner_id from tla_finance.coin_preferences p where p.singleton) and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where q.id=(select p.category_id from tla_finance.coin_preferences p where p.singleton) and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price-fee,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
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
 or coalesce(v->>'coins','') !~ '^[0-9]{1,12}
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 then raise invalid_parameter_value;end if;
  day:=(v->>'effectiveDate')::date;price:=(v->>'usdAmount')::numeric;units:=(v->>'coins')::bigint;
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 or coalesce(v->>'price','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 or coalesce(v->>'coins','') !~ '^[0-9]{1,12}
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 then raise invalid_parameter_value;end if;
  day:=(v->>'effectiveDate')::date;price:=(v->>'usdAmount')::numeric;units:=(v->>'coins')::bigint;
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 or coalesce(v->>'usdEur','') !~ '^[0-9]{1,4}(\.[0-9]{1,6})?
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 or coalesce(v->>'coins','') !~ '^[0-9]{1,12}
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 then raise invalid_parameter_value;end if;
  day:=(v->>'effectiveDate')::date;price:=(v->>'usdAmount')::numeric;units:=(v->>'coins')::bigint;
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 or coalesce(v->>'fee','0') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 or coalesce(v->>'coins','') !~ '^[0-9]{1,12}
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 then raise invalid_parameter_value;end if;
  day:=(v->>'effectiveDate')::date;price:=(v->>'usdAmount')::numeric;units:=(v->>'coins')::bigint;
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 then raise invalid_parameter_value;end if;
  if exists(select from tla_finance.coin_imports i where i.month=date_trunc('month',day::timestamp)::date) then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 or coalesce(v->>'coins','') !~ '^[0-9]{1,12}
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
 then raise invalid_parameter_value;end if;
  day:=(v->>'effectiveDate')::date;price:=(v->>'usdAmount')::numeric;units:=(v->>'coins')::bigint;
  if day is null or day not between date '2000-01-01' and date '2100-01-01' or price is null or price<=0 or price<>round(price,2) or units is null or units<=0 then raise invalid_parameter_value;end if;
  insert into tla_finance.coin_cost_rates(effective_date,usd_amount,coins) values(day,price,units) returning id into rid;
 elsif p_action='message_save' then
  msg:=v->>'message';
  if msg is null or length(msg) not between 1 and 2000 or position('{poppo_id}' in msg)=0 or position('{coins}' in msg)=0 or regexp_replace(msg,'\{(poppo_id|coins|customer_name|agency_name|instagram)\}','','g') ~ '[{}]' then raise invalid_parameter_value;end if;
  update tla_finance.coin_preferences p set message=msg,version=p.version+1 where p.singleton and p.version=(v->>'version')::bigint;if not found then raise serialization_failure;end if;
 elsif p_action='sale_create' then
  rid:=(v->>'id')::uuid;if rid is null then raise invalid_parameter_value;end if;
  select * into rec from tla_finance.coin_sales s where s.id=rid;
  if found then if rec.actor is distinct from auth.uid() or rec.payload is distinct from v then raise invalid_parameter_value;end if;return to_jsonb(rec)-'payload'-'actor';end if;
  val:=v->>'poppoId';nm:=nullif(btrim(coalesce(v->>'customerName','')),'');dt:=(v->>'saleAt')::timestamp at time zone 'Europe/Lisbon';day:=(dt at time zone 'Europe/Lisbon')::date;
  if val is null or val !~ '^[0-9]{1,32}$' or length(nm)>100 or dt is null or dt>statement_timestamp()+interval '1 minute' or day<date '2000-01-01' then raise invalid_parameter_value;end if;
  units:=(v->>'coins')::bigint;price:=(v->>'price')::numeric;fx:=(v->>'usdEur')::numeric;fee:=coalesce((v->>'fee')::numeric,0);
  if units is null or units<=0 or units>1000000000000 or price is null or price<=0 or price<>round(price,2) or fx is null or fx<=0 or fx>1000 or fx<>round(fx,6) or fee<0 or fee<>round(fee,2) then raise invalid_parameter_value;end if;
  select * into t from tla_finance.coin_price_tables p where p.id=(v->>'tableId')::uuid and p.active and (p.starts_at is null or p.starts_at<=dt) and (p.ends_at is null or p.ends_at>=dt);
  if not found or t.version is distinct from (v->>'tableVersion')::bigint then raise serialization_failure;end if;
  if coalesce((v->>'custom')::boolean,false)=false and not exists(select from jsonb_array_elements(t.packages) x where (x->>'coins')::bigint=units and (x->>'price')::numeric=price) then raise invalid_parameter_value;end if;
  select * into c from tla_finance.coin_cost_rates q where q.effective_date<=day order by q.effective_date desc limit 1;if not found or c.id is distinct from (v->>'costId')::uuid then raise serialization_failure;end if;
  select * into m from tla_finance.methods q where q.id=(v->>'methodId')::uuid and q.archived_at is null and q.value_type='money' and 'EUR'=any(tla_finance.method_currencies(q.value_type,q.detail_kind,q.allowed_currencies));
  if not found then raise invalid_parameter_value;end if;
  select * into partner from tla_finance.financial_partners q where lower(q.name)=lower('Clientes · Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  select * into category from tla_finance.income_categories q where lower(q.name)=lower('Venda de moedas') and q.archived_at is null;if not found then raise invalid_parameter_value;end if;
  cost:=round(units::numeric*c.usd_amount/c.coins*fx,2);
  select p.message into msg from tla_finance.coin_preferences p where p.singleton;
  income_rate:=tla_finance.rate(fx::text,'EUR');iid:=gen_random_uuid();receipt:=gen_random_uuid();
  insert into tla_finance.income_entries(id,partner_id,category_id,method_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by,version)
  values(iid,partner.id,category.id,m.id,partner.name,category.name,m.name,'Venda de moedas · ID '+val,day,day,'EUR',price,income_rate,auth.uid(),2);
  insert into tla_finance.income_receipts(id,income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(receipt,iid,m.id,m.name,'EUR',price,income_rate,price,day,auth.uid());
  insert into tla_finance.coin_sales(id,actor,payload,sale_at,poppo_id,customer_name,price_table_id,price_table_name,coins,price_eur,cost_rate_id,cost_usd_amount,cost_coins,usd_eur,cost_eur,fee_eur,method_id,method_name,income_id,receipt_id,message)
  values(rid,auth.uid(),v,dt,val,nm,t.id,t.name,units,price,c.id,c.usd_amount,c.coins,fx,cost,fee,m.id,m.name,iid,receipt,msg) returning * into rec;
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'coin_sale','coin_sales',rid,jsonb_build_object('coins',units,'price',price,'incomeId',iid,'receiptId',receipt));
  return to_jsonb(rec)-'payload'-'actor';
 elsif p_action='import' then
  rid:=(v->>'id')::uuid;month_start:=(v->>'month')::date;list:=v->'rows';k:=v->>'source';
  if rid is null or month_start is null or extract(day from month_start)<>1 or month_start not between date '2000-01-01' and date '2100-01-01' or k is null or k not in ('xlsx','notes') or list is null or jsonb_typeof(list)<>'array' or jsonb_array_length(list) not between 1 and 2000 then raise invalid_parameter_value;end if;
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
