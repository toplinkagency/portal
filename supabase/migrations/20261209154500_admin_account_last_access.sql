-- Account management reads only the most recent evidence for each active account.
create function public.tla_admin_account_last_access()
returns table (account_id uuid, accessed_at timestamptz, access_source text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tla_session_allowed() or not exists (
    select 1 from public.admin_users a where a.user_id = auth.uid()
      and a.role = 'super_admin' and a.is_active and a.account_status = 'active'
      and not a.must_change_password
  ) then
    raise exception 'Acesso reservado ao Super Admin.' using errcode = '42501';
  end if;
  return query
    with activity as (
      select d.owner_id, max(d.active_at) as latest
      from tla_security.devices d
      where d.active_at > d.started_at and d.started_at > statement_timestamp() - interval '720 hours'
      group by d.owner_id
    )
    select a.user_id, coalesce(v.latest, u.last_sign_in_at),
      case when v.latest is not null then 'activity' when u.last_sign_in_at is not null then 'login' else 'none' end
    from public.admin_users a
    left join activity v on v.owner_id = a.user_id
    left join auth.users u on u.id = a.user_id
    where a.is_active and a.account_status = 'active' and a.role in ('organizer','super_admin');
end;
$$;
revoke all on function public.tla_admin_account_last_access() from public, anon, authenticated;
grant execute on function public.tla_admin_account_last_access() to authenticated;
