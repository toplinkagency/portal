-- TLA Events V4.13 — read-only public self-lookup.
-- The public browser cannot execute either RPC. The Edge Function is the only
-- interface and requires one-time Cloudflare Turnstile + HMAC rate limiting.
-- No changes to registration, waitlist, audit or administrator permissions.

CREATE TABLE IF NOT EXISTS public.tla_lookup_rate_limits (
  scope text NOT NULL CHECK (scope IN ('event','visitor','poppo')),
  bucket_key text NOT NULL CHECK (length(bucket_key) BETWEEN 1 AND 128),
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts >= 1),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  PRIMARY KEY (scope,bucket_key,window_start)
);
ALTER TABLE public.tla_lookup_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tla_lookup_rate_limits FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.tla_lookup_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.tla_lookup_check_rate_limit(
  p_event_id uuid, p_visitor_digest text, p_poppo_digest text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_scope text;
  v_bucket text;
  v_window timestamptz;
  v_limit integer;
  v_attempts integer;
BEGIN
  IF p_event_id IS NULL
    OR p_visitor_digest !~ '^[a-f0-9]{64}$'
    OR p_poppo_digest !~ '^[a-f0-9]{64}$'
    OR p_visitor_digest IS NULL OR p_poppo_digest IS NULL
  THEN
    RAISE EXCEPTION 'Invalid lookup rate-limit parameters' USING ERRCODE='22023';
  END IF;

  -- Atomic fixed windows: event 120/min; visitor 8/10min; Poppo 5/10min.
  -- All keys except event UUID are HMACs computed only in the Edge Function.
  FOR v_scope,v_bucket,v_window,v_limit IN
    SELECT 'event'::text,p_event_id::text,
      pg_catalog.to_timestamp(pg_catalog.floor(pg_catalog.extract(epoch FROM v_now)/60)*60),120
    UNION ALL SELECT 'visitor', p_event_id::text||':'||p_visitor_digest,
      pg_catalog.to_timestamp(pg_catalog.floor(pg_catalog.extract(epoch FROM v_now)/600)*600),8
    UNION ALL SELECT 'poppo', p_event_id::text||':'||p_poppo_digest,
      pg_catalog.to_timestamp(pg_catalog.floor(pg_catalog.extract(epoch FROM v_now)/600)*600),5
  LOOP
    v_attempts := NULL;
    INSERT INTO public.tla_lookup_rate_limits AS rl (
      scope,bucket_key,window_start,attempts
    ) VALUES (v_scope,v_bucket,v_window,1)
    ON CONFLICT (scope,bucket_key,window_start) DO UPDATE
      SET attempts=rl.attempts+1,updated_at=v_now
      WHERE rl.attempts<v_limit
    RETURNING attempts INTO v_attempts;
    IF v_attempts IS NULL THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.tla_lookup_registration_internal(
  p_event_id uuid, p_poppo_id text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.events%ROWTYPE;
  v_reg record;
  v_wait record;
BEGIN
  IF p_event_id IS NULL OR p_poppo_id IS NULL
    OR p_poppo_id !~ '^[0-9]{1,30}$'
  THEN
    RAISE EXCEPTION 'Invalid lookup parameters' USING ERRCODE='22023';
  END IF;

  -- Match the public event snapshot's visibility gate. Never expose drafts,
  -- archived, deleted or unsupported-status events through a lookup.
  SELECT e.* INTO v_event FROM public.events AS e
   WHERE e.id=p_event_id
     AND e.archived_at IS NULL
     AND e.status IN ('open','paused','closed','completed');
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('state','event_unavailable');
  END IF;

  -- Active assignment always supersedes any previous waitlist record.
  SELECT reg.status,reg.category,r.round_number,r.start_time,r.status AS round_status
    INTO v_reg
    FROM public.registrations AS reg
    JOIN public.event_rounds AS r
      ON r.id=reg.round_id AND r.event_id=reg.event_id
    WHERE reg.event_id=p_event_id
      AND reg.poppo_id=p_poppo_id
      AND reg.status IN ('confirmed','pending')
    ORDER BY reg.updated_at DESC, reg.id
    LIMIT 1;
  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'state',v_reg.status,
      'category',v_reg.category,
      'group_number',v_reg.round_number,
      'start_time',v_reg.start_time,
      'round_status',v_reg.round_status,
      'event_date',v_event.event_date,
      'timezone',v_event.timezone_name,
      'event_status',v_event.status
    );
  END IF;

  SELECT r.round_number,r.start_time
    INTO v_wait
    FROM public.event_waitlist AS w
    LEFT JOIN public.event_rounds AS r
      ON r.id=w.preferred_round_id AND r.event_id=w.event_id
    WHERE w.event_id=p_event_id AND w.poppo_id=p_poppo_id
      AND w.status='waiting'
    ORDER BY w.updated_at DESC,w.id
    LIMIT 1;
  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'state','waitlist',
      'preferred_group_number',v_wait.round_number,
      'preferred_start_time',v_wait.start_time,
      'event_status',v_event.status,
      'timezone',v_event.timezone_name,
      'event_date',v_event.event_date
    );
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'state','not_found',
    'event_status',v_event.status
  );
END;
$function$;

-- No anonymous/authenticated execution even when the functions are in public.
REVOKE ALL ON FUNCTION public.tla_lookup_check_rate_limit(uuid,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.tla_lookup_registration_internal(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tla_lookup_check_rate_limit(uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.tla_lookup_registration_internal(uuid,text) TO service_role;

COMMENT ON FUNCTION public.tla_lookup_registration_internal(uuid,text) IS
 'Edge Function only: minimal current-state response, no participant PII/payment/audit.';
