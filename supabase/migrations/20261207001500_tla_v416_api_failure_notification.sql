-- V4.16: a failed GitHub refresh must preserve the previous capacity snapshot
-- while still emitting exactly one Super Admin alert for an outage transition.
CREATE OR REPLACE FUNCTION public.tla_github_capacity_commit(
 p_snapshot jsonb, p_levels jsonb, p_error text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_metric text; v_new text; v_old text; v_title text;
BEGIN
 UPDATE public.tla_github_capacity_state
 SET snapshot=COALESCE(p_snapshot,snapshot),
     sampled_at=CASE WHEN p_snapshot IS NULL THEN sampled_at ELSE pg_catalog.now() END,
     last_error=CASE WHEN p_error IS NULL THEN NULL ELSE pg_catalog.left(p_error,200) END,
     lock_until=NULL,
     updated_at=pg_catalog.now()
 WHERE id=1;
 IF p_levels IS NULL THEN RETURN; END IF;
 FOR v_metric,v_new IN SELECT key,value#>>'{}' FROM pg_catalog.jsonb_each(p_levels) LOOP
   IF v_metric NOT IN ('repository','pagesSite','cache','github_unavailable')
     OR v_new NOT IN ('normal','attention','elevated','critical','unavailable') THEN CONTINUE; END IF;
   IF p_snapshot IS NULL AND v_metric<>'github_unavailable' THEN CONTINUE; END IF;
   SELECT level INTO v_old FROM public.tla_github_capacity_alert_state WHERE metric=v_metric FOR UPDATE;
   IF v_old IS NOT DISTINCT FROM v_new THEN CONTINUE; END IF;
   INSERT INTO public.tla_github_capacity_alert_state(metric,level,changed_at)
   VALUES(v_metric,v_new,pg_catalog.now())
   ON CONFLICT(metric) DO UPDATE SET level=EXCLUDED.level,changed_at=EXCLUDED.changed_at;
   UPDATE public.tla_github_capacity_notifications SET read_at=pg_catalog.now()
    WHERE metric=v_metric AND read_at IS NULL;
   IF v_new NOT IN ('attention','elevated','critical') THEN CONTINUE; END IF;
   v_title=CASE v_metric
     WHEN 'repository' THEN 'GitHub — Armazenamento próximo do limite'
     WHEN 'pagesSite' THEN 'GitHub Pages — Capacidade elevada'
     WHEN 'cache' THEN 'GitHub Actions — Cache próxima da capacidade configurada'
     ELSE 'GitHub — Não foi possível atualizar os indicadores' END;
   INSERT INTO public.tla_github_capacity_notifications(recipient_user_id,metric,level,title)
   SELECT a.user_id,v_metric,v_new,v_title FROM public.admin_users a
    WHERE a.role='super_admin' AND a.is_active=true
      AND a.account_status='active' AND a.must_change_password=false;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.tla_github_capacity_commit(jsonb,jsonb,text)
 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tla_github_capacity_commit(jsonb,jsonb,text) TO service_role;
