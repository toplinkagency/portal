-- Sign_Event_P1 / TLA Events V4.2
-- Safe rollout: never deletes events or registrations during this migration.
BEGIN;

ALTER TABLE public.registrations
 ADD COLUMN IF NOT EXISTS rules_accepted_at timestamptz,
 ADD COLUMN IF NOT EXISTS rules_fingerprint text;

COMMENT ON COLUMN public.registrations.rules_accepted_at
 IS 'Consentimento explícito confirmado no formulário antes da inscrição';
COMMENT ON COLUMN public.registrations.rules_fingerprint
 IS 'MD5 do texto do regulamento do evento no momento do consentimento';

-- Authenticated super admin only. Hard delete is restricted to
-- non-archived/non-completed events without ANY registration history.
CREATE OR REPLACE FUNCTION public.tla_v42_delete_draft_event(
 p_event_id uuid,p_confirm_slug text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $v42$
DECLARE
 v_actor uuid := auth.uid();
 v_slug text;
 v_name text;
 v_status text;
 v_archived timestamptz;
BEGIN
 IF v_actor IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.admin_users a
   WHERE a.user_id=v_actor AND a.is_active=true
     AND a.role='super_admin' AND a.account_status='active'
 ) THEN RAISE EXCEPTION 'Apenas o Super Administrador pode excluir eventos'
   USING ERRCODE='42501'; END IF;

 SELECT e.slug,e.name,e.status,e.archived_at
 INTO v_slug,v_name,v_status,v_archived
 FROM public.events e
 WHERE e.id=p_event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado'; END IF;
 IF v_status='completed' OR v_archived IS NOT NULL THEN
   RAISE EXCEPTION 'Evento concluído/arquivado: a exclusão definitiva está bloqueada';
 END IF;
 IF p_confirm_slug IS DISTINCT FROM v_slug THEN
   RAISE EXCEPTION 'Confirmação inválida: digite exatamente o identificador do evento';
 END IF;
 IF EXISTS(SELECT 1 FROM public.registrations WHERE event_id=p_event_id) THEN
   RAISE EXCEPTION 'Evento com histórico de inscrições: exclua apenas através de arquivamento';
 END IF;
 -- Foreign keys on groups/slots/access/permissions cascade. Audit records
 -- are kept via ON DELETE SET NULL and this log records who deleted.
 DELETE FROM public.events WHERE id=p_event_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(NULL,v_actor,'draft_event_deleted','event',p_event_id,
   jsonb_build_object('name',v_name,'slug',v_slug,'previous_status',v_status));
 RETURN jsonb_build_object('success',true,'deleted_event_id',p_event_id);
END
$v42$;

-- Global group status control; the underlying schema still uses "round"
-- for compatibility. UI labels are all "Grupo".
CREATE OR REPLACE FUNCTION public.tla_v42_bulk_group_status(
 p_event_id uuid,p_open boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $v42$
DECLARE
 v_actor uuid := auth.uid();
 v_event_status text;
 v_archived timestamptz;
 v_changed integer;
 v_total integer;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão para este evento' USING ERRCODE='42501'; END IF;
 IF p_open IS NULL THEN RAISE EXCEPTION 'Estado de grupos inválido'; END IF;
 SELECT status,archived_at INTO v_event_status,v_archived
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_archived IS NOT NULL THEN RAISE EXCEPTION 'Evento indisponível'; END IF;
 IF p_open AND v_event_status<>'open' THEN
   RAISE EXCEPTION 'Abra o evento antes de abrir os grupos';
 END IF;

 UPDATE public.event_rounds r
 SET status=CASE WHEN p_open THEN 'open' ELSE 'closed' END
 WHERE r.event_id=p_event_id
   AND r.status IS DISTINCT FROM CASE WHEN p_open THEN 'open' ELSE 'closed' END;
 GET DIAGNOSTICS v_changed=ROW_COUNT;
 SELECT count(*) INTO v_total FROM public.event_rounds WHERE event_id=p_event_id;
 IF v_total=0 THEN RAISE EXCEPTION 'Configure os grupos primeiro'; END IF;

 IF v_changed>0 THEN
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(p_event_id,v_actor,'bulk_group_status_changed','event',p_event_id,
     jsonb_build_object('is_open',p_open,'groups_changed',v_changed));
 END IF;
 RETURN jsonb_build_object('success',true,'groups_processed',v_total,
   'groups_changed',v_changed,'is_open',p_open);
END
$v42$;

-- A single action by category opens *all* groups and TLA/Sponsor/Public
-- category availability atomically. Closing a category does not close
-- groups needed by other categories.
CREATE OR REPLACE FUNCTION public.tla_v42_bulk_category(
 p_event_id uuid,p_category text,p_is_open boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $v42$
DECLARE
 v_actor uuid := auth.uid();
 v_cat text := lower(btrim(p_category));
 v_status text;
 v_gate boolean;
 v_archived timestamptz;
 v_changed integer:=0;
 v_groups integer;
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão para este evento' USING ERRCODE='42501'; END IF;
 IF v_cat IS NULL OR v_cat NOT IN ('tla','sponsor','public') OR p_is_open IS NULL
 THEN RAISE EXCEPTION 'Categoria inválida'; END IF;

 SELECT status,registration_enabled,archived_at INTO v_status,v_gate,v_archived
 FROM public.events WHERE id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_archived IS NOT NULL THEN RAISE EXCEPTION 'Evento indisponível'; END IF;
 IF p_is_open AND v_status<>'open' THEN
   RAISE EXCEPTION 'Abra o evento antes de abrir inscrições';
 END IF;
 IF p_is_open AND v_gate IS DISTINCT FROM true THEN
   UPDATE public.events
   SET registration_enabled=true,updated_at=now()
   WHERE id=p_event_id;
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(p_event_id,v_actor,'registration_gate_changed','event',p_event_id,
     jsonb_build_object('before',false,'after',true,'via','bulk_category_open'));
 END IF;

 SELECT count(*) INTO v_groups FROM public.event_rounds WHERE event_id=p_event_id;
 IF v_groups=0 THEN RAISE EXCEPTION 'Configure os grupos primeiro'; END IF;

 IF p_is_open THEN
   UPDATE public.event_rounds SET status='open'
   WHERE event_id=p_event_id AND status='closed';
 END IF;

 INSERT INTO public.round_category_access (round_id,category,is_open,updated_at)
 SELECT r.id,v_cat,p_is_open,now()
 FROM public.event_rounds r WHERE r.event_id=p_event_id
 ON CONFLICT(round_id,category) DO UPDATE
 SET is_open=EXCLUDED.is_open,updated_at=EXCLUDED.updated_at
 WHERE public.round_category_access.is_open IS DISTINCT FROM EXCLUDED.is_open;
 GET DIAGNOSTICS v_changed=ROW_COUNT;

 IF v_changed>0 THEN
   INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(p_event_id,v_actor,
     CASE WHEN p_is_open THEN 'bulk_category_opened' ELSE 'bulk_category_closed' END,
     'event',p_event_id,
     jsonb_build_object('category',v_cat,'groups_total',v_groups,'changed',v_changed));
 END IF;
 RETURN jsonb_build_object('success',true,'category',v_cat,
   'is_open',p_is_open,'groups_processed',v_groups,'categories_changed',v_changed);
END
$v42$;

-- Internal entrypoint for the public Edge Function. Only service_role
-- may execute it; consent is enforced and stored within the same SQL transaction.
CREATE OR REPLACE FUNCTION public.tla_v42_register_with_consent(
 p_event_id uuid,p_round_id uuid,p_category text,p_name text,
 p_poppo_id text,p_flagged boolean,p_rules_accepted boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $v42$
DECLARE
 v_registration jsonb;
 v_rules text;
 v_id uuid;
BEGIN
 IF p_rules_accepted IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'É obrigatório aceitar o regulamento';
 END IF;

 SELECT coalesce(nullif(btrim(e.rules),''),
   'Uma inscrição ativa por ID Poppo em cada evento. Após a confirmação, não é possível alterar, cancelar ou trocar de grupo.')
 INTO v_rules FROM public.events e WHERE id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado'; END IF;

 v_registration := public.tla_register_internal(
   p_event_id,p_round_id,p_category,p_name,p_poppo_id,p_flagged
 );
 v_id:=(v_registration->>'registration_id')::uuid;
 UPDATE public.registrations SET
   rules_accepted_at=now(),
   rules_fingerprint=md5(v_rules)
 WHERE id=v_id AND event_id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Não foi possível registrar o consentimento'; END IF;
 RETURN v_registration;
END
$v42$;

-- Avoid default PUBLIC execution of privileged SECURITY DEFINER RPCs.
REVOKE ALL ON FUNCTION public.tla_v42_delete_draft_event(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v42_bulk_group_status(uuid,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v42_bulk_category(uuid,text,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_v42_register_with_consent(uuid,uuid,text,text,text,boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v42_delete_draft_event(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v42_bulk_group_status(uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v42_bulk_category(uuid,text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v42_register_with_consent(uuid,uuid,text,text,text,boolean,boolean) TO service_role;

-- All status changes are atomic with an audit record. Never change the sole
-- Super Admin, including when authenticated callers manipulate RPC arguments.
CREATE OR REPLACE FUNCTION public.tla_v42_set_admin_status(
 p_target_user_id uuid,p_next_status text,p_reason text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $v42$
DECLARE
 v_actor uuid := auth.uid();
 v_role text;
 v_previous text;
 v_must_change boolean;
 v_username text;
 v_name text;
 v_next text;
 v_active boolean;
 v_reason text := nullif(btrim(p_reason),'');
BEGIN
 IF v_actor IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.admin_users
   WHERE user_id=v_actor AND role='super_admin' AND is_active=true
     AND account_status='active' AND must_change_password=false
 ) THEN
   RAISE EXCEPTION 'Acesso exclusivo ao Super Administrador' USING ERRCODE='42501';
 END IF;
 IF p_target_user_id IS NULL OR p_target_user_id=v_actor
    OR p_next_status IS NULL OR p_next_status NOT IN ('active','suspended','blocked')
    OR length(coalesce(v_reason,'')) NOT BETWEEN 5 AND 500
 THEN RAISE EXCEPTION 'Estado ou motivo inválido'; END IF;
 SELECT role,account_status,must_change_password,username,display_name
 INTO v_role,v_previous,v_must_change,v_username,v_name
 FROM public.admin_users WHERE user_id=p_target_user_id FOR UPDATE;
 IF NOT FOUND OR v_role<>'organizer' THEN
   RAISE EXCEPTION 'Conta de administrador não elegível';
 END IF;

 IF p_next_status='active' THEN
   -- Activation never bypasses a temporary password / mandatory password change.
   v_next:= CASE WHEN v_must_change THEN 'pending_password' ELSE 'active' END;
   v_active:=NOT v_must_change;
 ELSE
   v_next:=p_next_status;
   v_active:=false;
 END IF;
 IF v_previous=v_next THEN
   RETURN jsonb_build_object('success',true,'changed',false,
       'account_status',v_next,'is_active',v_active);
 END IF;

 UPDATE public.admin_users
 SET account_status=v_next,is_active=v_active
 WHERE user_id=p_target_user_id AND role='organizer';
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,details)
 VALUES(v_actor,'admin_status_changed','admin_user',p_target_user_id,
   jsonb_build_object('username',v_username,'display_name',v_name,
     'previous_status',v_previous,'new_status',v_next,
     'is_active',v_active,'reason',v_reason));
 RETURN jsonb_build_object('success',true,'changed',true,
   'account_status',v_next,'is_active',v_active);
END
$v42$;

REVOKE ALL ON FUNCTION public.tla_v42_set_admin_status(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v42_set_admin_status(uuid,text,text) TO authenticated;

COMMIT;
