-- V5.7.6, foundation only. Keep the feature globally disabled until the
-- public gateway, administrative decision RPCs and all release gates are ready.
ALTER TABLE public.events
  ADD COLUMN withdrawal_requests_enabled boolean NOT NULL DEFAULT true;

CREATE SCHEMA tla_withdrawal;
REVOKE ALL ON SCHEMA tla_withdrawal FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE tla_withdrawal.control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO tla_withdrawal.control (singleton, enabled) VALUES (true, false);
ALTER TABLE tla_withdrawal.control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tla_withdrawal.control FROM PUBLIC, anon, authenticated, service_role;

-- Historical IDs survive authorized deletion of the corresponding live objects.
-- Live foreign keys are nullable only to allow that existing deletion path.
CREATE TABLE tla_withdrawal.requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  live_event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
  registration_id uuid,
  waitlist_entry_id uuid,
  live_registration_id uuid REFERENCES public.registrations(id) ON DELETE SET NULL,
  live_waitlist_entry_id uuid REFERENCES public.event_waitlist(id) ON DELETE SET NULL,
  poppo_id text NOT NULL CHECK (poppo_id ~ '^[0-9]{1,30}$'),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 300),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','invalidated')),
  category text NOT NULL CHECK (category IN ('tla','sponsor','public')),
  sponsor_id uuid,
  sponsor_name text,
  round_id uuid,
  round_start timestamptz,
  payment_status text CHECK (payment_status IN ('pending','paid')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  identity_verified_at timestamptz,
  rejection_reason text CHECK (char_length(rejection_reason) <= 300),
  invalidation_reason text CHECK (char_length(invalidation_reason) <= 300),
  recovered_seats smallint NOT NULL DEFAULT 0 CHECK (recovered_seats IN (0,1)),
  CHECK (num_nonnulls(registration_id,waitlist_entry_id)=1),
  CHECK (live_event_id IS NULL OR live_event_id=event_id),
  CHECK (live_registration_id IS NULL OR
         (registration_id IS NOT NULL AND live_registration_id=registration_id)),
  CHECK (live_waitlist_entry_id IS NULL OR
         (waitlist_entry_id IS NOT NULL AND live_waitlist_entry_id=waitlist_entry_id)),
  CHECK (status <> 'pending' OR
         (decided_at IS NULL AND decided_by IS NULL AND identity_verified_at IS NULL)),
  CHECK (status = 'pending' OR decided_at IS NOT NULL),
  CHECK (status <> 'approved' OR
         (decided_by IS NOT NULL AND identity_verified_at IS NOT NULL)),
  CHECK (status <> 'rejected' OR decided_by IS NOT NULL),
  CHECK (recovered_seats=0 OR (status='approved' AND registration_id IS NOT NULL))
);
ALTER TABLE tla_withdrawal.requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tla_withdrawal.requests FROM PUBLIC, anon, authenticated, service_role;

CREATE UNIQUE INDEX tla_withdrawal_one_pending_registration
  ON tla_withdrawal.requests(registration_id)
  WHERE status='pending' AND registration_id IS NOT NULL;
CREATE UNIQUE INDEX tla_withdrawal_one_pending_waitlist
  ON tla_withdrawal.requests(waitlist_entry_id)
  WHERE status='pending' AND waitlist_entry_id IS NOT NULL;
CREATE INDEX tla_withdrawal_event_pending
  ON tla_withdrawal.requests(event_id,created_at,id) WHERE status='pending';
CREATE INDEX tla_withdrawal_event_history
  ON tla_withdrawal.requests(event_id,decided_at DESC,id) WHERE status<>'pending';
CREATE INDEX tla_withdrawal_live_event ON tla_withdrawal.requests(live_event_id);
CREATE INDEX tla_withdrawal_live_registration ON tla_withdrawal.requests(live_registration_id);
CREATE INDEX tla_withdrawal_live_waitlist ON tla_withdrawal.requests(live_waitlist_entry_id);

-- Only the trusted, server-side CAPTCHA/rate-limit gateway may call this
-- function. No participant-facing information is returned, even on a match.
-- One event-wide cutoff, independent of the selected group or participant.
CREATE FUNCTION tla_withdrawal.deadline(p_event_id uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $deadline$
 SELECT min(r.start_time)-interval '48 hours'
 FROM public.event_rounds r WHERE r.event_id=p_event_id
$deadline$;
REVOKE ALL ON FUNCTION tla_withdrawal.deadline(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION tla_withdrawal.deadline_expired(p_deadline timestamptz,p_at timestamptz) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $cutoff$
 SELECT p_deadline IS NULL OR p_at IS NULL OR p_at>p_deadline
$cutoff$;
REVOKE ALL ON FUNCTION tla_withdrawal.deadline_expired(timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.tla_v576_submit_withdrawal(
  p_event_id uuid, p_poppo_id text, p_reason text, p_confirmed boolean
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
  v_id text := btrim(p_poppo_id);
  v_reason text := regexp_replace(p_reason, '^\s+|\s+$', '', 'g');
  v_event public.events%ROWTYPE;
  v_reg public.registrations%ROWTYPE;
  v_wait public.event_waitlist%ROWTYPE;
  v_start timestamptz;
  v_deadline timestamptz;
  v_request uuid;
BEGIN
  IF p_confirmed IS DISTINCT FROM true OR v_id IS NULL
     OR v_id !~ '^[0-9]{1,30}$' OR v_reason IS NULL
     OR char_length(v_reason) NOT BETWEEN 5 AND 300 THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid submission';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tla_withdrawal.control WHERE singleton AND enabled) THEN
    RETURN 'RECEIVED';
  END IF;

  -- Same event-first locking order used by registration removal.
  SELECT * INTO v_event FROM public.events WHERE id=p_event_id FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT v_event.withdrawal_requests_enabled
     OR v_event.archived_at IS NOT NULL
     OR v_event.status NOT IN ('open','paused','closed') THEN
    RETURN 'RECEIVED';
  END IF;

  -- The public event cutoff is checked BEFORE any participant lookup.
  -- All IDs receive the same deadline response, including unknown IDs.
  v_deadline:=tla_withdrawal.deadline(p_event_id);
  IF v_deadline IS NULL THEN RETURN 'RECEIVED'; END IF;
  IF tla_withdrawal.deadline_expired(v_deadline,clock_timestamp()) THEN
    RETURN 'DEADLINE_EXPIRED';
  END IF;

  SELECT * INTO v_reg FROM public.registrations
    WHERE event_id=p_event_id AND btrim(poppo_id)=v_id
      AND status IN ('pending','confirmed') FOR UPDATE;
  IF FOUND THEN
    SELECT start_time INTO v_start FROM public.event_rounds
      WHERE id=v_reg.round_id AND event_id=p_event_id;
    IF v_start IS NULL OR v_start <= clock_timestamp() THEN RETURN 'RECEIVED'; END IF;
    -- Conservative cooldown following any resolved request. The public
    -- gateway must also enforce origin/ID/event quotas before activation.
    IF EXISTS (SELECT 1 FROM tla_withdrawal.requests
      WHERE registration_id=v_reg.id
        AND (status='pending' OR created_at > now()-interval '15 minutes')) THEN RETURN 'RECEIVED'; END IF;
    INSERT INTO tla_withdrawal.requests
      (event_id,live_event_id,registration_id,live_registration_id,poppo_id,
       reason,category,sponsor_id,round_id,round_start,payment_status)
      VALUES (p_event_id,p_event_id,v_reg.id,v_reg.id,v_id,v_reason,
              v_reg.category,v_reg.sponsor_id,v_reg.round_id,v_start,v_reg.payment_status)
      ON CONFLICT DO NOTHING RETURNING id INTO v_request;
  ELSE
    SELECT * INTO v_wait FROM public.event_waitlist
      WHERE event_id=p_event_id AND btrim(poppo_id)=v_id AND status='waiting' FOR UPDATE;
    IF NOT FOUND THEN RETURN 'RECEIVED'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.event_rounds
      WHERE event_id=p_event_id AND start_time>clock_timestamp()) THEN RETURN 'RECEIVED'; END IF;
    IF v_wait.preferred_round_id IS NOT NULL THEN
      SELECT start_time INTO v_start FROM public.event_rounds
        WHERE id=v_wait.preferred_round_id AND event_id=p_event_id;
    END IF;
    IF EXISTS (SELECT 1 FROM tla_withdrawal.requests
      WHERE waitlist_entry_id=v_wait.id
        AND (status='pending' OR created_at > now()-interval '15 minutes')) THEN RETURN 'RECEIVED'; END IF;
    INSERT INTO tla_withdrawal.requests
      (event_id,live_event_id,waitlist_entry_id,live_waitlist_entry_id,poppo_id,
       reason,category,sponsor_id,round_id,round_start)
      VALUES (p_event_id,p_event_id,v_wait.id,v_wait.id,v_id,v_reason,
              v_wait.declared_category,v_wait.sponsor_id,v_wait.preferred_round_id,v_start)
      ON CONFLICT DO NOTHING RETURNING id INTO v_request;
  END IF;

  IF v_request IS NOT NULL THEN
    INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
      VALUES(p_event_id,NULL,'withdrawal_requested','withdrawal_request',v_request,
             jsonb_build_object('source','public_gateway'));
  END IF;
  RETURN 'RECEIVED';
END;
$$;
REVOKE ALL ON FUNCTION public.tla_v576_submit_withdrawal(uuid,text,text,boolean)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tla_v576_submit_withdrawal(uuid,text,text,boolean)
  TO service_role;
