-- TLA Events V4.4 — self-service administrative display name,
-- pending approval summary and public Host ID.
-- Does not change existing event slots, registrations, password hashes or roles.
BEGIN;
CREATE OR REPLACE FUNCTION public.tla_v44_update_own_name(p_display_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE
 v_actor uuid := auth.uid();
 v_name text := nullif(btrim(p_display_name),'');
 v_old text;
 v_role text;
BEGIN
 IF v_actor IS NULL THEN
  RAISE EXCEPTION 'Sessão inválida' USING ERRCODE='42501';
 END IF;
 IF v_name IS NULL OR char_length(v_name) NOT BETWEEN 3 AND 80
    OR v_name ~ '[[:cntrl:]]' THEN
  RAISE EXCEPTION 'O nome deve ter entre 3 e 80 caracteres, sem caracteres de controlo';
 END IF;
 SELECT a.display_name,a.role INTO v_old,v_role
 FROM public.admin_users a WHERE a.user_id=v_actor
  AND a.role IN ('organizer','super_admin')
  AND a.is_active=true
  AND a.account_status='active'
  AND a.must_change_password=false FOR UPDATE;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'Conta não autorizada' USING ERRCODE='42501';
 END IF;
 IF v_old IS DISTINCT FROM v_name THEN
  UPDATE public.admin_users SET display_name=v_name WHERE user_id=v_actor;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,details)
  VALUES(v_actor,'admin_display_name_changed','admin_user',v_actor,
   jsonb_build_object('previous_name',v_old,'new_name',v_name,'role',v_role));
 END IF;
 RETURN jsonb_build_object('success',true,'display_name',v_name);
END $f$;

CREATE OR REPLACE FUNCTION public.tla_v44_pending_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $f$
DECLARE
 v_actor uuid:=auth.uid();
 v_role text;
 v_result jsonb;
BEGIN
 SELECT a.role INTO v_role FROM public.admin_users a
 WHERE a.user_id=v_actor AND a.role IN ('super_admin','organizer')
 AND a.is_active=true AND a.account_status='active'
 AND a.must_change_password=false;
 IF v_role IS NULL THEN
  RAISE EXCEPTION 'Sessão administrativa inválida' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(
    jsonb_build_object('event_id',x.event_id,
       'event_name',x.event_name,'pending_count',x.pending_count,
       'flagged_count',x.flagged_count)
    ORDER BY x.event_name), '[]'::jsonb)
 INTO v_result
 FROM (
  SELECT e.id event_id,e.name event_name,
   count(r.id) FILTER(WHERE r.status='pending') pending_count,
   count(r.id) FILTER(WHERE r.flagged_for_review AND r.status IN ('pending','confirmed')) flagged_count
  FROM public.events e
  LEFT JOIN public.registrations r ON r.event_id=e.id
  WHERE e.archived_at IS NULL
  AND (v_role='super_admin' OR EXISTS (
    SELECT 1 FROM public.event_permissions ep
    WHERE ep.event_id=e.id AND ep.user_id=v_actor AND ep.can_manage=true
  ))
  GROUP BY e.id,e.name
  HAVING count(r.id) FILTER(WHERE r.status='pending')>0
    OR count(r.id) FILTER(WHERE r.flagged_for_review AND r.status IN ('pending','confirmed'))>0
 ) x;
 RETURN v_result;
END $f$;

REVOKE ALL ON FUNCTION public.tla_v44_update_own_name(text)
 FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v44_pending_summary()
 FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v44_update_own_name(text)
 TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v44_pending_summary()
 TO authenticated;

-- Existing public snapshot function gets one additional read-only field.
CREATE OR REPLACE FUNCTION public.tla_get_event_snapshot(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT jsonb_build_object(
        'id', e.id,
        'name', e.name,
        'slug', e.slug,
        'description', e.description,
        'event_date', e.event_date,
        'timezone', e.timezone_name,
        'status', e.status,
        'registration_enabled',e.registration_enabled,
        'host_name', e.host_name,
        'host_poppo_id', e.host_poppo_id,
        'prizes', e.prize_description,
        'sponsors', e.sponsors,
        'rules', e.rules,
        'whatsapp_url', e.whatsapp_url,

        'rounds', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', r.id,
                        'number', r.round_number,
                        'start_time', r.start_time,
                        'capacity', r.capacity,
                        'status', r.status,

                        'categories', (
                            SELECT jsonb_agg(
                                jsonb_build_object(
                                    'category', cat.category,

                                    'total', (
                                        SELECT COUNT(*)
                                        FROM public.event_slots s
                                        WHERE s.round_id = r.id
                                          AND s.category = cat.category
                                    ),

                                    'available', (
                                        SELECT COUNT(*)
                                        FROM public.event_slots s
                                        WHERE s.round_id = r.id
                                          AND s.category = cat.category
                                          AND s.status = 'available'
                                          AND NOT EXISTS (
                                              SELECT 1
                                              FROM public.registrations reg
                                              WHERE reg.slot_id = s.id
                                                AND reg.status IN (
                                                    'pending',
                                                    'confirmed'
                                                )
                                          )
                                    ),

                                    'registration_open',
                                    (
                                        e.status = 'open' AND e.registration_enabled = TRUE
                                        AND r.status = 'open'
                                        AND COALESCE(
                                            (
                                                SELECT a.is_open
                                                FROM public.round_category_access a
                                                WHERE a.round_id = r.id
                                                  AND a.category = cat.category
                                            ),
                                            FALSE
                                        )
                                    )
                                )
                                ORDER BY cat.sort_order
                            )
                            FROM (
                                VALUES
                                    ('tla'::TEXT, 1),
                                    ('sponsor'::TEXT, 2),
                                    ('public'::TEXT, 3)
                            ) AS cat(category, sort_order)
                        )
                    )
                    ORDER BY r.round_number
                )
                FROM public.event_rounds r
                WHERE r.event_id = e.id
            ),
            '[]'::jsonb
        )
    )

    FROM public.events e

    WHERE e.slug = lower(btrim(p_slug))
      AND e.archived_at IS NULL
      AND e.status IN (
          'open',
          'paused',
          'closed',
          'completed'
      );
$function$
;

COMMIT;
