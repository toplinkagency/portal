-- TLA 5.7.7: private reminders, optimistic revisions and durable due state.
begin;
create table tla_notes.reminders(
 id uuid primary key,
 owner_id uuid not null,
 document_id uuid not null,
 task_id uuid,
 due_at timestamptz not null,
 timezone text not null,
 status text not null default 'pending' check(status in ('pending','due','completed','cancelled')),
 revision bigint not null default 1 check(revision>0),
 notified_at timestamptz,
 read_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(owner_id,document_id) references tla_notes.documents(owner_id,id) on delete cascade
);
create index notes_reminders_due_idx on tla_notes.reminders(due_at,id) where status='pending';
create index notes_reminders_owner_idx on tla_notes.reminders(owner_id,status,due_at,id);
create unique index notes_reminders_active_target_idx on tla_notes.reminders(owner_id,document_id,coalesce(task_id,'00000000-0000-0000-0000-000000000000'::uuid)) where status in ('pending','due');
alter table tla_notes.reminders enable row level security;
revoke all on tla_notes.reminders from public,anon,authenticated;

create function tla_notes.reminder_task(p_content jsonb,p_task uuid) returns jsonb
language sql immutable set search_path='' as $$
 select n from jsonb_path_query(p_content,'strict $.** ? (@.type == "taskItem")','{}'::jsonb,true) n where n->'attrs'->>'id'=p_task::text limit 1
$$;
create function tla_notes.reminder_eligible(p_content jsonb,p_task uuid) returns boolean
language sql immutable set search_path='' as $$
 select p_task is null or coalesce((tla_notes.reminder_task(p_content,p_task)->'attrs'->>'checked')='false',false)
$$;

-- Idempotent scheduler: one durable notification state per reminder cycle.
-- A completed/deleted task or archived/trashed note is suspended by the eligibility predicate.
create function tla_notes.process_reminders(p_owner uuid default null) returns integer
language plpgsql security invoker set search_path='' as $$
declare v_count integer;
begin
 if not exists(select 1 from tla_notes.settings where singleton and enabled) then return 0;end if;
 with due as (
  select r.id from tla_notes.reminders r join tla_notes.documents d on d.owner_id=r.owner_id and d.id=r.document_id
  join public.admin_users a on a.user_id=r.owner_id
  where r.status='pending' and r.due_at<=statement_timestamp() and (p_owner is null or r.owner_id=p_owner)
    and d.archived_at is null and d.deleted_at is null and tla_notes.reminder_eligible(d.content,r.task_id)
    and a.is_active and a.account_status='active' and not a.must_change_password and a.role in ('organizer','super_admin')
  order by r.due_at,r.id limit 500 for update of r skip locked
 )
 update tla_notes.reminders r set status='due',notified_at=statement_timestamp(),read_at=null,revision=r.revision+1,updated_at=clock_timestamp()
 from due where r.id=due.id;
 get diagnostics v_count=row_count;return v_count;
end $$;

create function public.tla_notes_reminders(p_document uuid default null,p_limit int default 100,p_offset int default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_items jsonb; v_unread bigint;
begin
 if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 100000 then raise invalid_parameter_value;end if;
 if p_document is not null and not exists(select 1 from tla_notes.documents where id=p_document and owner_id=v_owner) then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
 perform tla_notes.process_reminders(v_owner);
 select count(*) into v_unread from tla_notes.reminders r join tla_notes.documents d on d.owner_id=r.owner_id and d.id=r.document_id
 where r.owner_id=v_owner and r.status='due' and r.read_at is null and d.archived_at is null and d.deleted_at is null and tla_notes.reminder_eligible(d.content,r.task_id);
 select coalesce(jsonb_agg(to_jsonb(q) order by q.priority,q.due_at,q.id),'[]'::jsonb) into v_items from (
  select r.id,r.document_id,r.task_id,r.due_at,r.timezone,r.status,r.revision,r.read_at,r.notified_at,d.title,
   case when r.task_id is not null then left(tla_notes.plain_text(tla_notes.reminder_task(d.content,r.task_id)),240) end as task_label,
   (d.archived_at is not null or d.deleted_at is not null or not tla_notes.reminder_eligible(d.content,r.task_id)) as suspended,
   case r.status when 'due' then 0 when 'pending' then 1 else 2 end as priority
  from tla_notes.reminders r join tla_notes.documents d on d.owner_id=r.owner_id and d.id=r.document_id
  where r.owner_id=v_owner and (p_document is null or r.document_id=p_document)
  order by priority,r.due_at,r.id limit p_limit offset p_offset
 ) q;
 return jsonb_build_object('items',v_items,'unread',v_unread);
end $$;

create function public.tla_notes_reminder(p_action text,p_id uuid,p_expected bigint default null,p_document uuid default null,p_task uuid default null,p_due timestamptz default null,p_timezone text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.reminders%rowtype; v_doc tla_notes.documents%rowtype;
begin
 if p_id is null or p_action is null or p_action not in ('create','snooze','complete','cancel','read') then raise invalid_parameter_value;end if;
 if p_action in ('create','snooze') and (p_due is null or p_due<=statement_timestamp() or p_due>statement_timestamp()+interval '10 years' or p_timezone is null or not exists(select 1 from pg_timezone_names where name=p_timezone)) then raise invalid_parameter_value;end if;
 if p_action='create' then
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text,57730));
  select * into v_row from tla_notes.reminders where owner_id=v_owner and id=p_id;
  if found then
   if v_row.document_id is distinct from p_document or v_row.task_id is distinct from p_task or v_row.due_at is distinct from p_due or v_row.timezone is distinct from p_timezone then raise invalid_parameter_value;end if;
   return jsonb_build_object('status','saved','reminder',to_jsonb(v_row)-'owner_id');
  end if;
  select * into v_doc from tla_notes.documents where owner_id=v_owner and id=p_document for share;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
  if v_doc.archived_at is not null or v_doc.deleted_at is not null or p_task='00000000-0000-0000-0000-000000000000'::uuid or not tla_notes.reminder_eligible(v_doc.content,p_task) then raise invalid_parameter_value;end if;
  if (select count(*) from tla_notes.reminders where owner_id=v_owner)>=5000 then raise exception using errcode='22023',message='TLA_NOTES_REMINDER_LIMIT';end if;
  insert into tla_notes.reminders(id,owner_id,document_id,task_id,due_at,timezone) values(p_id,v_owner,p_document,p_task,p_due,p_timezone) returning * into v_row;
 else
  select * into v_row from tla_notes.reminders where owner_id=v_owner and id=p_id for update;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
  if p_expected is null or p_expected<>v_row.revision then return jsonb_build_object('status','conflict','revision',v_row.revision);end if;
  if v_row.status not in ('pending','due') or (p_action='read' and v_row.status<>'due') then return jsonb_build_object('status','inactive','revision',v_row.revision);end if;
  if p_action='snooze' then
   select * into v_doc from tla_notes.documents where owner_id=v_owner and id=v_row.document_id;
   if v_doc.archived_at is not null or v_doc.deleted_at is not null or not tla_notes.reminder_eligible(v_doc.content,v_row.task_id) then return jsonb_build_object('status','inactive','revision',v_row.revision);end if;
  end if;
  if p_action='read' and v_row.read_at is not null then return jsonb_build_object('status','saved','reminder',to_jsonb(v_row)-'owner_id');end if;
  update tla_notes.reminders set
   status=case p_action when 'snooze' then 'pending' when 'complete' then 'completed' when 'cancel' then 'cancelled' else status end,
   due_at=case when p_action='snooze' then p_due else due_at end,
   timezone=case when p_action='snooze' then p_timezone else timezone end,
   notified_at=case when p_action='snooze' then null else notified_at end,
   read_at=case when p_action='snooze' then null when p_action='read' then clock_timestamp() else read_at end,
   revision=revision+1,updated_at=clock_timestamp()
  where owner_id=v_owner and id=p_id returning * into v_row;
 end if;
 return jsonb_build_object('status','saved','reminder',to_jsonb(v_row)-'owner_id');
end $$;

revoke all on function tla_notes.reminder_task(jsonb,uuid),tla_notes.reminder_eligible(jsonb,uuid),tla_notes.process_reminders(uuid) from public,anon,authenticated;
revoke all on function public.tla_notes_reminders(uuid,int,int),public.tla_notes_reminder(text,uuid,bigint,uuid,uuid,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.tla_notes_reminders(uuid,int,int),public.tla_notes_reminder(text,uuid,bigint,uuid,uuid,timestamptz,text) to authenticated;
commit;
