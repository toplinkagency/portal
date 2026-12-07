-- TLA Events V4.16 | GitHub capacity monitoring, cache and alerts.
-- Applies only to monitoring; existing events, permission tables, RLS and backups untouched.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE TABLE IF NOT EXISTS public.tla_github_capacity_state (
 id smallint PRIMARY KEY DEFAULT 1 CHECK (id=1),
 snapshot jsonb,
 sampled_at timestamptz,
 last_attempt_at timestamptz,
 lock_until timestamptz,
 last_error text,
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.tla_github_capacity_state(id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.tla_github_capacity_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tla_github_capacity_state FROM PUBLIC, anon, authenticated;

-- Random scheduler credential remains in a database table inaccessible via anon/JWT
-- roles. It never appears in the cron job command or source repository.
CREATE TABLE IF NOT EXISTS public.tla_github_capacity_control (
 id smallint PRIMARY KEY CHECK(id=1),
 cron_key text NOT NULL CHECK(length(cron_key)>=40)
);
INSERT INTO public.tla_github_capacity_control(id,cron_key)
 SELECT 1, pg_catalog.encode(extensions.gen_random_bytes(32),'hex')
 WHERE NOT EXISTS(SELECT 1 FROM public.tla_github_capacity_control WHERE id=1);
ALTER TABLE public.tla_github_capacity_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tla_github_capacity_control FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.tla_github_capacity_alert_state (
 metric text PRIMARY KEY CHECK(metric IN ('repository','pagesSite','cache','github_unavailable')),
 level text NOT NULL CHECK(level IN ('normal','attention','elevated','critical','unavailable')),
 changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.tla_github_capacity_alert_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tla_github_capacity_alert_state FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.tla_github_capacity_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 recipient_user_id uuid NOT NULL REFERENCES public.admin_users(user_id) ON DELETE CASCADE,
 metric text NOT NULL,
 level text NOT NULL,
 title text NOT NULL CHECK(length(title)<=140),
 created_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz
);
CREATE INDEX IF NOT EXISTS tla_github_capacity_unread_idx
 ON public.tla_github_capacity_notifications(recipient_user_id,created_at DESC) WHERE read_at IS NULL;
ALTER TABLE public.tla_github_capacity_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tla_github_capacity_notifications FROM PUBLIC, anon, authenticated;

-- Two operations are restricted to the service_role used by the Edge Function.
-- The claim is atomic and limits both simultaneous and repeated GitHub fetches.
CREATE OR REPLACE FUNCTION public.tla_github_capacity_claim(p_force boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_claimed integer;
BEGIN
 UPDATE public.tla_github_capacity_state
 SET lock_until=pg_catalog.now()+interval '90 seconds',
     last_attempt_at=pg_catalog.now()
 WHERE id=1
   AND (lock_until IS NULL OR lock_until < pg_catalog.now())
   AND (last_attempt_at IS NULL OR last_attempt_at < pg_catalog.now()-interval '5 minutes')
   AND (
    snapshot IS NULL OR sampled_at IS NULL
    OR sampled_at < pg_catalog.now()-interval '60 minutes'
    OR (p_force AND sampled_at < pg_catalog.now()-interval '5 minutes')
   );
 GET DIAGNOSTICS v_claimed=ROW_COUNT;
 RETURN v_claimed=1;
END $$;
REVOKE ALL ON FUNCTION public.tla_github_capacity_claim(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tla_github_capacity_claim(boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.tla_github_capacity_commit(
 p_snapshot jsonb, p_levels jsonb, p_error text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_metric text; v_new text; v_old text; v_title text;
BEGIN
 -- Serializes snapshots and transition notifications in one database transaction.
 UPDATE public.tla_github_capacity_state
 SET snapshot=COALESCE(p_snapshot,snapshot),
     sampled_at=CASE WHEN p_snapshot IS NULL THEN sampled_at ELSE pg_catalog.now() END,
     last_error=CASE WHEN p_error IS NULL THEN NULL ELSE pg_catalog.left(p_error,200) END,
     lock_until=NULL,
     updated_at=pg_catalog.now()
 WHERE id=1;
 IF p_levels IS NULL OR p_snapshot IS NULL THEN RETURN; END IF;
 FOR v_metric,v_new IN SELECT key,value#>>'{}' FROM pg_catalog.jsonb_each(p_levels) LOOP
   IF v_metric NOT IN ('repository','pagesSite','cache','github_unavailable')
     OR v_new NOT IN ('normal','attention','elevated','critical','unavailable') THEN CONTINUE; END IF;
   SELECT level INTO v_old FROM public.tla_github_capacity_alert_state WHERE metric=v_metric FOR UPDATE;
   IF v_old IS NOT DISTINCT FROM v_new THEN CONTINUE; END IF;
   INSERT INTO public.tla_github_capacity_alert_state(metric,level,changed_at)
   VALUES(v_metric,v_new,pg_catalog.now())
   ON CONFLICT(metric) DO UPDATE SET level=EXCLUDED.level,changed_at=EXCLUDED.changed_at;
   -- Close notifications for a prior level or a recovered metric.
   UPDATE public.tla_github_capacity_notifications
   SET read_at=pg_catalog.now()
   WHERE metric=v_metric AND read_at IS NULL;
   IF v_new NOT IN ('attention','elevated','critical') THEN CONTINUE; END IF;
   v_title=CASE v_metric
     WHEN 'repository' THEN 'GitHub — Armazenamento próximo do limite'
     WHEN 'pagesSite' THEN 'GitHub Pages — Capacidade elevada'
     WHEN 'cache' THEN 'GitHub Actions — Cache próxima da capacidade configurada'
     ELSE 'GitHub — Não foi possível atualizar os indicadores' END;
   INSERT INTO public.tla_github_capacity_notifications(recipient_user_id,metric,level,title)
   SELECT a.user_id,v_metric,v_new,v_title
   FROM public.admin_users a WHERE a.role='super_admin' AND a.is_active=true
     AND a.account_status='active' AND a.must_change_password=false;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.tla_github_capacity_commit(jsonb,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_github_capacity_commit(jsonb,jsonb,text) TO service_role;

-- Cron invokes a server-only route. The secret never exists in frontend or cron SQL text.
CREATE OR REPLACE FUNCTION public.tla_github_capacity_tick()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_secret text;
BEGIN
 SELECT cron_key INTO v_secret FROM public.tla_github_capacity_control WHERE id=1;
 IF v_secret IS NULL THEN RETURN; END IF;
 PERFORM net.http_post(
   url:='https://zuhozwndujsnnxkrcopk.supabase.co/functions/v1/tla-github-capacity',
   headers:=pg_catalog.jsonb_build_object('Content-Type','application/json',
                'x-tla-cron-key',v_secret),
   body:='{"action":"refresh"}'::jsonb,
   timeout_milliseconds:=10000
 );
END $$;
REVOKE ALL ON FUNCTION public.tla_github_capacity_tick() FROM PUBLIC, anon, authenticated;
SELECT cron.schedule('tla-github-capacity-hourly','0 * * * *',
                     'SELECT public.tla_github_capacity_tick()');
