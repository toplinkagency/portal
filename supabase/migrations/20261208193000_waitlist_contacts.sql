BEGIN;
CREATE SCHEMA IF NOT EXISTS tla_contact;
REVOKE ALL ON SCHEMA tla_contact FROM PUBLIC, anon, authenticated;
CREATE TABLE tla_contact.waitlist_numbers (
  waitlist_id uuid PRIMARY KEY REFERENCES public.event_waitlist(id) ON DELETE CASCADE,
  e164 text NOT NULL CHECK (e164 ~ '^\+[1-9][0-9]{6,14}$'),
  consented_at timestamptz NOT NULL DEFAULT now(),
  consent_version integer NOT NULL DEFAULT 1
);
ALTER TABLE tla_contact.waitlist_numbers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tla_contact.waitlist_numbers FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.tla_waitlist_join_contact(
  p_event_id uuid, p_name text, p_poppo_id text, p_preferred_round_id uuid,
  p_declared_category text, p_rules_accepted boolean, p_flagged boolean,
  p_whatsapp text, p_contact_consent boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE receipt jsonb;
BEGIN
  IF (p_whatsapp IS NULL) IS DISTINCT FROM (p_contact_consent IS NOT TRUE)
     OR (p_whatsapp IS NOT NULL AND p_whatsapp !~ '^\+[1-9][0-9]{6,14}$') THEN
    RAISE EXCEPTION 'Verifique o WhatsApp e a autorização de contato' USING ERRCODE='22023';
  END IF;
  receipt := public.tla_v471_waitlist_join(p_event_id,p_name,p_poppo_id,p_preferred_round_id,
    p_declared_category,p_rules_accepted,p_flagged);
  IF p_whatsapp IS NOT NULL THEN
    INSERT INTO tla_contact.waitlist_numbers(waitlist_id,e164) VALUES((receipt->>'waitlist_id')::uuid,p_whatsapp);
  END IF;
  RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION public.tla_waitlist_join_contact(uuid,text,text,uuid,text,boolean,boolean,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tla_waitlist_join_contact(uuid,text,text,uuid,text,boolean,boolean,text,boolean) TO service_role;
CREATE OR REPLACE FUNCTION public.tla_v471_list_waitlist(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',w.id,'name',w.participant_name,'poppo_id',w.poppo_id,
   'position',w.position,'queue_rank',w.queue_rank,
   'declared_category',w.declared_category,
   'created_at',w.created_at,'preferred_round_id',w.preferred_round_id,
   'preferred_group',r.round_number,'preferred_time',r.start_time,
   'flagged',w.flagged_for_review,'whatsapp',contact.e164
 ) ORDER BY w.queue_rank),'[]'::jsonb) INTO v_result
 FROM (
   SELECT w.*,row_number() OVER (
     ORDER BY CASE WHEN w.declared_category IN ('tla','sponsor') THEN 0 ELSE 1 END,
              w.position
   ) AS queue_rank
   FROM public.event_waitlist w
   WHERE w.event_id=p_event_id AND w.status='waiting'
 ) w
 LEFT JOIN tla_contact.waitlist_numbers contact ON contact.waitlist_id=w.id
 LEFT JOIN public.event_rounds r ON r.id=w.preferred_round_id;
 RETURN v_result;
END; $function$
;
COMMIT;

