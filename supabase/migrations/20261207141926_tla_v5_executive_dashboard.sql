-- Read-only dashboard for the authenticated administrator. The caller supplies
-- only a date window; identity, role and event membership come from the server.
CREATE OR REPLACE FUNCTION public.tla_v5_dashboard(
  p_period text DEFAULT 'next7', p_from date DEFAULT NULL, p_to date DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $dashboard$
DECLARE
  v_role text;
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_start date;
  v_end date;
  v_result jsonb;
BEGIN
  SELECT role INTO v_role FROM public.admin_users
  WHERE user_id = auth.uid() AND is_active AND account_status = 'active'
    AND NOT must_change_password AND role IN ('organizer','super_admin');
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Sessão administrativa indisponível' USING ERRCODE='42501';
  END IF;
  CASE p_period
    WHEN 'today' THEN v_start := v_today; v_end := v_today;
    WHEN 'next7' THEN v_start := v_today; v_end := v_today + 6;
    WHEN 'next30' THEN v_start := v_today; v_end := v_today + 29;
    WHEN 'last7' THEN v_start := v_today - 6; v_end := v_today;
    WHEN 'last30' THEN v_start := v_today - 29; v_end := v_today;
    WHEN 'month' THEN v_start := date_trunc('month',v_today)::date;
      v_end := (v_start + interval '1 month' - interval '1 day')::date;
    WHEN 'all' THEN v_start := NULL; v_end := NULL;
    WHEN 'custom' THEN
      IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
        RAISE EXCEPTION 'Intervalo de datas inválido' USING ERRCODE='22023';
      END IF;
      v_start := p_from; v_end := p_to;
    ELSE RAISE EXCEPTION 'Período inválido' USING ERRCODE='22023';
  END CASE;

  WITH scoped AS MATERIALIZED (
    SELECT e.id, e.name, e.event_date AS day, e.status, e.archived_at IS NOT NULL AS archived
    FROM public.events e
    WHERE v_role='super_admin' OR (e.archived_at IS NULL AND public.tla_can_manage_event(e.id))
  ), reg AS (
    SELECT r.event_id, count(*) FILTER (WHERE r.status='confirmed') AS confirmed,
      count(*) FILTER (WHERE r.status='pending') AS pending,
      count(*) FILTER (WHERE r.status='confirmed' AND r.category='tla') AS tla,
      count(*) FILTER (WHERE r.status='confirmed' AND r.category='sponsor') AS sponsor,
      count(*) FILTER (WHERE r.status='confirmed' AND r.category='public') AS general
    FROM public.registrations r JOIN scoped e ON e.id=r.event_id
    WHERE r.status IN ('confirmed','pending') GROUP BY r.event_id
  ), rounds AS (
    SELECT r.event_id, sum(r.capacity) AS capacity, min(r.start_time) AS first_time
    FROM public.event_rounds r JOIN scoped e ON e.id=r.event_id GROUP BY r.event_id
  ), waiting AS (
    SELECT w.event_id, count(*) AS n FROM public.event_waitlist w
    JOIN scoped e ON e.id=w.event_id WHERE w.status='waiting' GROUP BY w.event_id
  ), facts AS MATERIALIZED (
    SELECT e.*, g.first_time,
      coalesce((s.metrics->>'capacity')::bigint,g.capacity,0) AS capacity,
      coalesce((s.metrics->>'confirmed')::bigint,r.confirmed,0) AS confirmed,
      coalesce((s.metrics->>'pending')::bigint,r.pending,0) AS pending,
      CASE WHEN s.metrics ? 'categories' THEN coalesce((s.metrics#>>'{categories,tla}')::bigint,0) ELSE coalesce(r.tla,0) END AS tla,
      CASE WHEN s.metrics ? 'categories' THEN coalesce((s.metrics#>>'{categories,sponsor}')::bigint,0) ELSE coalesce(r.sponsor,0) END AS sponsor,
      CASE WHEN s.metrics ? 'categories' THEN coalesce((s.metrics#>>'{categories,public}')::bigint,0) ELSE coalesce(r.general,0) END AS general,
      coalesce(w.n,0) AS waiting
    FROM scoped e LEFT JOIN reg r ON r.event_id=e.id LEFT JOIN rounds g ON g.event_id=e.id
    LEFT JOIN waiting w ON w.event_id=e.id
    LEFT JOIN public.tla_event_metric_snapshots s ON s.event_id=e.id AND e.archived
  ), period AS MATERIALIZED (
    SELECT * FROM facts WHERE v_start IS NULL OR day BETWEEN v_start AND v_end
  ), trend AS (
    SELECT (coalesce(r.reviewed_at,r.created_at) AT TIME ZONE 'America/Sao_Paulo')::date AS day
    FROM public.registrations r JOIN scoped e ON e.id=r.event_id
    WHERE r.status='confirmed' AND coalesce(r.reviewed_at,r.created_at) >=
      ((v_today-13)::timestamp AT TIME ZONE 'America/Sao_Paulo')
  ), work AS (
    SELECT id,name,day,pending,'pending' AS kind FROM facts WHERE NOT archived AND pending>0
    UNION ALL SELECT id,name,day,0,'archive' FROM facts
    WHERE v_role='super_admin' AND NOT archived AND status='completed'
  )
  SELECT jsonb_build_object(
    'as_of',now(),'from',v_start,'to',v_end,
    'totals',(SELECT jsonb_build_object('events',count(*),'confirmed',coalesce(sum(confirmed),0),
      'reserved',coalesce(sum(confirmed+pending),0),'capacity',coalesce(sum(capacity),0),
      'pending',coalesce(sum(pending) FILTER (WHERE NOT archived),0),'waiting',coalesce(sum(waiting) FILTER (WHERE NOT archived),0),
      'tla',coalesce(sum(tla),0),'sponsor',coalesce(sum(sponsor),0),'public',coalesce(sum(general),0)) FROM period),
    'events',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY day NULLS LAST,name,id) FROM period p),'[]'::jsonb),
    'operations',coalesce((SELECT jsonb_agg(to_jsonb(w) ORDER BY kind DESC,day NULLS LAST,name,id) FROM work w),'[]'::jsonb),
    'agenda',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY day,first_time NULLS LAST,name,id) FROM (
      SELECT id,name,day,first_time,status,capacity,confirmed,pending FROM facts
      WHERE NOT archived AND day>=v_today AND status IN ('open','paused','closed','draft')
      ORDER BY day,first_time NULLS LAST,name,id LIMIT 5) a),'[]'::jsonb),
    'trend',(SELECT jsonb_build_object('current',count(*) FILTER (WHERE day BETWEEN v_today-6 AND v_today),
      'previous',count(*) FILTER (WHERE day BETWEEN v_today-13 AND v_today-7)) FROM trend)
  ) INTO v_result;
  RETURN v_result;
END
$dashboard$;
REVOKE ALL ON FUNCTION public.tla_v5_dashboard(text,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tla_v5_dashboard(text,date,date) TO authenticated;
