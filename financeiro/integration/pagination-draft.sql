-- Development only. Bounded keyset pagination for expenses/agenda; historical reports retain full snapshot for now.
begin;
create index finance_expenses_activity_id on tla_finance.expenses(activity_date desc,id desc);
create index finance_expenses_beneficiary_activity_id on tla_finance.expenses(beneficiary_id,activity_date desc,id desc);
create index finance_payments_date_id on tla_finance.payments(paid_date,id);
create function public.tla_finance_expense_page(p_view text,p_month date default null,p_beneficiary uuid default null,p_query text default '',p_cursor_date date default null,p_cursor_id uuid default null,p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_items jsonb;v_count integer;v_last jsonb;v_query text:=lower(btrim(coalesce(p_query,'')));v_today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
 perform tla_finance.assert_super_admin();
 if p_view is null or p_view not in ('expenses','agenda') or p_limit is null or p_limit not between 1 and 100 or length(v_query)>200 or (p_cursor_date is null)<>(p_cursor_id is null) or (p_month is not null and extract(day from p_month)<>1) then raise invalid_parameter_value;end if;
 with selected as materialized (
  select e.id,e.activity_date from tla_finance.expenses e
  where (p_month is null or (e.activity_date>=p_month and e.activity_date<p_month+interval '1 month'))
  and (p_beneficiary is null or e.beneficiary_id=p_beneficiary)
  and (v_query='' or strpos(lower(concat_ws(' ',e.beneficiary_name,e.purpose,e.poppo_id,e.event_reference)),v_query)>0)
  and (p_view<>'agenda' or (e.activity_date>=v_today and e.work_state='pending'))
  and (p_cursor_date is null or (p_view='agenda' and (e.activity_date,e.id)>(p_cursor_date,p_cursor_id)) or (p_view='expenses' and (e.activity_date,e.id)<(p_cursor_date,p_cursor_id)))
  order by case when p_view='agenda' then e.activity_date end asc,case when p_view='agenda' then e.id end asc,
   case when p_view='expenses' then e.activity_date end desc,case when p_view='expenses' then e.id end desc
  limit p_limit+1
 ), ranked as (select *,row_number() over(order by case when p_view='agenda' then activity_date end asc,case when p_view='agenda' then id end asc,case when p_view='expenses' then activity_date end desc,case when p_view='expenses' then id end desc) rn from selected)
 select coalesce(jsonb_agg(tla_finance.expense_json(id) order by rn) filter(where rn<=p_limit),'[]'::jsonb),count(*) into v_items,v_count from ranked;
 if v_count>p_limit then v_last:=v_items->(p_limit-1);end if;
 return jsonb_build_object('items',v_items,'next',case when v_last is null then null else jsonb_build_object('date',v_last->>'activityDate','id',v_last->>'id') end);
end $$;
revoke all on function public.tla_finance_expense_page(text,date,uuid,text,date,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_expense_page(text,date,uuid,text,date,uuid,integer) to authenticated;
commit;
