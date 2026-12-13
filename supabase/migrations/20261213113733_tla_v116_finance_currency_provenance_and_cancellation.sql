-- V1.1.6 reviewed additive candidate. Apply only after exact-schema rehearsal and verified backup.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
alter table tla_finance.methods add column allowed_currencies text[];
alter table tla_finance.methods add constraint finance_method_currencies_valid check (
 allowed_currencies is null or (value_type='money' and detail_kind not in ('pix','mbway') and cardinality(allowed_currencies) between 1 and 3 and array_position(allowed_currencies,null) is null and allowed_currencies<@array['USD','BRL','EUR']::text[])
);
alter table tla_finance.payments add column fx_source text,add column fx_quote_date date;
alter table tla_finance.payments add constraint finance_payment_fx_provenance check (
 (fx_source is null and fx_quote_date is null) or
 (currency='BRL' and fx_source is not null and fx_source in ('BCB PTAX venda','Google Finance (manual)','Manual / comprovante','Manual') and fx_quote_date is not null and fx_quote_date between date '2000-01-01' and paid_date)
);
create function tla_finance.method_currencies(p_type text,p_detail text,p_override text[]) returns text[]
language sql immutable set search_path='' as $$
 select case when p_type='coins' then array['COINS']::text[] when p_detail='pix' then array['USD','BRL']::text[] when p_detail='mbway' then array['EUR']::text[] else coalesce(p_override,array['USD','BRL','EUR']::text[]) end
$$;
revoke all on function tla_finance.method_currencies(text,text,text[]) from public,anon,authenticated,service_role;

-- Patch only reviewed anchors in existing private functions; CREATE OR REPLACE preserves owners/ACLs.
do $patch$
declare s text;old text;new text;
begin
 s:=pg_get_functiondef('tla_finance.catalog_snapshot()'::regprocedure);
 old:=$a$'type',m.value_type,'active'$a$;
 new:=$a$'type',m.value_type,'detailKind',m.detail_kind,'allowedCurrencies',to_jsonb(tla_finance.method_currencies(m.value_type,m.detail_kind,m.allowed_currencies)),'active'$a$;
 if position(old in s)=0 then raise exception 'V116 catalog snapshot anchor missing';end if;execute replace(s,old,new);

 s:=pg_get_functiondef('tla_finance.tla_finance_catalog(text,text,uuid,bigint,jsonb)'::regprocedure);
 old:=$a$v_version bigint; v_id uuid; v_rate numeric;$a$;
 new:=$a$v_version bigint; v_id uuid; v_currencies text[];v_detail text; v_rate numeric;$a$;
 if position(old in s)=0 then raise exception 'V116 catalog declaration anchor missing';end if;s:=replace(s,old,new);
 old:=$a$if p_action='add' then insert into tla_finance.methods(id,name,value_type) values(v_id,v_name,v_type);
     else update tla_finance.methods set name=v_name,value_type=v_type,version=version+1,updated_at=clock_timestamp() where id=v_id; end if;$a$;
 new:=$a$v_detail:=coalesce(v_before->>'detail_kind','custom');
     if v_type='money' and v_detail not in ('pix','mbway') then
       if p_values?'allowedCurrencies' then
         if jsonb_typeof(p_values->'allowedCurrencies') is distinct from 'array' or jsonb_array_length(p_values->'allowedCurrencies') not between 1 and 3 then raise invalid_parameter_value;end if;
         if exists(select from jsonb_array_elements(p_values->'allowedCurrencies') x where jsonb_typeof(x)<>'string' or x#>>'{}' not in ('USD','BRL','EUR')) then raise invalid_parameter_value;end if;
         select array_agg(distinct x order by x) into v_currencies from jsonb_array_elements_text(p_values->'allowedCurrencies') x;
       elsif p_action='edit' then select allowed_currencies into v_currencies from tla_finance.methods where id=v_id;
       end if;
     elsif p_values?'allowedCurrencies' then raise invalid_parameter_value;
     end if;
     if p_action='add' then insert into tla_finance.methods(id,name,value_type,allowed_currencies) values(v_id,v_name,v_type,v_currencies);
     else update tla_finance.methods set name=v_name,value_type=v_type,allowed_currencies=v_currencies,version=version+1,updated_at=clock_timestamp() where id=v_id; end if;$a$;
 if position(old in s)=0 then raise exception 'V116 catalog write anchor missing';end if;execute replace(s,old,new);

 s:=pg_get_functiondef('tla_finance.tla_finance_expense(text,uuid,uuid,bigint,jsonb)'::regprocedure);
 old:=$a$v_purpose text; v_event text; v_day date;$a$;
 new:=$a$v_purpose text; v_event text; v_day date;v_fx_source text;v_fx_date date;$a$;
 if position(old in s)=0 then raise exception 'V116 expense declaration anchor missing';end if;s:=replace(s,old,new);
 old:=$a$v_currency:=p_values->>'currency';if (m.value_type='coins') is distinct from (v_currency='COINS') then raise invalid_parameter_value;end if;
   select * into st$a$;
 new:=$a$v_currency:=p_values->>'currency';if v_currency is null or not (v_currency=any(tla_finance.method_currencies(m.value_type,m.detail_kind,m.allowed_currencies))) then raise invalid_parameter_value;end if;
   select * into st$a$;
 if position(old in s)=0 then raise exception 'V116 expense currency anchor missing';end if;s:=replace(s,old,new);
 old:=$a$v_work:=p_values->>'workState';v_reason:=nullif(btrim(coalesce(p_values->>'reason','')),'');$a$;
 new:=$a$v_work:=p_values->>'workState';v_reason:=nullif(btrim(coalesce(p_values->>'reason','')),'');
   if coalesce(e.evaluation_reason,'') like 'Cancelado · %' then raise invalid_parameter_value;end if;
   if coalesce(v_reason,'') like 'Cancelado · %' and (v_work is distinct from 'no_payment' or exists(select from tla_finance.payments where expense_id=e.id)) then raise invalid_parameter_value;end if;$a$;
 if position(old in s)=0 then raise exception 'V116 cancellation anchor missing';end if;s:=replace(s,old,new);
 old:=$a$v_currency:=p_values->>'currency';if (m.value_type='coins') is distinct from (v_currency='COINS') then raise invalid_parameter_value;end if;
   v_rate:=tla_finance.rate(p_values->>'rate',v_currency);$a$;
 new:=$a$v_currency:=p_values->>'currency';if v_currency is null or not (v_currency=any(tla_finance.method_currencies(m.value_type,m.detail_kind,m.allowed_currencies))) then raise invalid_parameter_value;end if;
   if m.detail_kind='pix' then
     if v_currency<>'BRL' then raise invalid_parameter_value;end if;
     v_fx_source:=p_values->>'fxSource';v_fx_date:=(p_values->>'fxQuoteDate')::date;
     if v_fx_source is null or v_fx_source not in ('BCB PTAX venda','Google Finance (manual)','Manual / comprovante','Manual') or v_fx_date is null or v_fx_date<date '2000-01-01' then raise invalid_parameter_value;end if;
   elsif p_values?'fxSource' or p_values?'fxQuoteDate' then raise invalid_parameter_value;end if;
   v_rate:=tla_finance.rate(p_values->>'rate',v_currency);$a$;
 if position(old in s)=0 then raise exception 'V116 pay currency anchor missing';end if;s:=replace(s,old,new);
 old:=$a$insert into tla_finance.payments(expense_id,method_id,method_name,currency,original_amount,units_per_usd,allocated_amount,paid_date,recorded_by)
   values(e.id,m.id,m.name,v_currency,v_amount,v_rate,v_alloc,v_day,auth.uid());$a$;
 new:=$a$if v_fx_date is not null and (v_fx_date>v_day or (v_fx_source='BCB PTAX venda' and v_fx_date<v_day-10)) then raise invalid_parameter_value;end if;
   insert into tla_finance.payments(expense_id,method_id,method_name,currency,original_amount,units_per_usd,allocated_amount,paid_date,recorded_by,fx_source,fx_quote_date)
   values(e.id,m.id,m.name,v_currency,v_amount,v_rate,v_alloc,v_day,auth.uid(),v_fx_source,v_fx_date);$a$;
 if position(old in s)=0 then raise exception 'V116 pay insert anchor missing';end if;execute replace(s,old,new);

 s:=pg_get_functiondef('tla_finance.expense_json(uuid)'::regprocedure);
 old:=$a$'paidDate',p.paid_date,'recordedAt'$a$;
 new:=$a$'paidDate',p.paid_date,'fxSource',p.fx_source,'fxQuoteDate',p.fx_quote_date,'recordedAt'$a$;
 if position(old in s)=0 then raise exception 'V116 payment JSON anchor missing';end if;execute replace(s,old,new);

 s:=pg_get_functiondef('public.tla_finance_expense_page(text,date,uuid,text,date,uuid,integer)'::regprocedure);
 old:=$a$'plannedUsd',coalesce(sum(tla_finance.usd(e.planned,e.units_per_usd)),0)::text$a$;
 new:=$a$'plannedUsd',coalesce(sum(tla_finance.usd(e.planned,e.units_per_usd)) filter(where coalesce(e.evaluation_reason,'') not like 'Cancelado · %'),0)::text$a$;
 if position(old in s)=0 then raise exception 'V116 totals anchor missing';end if;s:=replace(s,old,new);
 old:=$a$'count',count(*))$a$;
 new:=$a$'count',count(*),'activeCount',count(*) filter(where coalesce(e.evaluation_reason,'') not like 'Cancelado · %'),'cancelledCount',count(*) filter(where coalesce(e.evaluation_reason,'') like 'Cancelado · %'))$a$;
 if position(old in s)=0 then raise exception 'V116 count anchor missing';end if;execute replace(s,old,new);
end $patch$;
commit;
