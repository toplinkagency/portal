-- Isolated fixed-window limits for withdrawal requests; lookup quotas remain independent.
CREATE TABLE tla_withdrawal.rate_limits (
  scope text NOT NULL CHECK (scope IN ('event','visitor','poppo','visitor_global')),
  bucket_key text NOT NULL,
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts>0),
  PRIMARY KEY(scope,bucket_key,window_start)
);
ALTER TABLE tla_withdrawal.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tla_withdrawal.rate_limits FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX tla_withdrawal_rate_expiry ON tla_withdrawal.rate_limits(window_start);

CREATE FUNCTION public.tla_v576_check_rate_limit(p_event_id uuid,p_visitor_digest text,p_poppo_digest text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_now timestamptz:=clock_timestamp(); v_scope text; v_key text;
 v_window timestamptz; v_limit int; v_attempts int;
BEGIN
 IF p_event_id IS NULL OR p_visitor_digest IS NULL OR p_visitor_digest !~ '^[a-f0-9]{64}$'
    OR p_poppo_digest IS NULL OR p_poppo_digest !~ '^[a-f0-9]{64}$' THEN RAISE invalid_parameter_value; END IF;
 IF NOT EXISTS(SELECT 1 FROM tla_withdrawal.control WHERE singleton AND enabled) THEN RETURN true; END IF;
 -- Avoid allocating permanent buckets for arbitrary nonexistent event UUIDs.
 IF NOT EXISTS(SELECT 1 FROM public.events WHERE id=p_event_id) THEN RETURN true; END IF;
 FOR v_scope,v_key,v_window,v_limit IN
   SELECT 'event'::text,p_event_id::text,date_bin(interval '1 minute',v_now,'2000-01-01'::timestamptz),120
   UNION ALL SELECT 'visitor',p_event_id::text||':'||p_visitor_digest,date_bin(interval '10 minutes',v_now,'2000-01-01'::timestamptz),20
   UNION ALL SELECT 'poppo',p_event_id::text||':'||p_poppo_digest,date_bin(interval '10 minutes',v_now,'2000-01-01'::timestamptz),3
   UNION ALL SELECT 'visitor_global',p_visitor_digest,date_bin(interval '10 minutes',v_now,'2000-01-01'::timestamptz),60
 LOOP
   v_attempts:=NULL;
   INSERT INTO tla_withdrawal.rate_limits AS q(scope,bucket_key,window_start,attempts)
   VALUES(v_scope,v_key,v_window,1)
   ON CONFLICT(scope,bucket_key,window_start) DO UPDATE
     SET attempts=q.attempts+1 WHERE q.attempts<v_limit
   RETURNING attempts INTO v_attempts;
   IF v_attempts IS NULL THEN RETURN false; END IF;
 END LOOP;
 -- Bounded cleanup, without storing raw IPs or Poppo IDs.
 DELETE FROM tla_withdrawal.rate_limits WHERE ctid IN
   (SELECT ctid FROM tla_withdrawal.rate_limits WHERE window_start<v_now-interval '1 day'
    ORDER BY window_start LIMIT 100 FOR UPDATE SKIP LOCKED);
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.tla_v576_check_rate_limit(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tla_v576_check_rate_limit(uuid,text,text) TO service_role;

-- Called exclusively after the existing CAPTCHA and lookup rate-limit checks.
-- A newly active participation always takes precedence over old requests.
CREATE FUNCTION public.tla_v576_lookup_withdrawal(p_event_id uuid,p_poppo_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_reg uuid; v_wait uuid; v_result jsonb; v_id text:=btrim(p_poppo_id);
BEGIN
 IF v_id IS NULL OR v_id !~ '^[0-9]{1,30}$' THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.events WHERE id=p_event_id AND archived_at IS NULL
    AND status IN ('open','paused','closed')) THEN RETURN NULL; END IF;
 SELECT id INTO v_reg FROM public.registrations WHERE event_id=p_event_id AND btrim(poppo_id)=v_id
    AND status IN ('pending','confirmed');
 IF v_reg IS NULL THEN
   SELECT id INTO v_wait FROM public.event_waitlist WHERE event_id=p_event_id AND btrim(poppo_id)=v_id AND status='waiting';
 END IF;
 SELECT jsonb_build_object('status',w.status,'kind',CASE WHEN w.registration_id IS NOT NULL THEN 'registration' ELSE 'waitlist' END)
 INTO v_result
 FROM tla_withdrawal.requests w
 WHERE w.event_id=p_event_id AND w.poppo_id=v_id AND
   (CASE WHEN v_reg IS NOT NULL THEN w.registration_id=v_reg
         WHEN v_wait IS NOT NULL THEN w.waitlist_entry_id=v_wait
         ELSE w.status IN ('approved','invalidated') END)
 ORDER BY w.created_at DESC,w.id DESC LIMIT 1;
 RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.tla_v576_lookup_withdrawal(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tla_v576_lookup_withdrawal(uuid,text) TO service_role;

-- Preserve public lifecycle projection and expose the event-wide withdrawal cutoff.
CREATE OR REPLACE FUNCTION public.tla_get_public_event_snapshot(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_slug text := lower(btrim(p_slug));
  v_date date;
  v_snapshot jsonb;
  v_rounds jsonb;
  v_withdrawal_enabled boolean;
  v_withdrawal_deadline timestamptz;
  v_server_time timestamptz:=statement_timestamp();
BEGIN
  IF v_slug IS NULL
     OR v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  THEN
    RETURN NULL;
  END IF;

  SELECT e.event_date, e.withdrawal_requests_enabled
    AND EXISTS (SELECT 1 FROM tla_withdrawal.control WHERE singleton AND enabled)
    AND tla_withdrawal.deadline(e.id) IS NOT NULL,
    tla_withdrawal.deadline(e.id)
    INTO v_date, v_withdrawal_enabled, v_withdrawal_deadline
  FROM public.events e
  WHERE e.slug = v_slug
    AND e.archived_at IS NULL
    AND e.status IN ('open', 'paused', 'closed');

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_snapshot := public.tla_get_event_snapshot(v_slug);
  IF v_snapshot IS NOT NULL THEN
    v_snapshot := v_snapshot || jsonb_build_object('withdrawal_requests_enabled',v_withdrawal_enabled,
      'withdrawal_deadline',v_withdrawal_deadline,'withdrawal_server_time',v_server_time,
      'withdrawal_deadline_expired',tla_withdrawal.deadline_expired(v_withdrawal_deadline,v_server_time));
  END IF;
  IF v_snapshot IS NULL OR v_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RETURN v_snapshot;
  END IF;

  -- Keep the actual administrative state unchanged. Past events are
  -- projected as closed for public registration, not completed.
  SELECT coalesce(jsonb_agg(
    r.value || jsonb_build_object(
      'categories', (SELECT coalesce(jsonb_agg(c.value || '{"registration_open":false}'::jsonb ORDER BY c.ord),'[]'::jsonb)
        FROM jsonb_array_elements(coalesce(r.value->'categories','[]'::jsonb)) WITH ORDINALITY AS c(value,ord)),
      'sponsor_breakdown', (SELECT coalesce(jsonb_agg(s.value || '{"registration_open":false}'::jsonb ORDER BY s.ord),'[]'::jsonb)
        FROM jsonb_array_elements(coalesce(r.value->'sponsor_breakdown','[]'::jsonb)) WITH ORDINALITY AS s(value,ord))
    ) ORDER BY r.ord),'[]'::jsonb)
  INTO v_rounds
  FROM jsonb_array_elements(coalesce(v_snapshot->'rounds','[]'::jsonb)) WITH ORDINALITY AS r(value,ord);

  RETURN v_snapshot || jsonb_build_object(
    'status','closed',
    'registration_enabled',false,
    'waitlist_enabled',false,
    'rounds',v_rounds
  );
END;
$function$;
