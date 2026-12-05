-- TLA Events V4.9: square event banners, curated NEO pose assets and read-only booking overview.
-- Existing events and registration data remain unchanged.
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS event_banner_path text;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES
 ('tla-event-banners','tla-event-banners',true,5242880,ARRAY['image/jpeg','image/png','image/webp']),
 ('tla-neo-poses','tla-neo-poses',true,5242880,ARRAY['image/png'])
ON CONFLICT(id) DO UPDATE SET
 public=excluded.public,
 file_size_limit=excluded.file_size_limit,
 allowed_mime_types=excluded.allowed_mime_types;

-- Folder is the event UUID, and event authorization is enforced server side.
CREATE POLICY tla_v49_banner_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (bucket_id='tla-event-banners' AND
  CASE WHEN name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.(png|jpe?g|webp)$'
  THEN public.tla_can_manage_event(split_part(name,'/',1)::uuid)
  ELSE false END);
CREATE POLICY tla_v49_banner_admin_read ON storage.objects
FOR SELECT TO authenticated USING
 (bucket_id='tla-event-banners' AND
  CASE WHEN name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.(png|jpe?g|webp)$'
  THEN public.tla_can_manage_event(split_part(name,'/',1)::uuid)
  ELSE false END);
CREATE POLICY tla_v49_banner_delete ON storage.objects
FOR DELETE TO authenticated USING
 (bucket_id='tla-event-banners' AND
  CASE WHEN name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.(png|jpe?g|webp)$'
  THEN public.tla_can_manage_event(split_part(name,'/',1)::uuid)
  ELSE false END);

-- Only an active Super Administrator can replace official NEO pose assets.
-- Names are allowlisted; uploads cannot write arbitrary keys.
CREATE OR REPLACE FUNCTION public.tla_v49_is_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$ SELECT EXISTS (
 SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid()
 AND a.role='super_admin' AND a.is_active=true
 AND a.account_status='active' AND a.must_change_password=false
) $$;
REVOKE ALL ON FUNCTION public.tla_v49_is_super_admin() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v49_is_super_admin() TO authenticated;

CREATE POLICY tla_v49_neo_upload ON storage.objects
FOR INSERT TO authenticated WITH CHECK
(bucket_id='tla-neo-poses'
 AND name=ANY(ARRAY[
 'neo-rocket.png','neo-heart.png','neo-deitado.png','neo-iphone.png',
 'neo-popcorn.png','neo-bye.png','neo-yhaa.png','neo-grid.png',
 'neo-hi-2.png','neo-floating.png','neo-floating-2.png','neo-hi.png'
 ])
 AND public.tla_v49_is_super_admin());
CREATE POLICY tla_v49_neo_read_admin ON storage.objects
FOR SELECT TO authenticated USING
(bucket_id='tla-neo-poses' AND public.tla_v49_is_super_admin());
CREATE POLICY tla_v49_neo_update ON storage.objects
FOR UPDATE TO authenticated USING
(bucket_id='tla-neo-poses' AND public.tla_v49_is_super_admin())
WITH CHECK
(bucket_id='tla-neo-poses'
 AND name=ANY(ARRAY[
 'neo-rocket.png','neo-heart.png','neo-deitado.png','neo-iphone.png',
 'neo-popcorn.png','neo-bye.png','neo-yhaa.png','neo-grid.png',
 'neo-hi-2.png','neo-floating.png','neo-floating-2.png','neo-hi.png'
 ])
 AND public.tla_v49_is_super_admin());
CREATE POLICY tla_v49_neo_delete ON storage.objects
FOR DELETE TO authenticated USING
(bucket_id='tla-neo-poses' AND public.tla_v49_is_super_admin());

CREATE OR REPLACE FUNCTION public.tla_v49_get_event_media(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_path text;v_archived timestamptz;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT event_banner_path,archived_at INTO v_path,v_archived
 FROM public.events WHERE id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento não encontrado';END IF;
 RETURN jsonb_build_object('banner_path',v_path,'archived',v_archived IS NOT NULL);
END $$;

CREATE OR REPLACE FUNCTION public.tla_v49_set_event_banner(p_event_id uuid,p_path text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_actor uuid:=auth.uid();v_previous text;v_clean text:=nullif(btrim(p_path),'');
BEGIN
 IF v_actor IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 SELECT event_banner_path INTO v_previous FROM public.events
 WHERE id=p_event_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Evento arquivado ou inexistente';END IF;
 IF v_clean IS NOT NULL THEN
  IF v_clean !~ ('^'||p_event_id::text||'/[0-9a-f-]{36}\.(png|jpe?g|webp)$')
  THEN RAISE EXCEPTION 'Caminho de banner inválido';END IF;
  IF NOT EXISTS(
    SELECT 1 FROM storage.objects obj
    WHERE obj.bucket_id='tla-event-banners' AND obj.name=v_clean
    AND obj.metadata->>'mimetype' IN ('image/png','image/jpeg','image/webp')
  ) THEN RAISE EXCEPTION 'Banner não encontrado no armazenamento';END IF;
 END IF;
 UPDATE public.events SET event_banner_path=v_clean,updated_at=now() WHERE id=p_event_id;
 INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(p_event_id,v_actor,'event_square_banner_updated','event',p_event_id,
  jsonb_build_object('old_path',v_previous,'new_path',v_clean));
 RETURN jsonb_build_object('success',true,'banner_path',v_clean,'previous_path',v_previous);
END $$;

-- Catalog only exposes banner path, never administrative identity or upload credentials.
CREATE OR REPLACE FUNCTION public.tla_public_catalog()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'name', x.name,
        'slug', x.slug,
        'description', x.description,
        'event_date', x.event_date,
        'status', x.status,
        'rounds_count', x.rounds_count,
        'public_available', x.public_available,
        'waitlist_enabled', x.waitlist_enabled,
        'waitlist_count', x.waitlist_count,
        'banner_path', x.banner_path
      )
      ORDER BY x.event_date, x.name
    ),
    '[]'::jsonb
  )
  FROM (
    SELECT
      e.id,
      e.name,
      e.slug,
      e.description,
      e.event_date,
      e.status,

      e.waitlist_enabled,
      e.event_banner_path AS banner_path,
      (SELECT count(*) FROM public.event_waitlist w WHERE w.event_id=e.id AND w.status='waiting') AS waitlist_count,

      (
        SELECT COUNT(*)
        FROM public.event_rounds r
        WHERE r.event_id = e.id
      ) AS rounds_count,

      (
        SELECT COUNT(*)
        FROM public.event_rounds r
        JOIN public.round_category_access a
          ON a.round_id = r.id
         AND a.category = 'public'
         AND a.is_open = TRUE
        JOIN public.event_slots s
          ON s.round_id = r.id
         AND s.category = 'public'
         AND s.status = 'available'
         AND s.position <= r.capacity
        WHERE r.event_id = e.id
          AND e.registration_enabled = TRUE AND r.status = 'open'
          AND NOT EXISTS (
            SELECT 1
            FROM public.registrations reg
            WHERE reg.slot_id = s.id
              AND reg.status IN (
                'pending', 'confirmed'
              )
          )
      ) AS public_available

    FROM public.events e
    WHERE e.archived_at IS NULL
      AND e.event_date >= (
        NOW() AT TIME ZONE 'America/Sao_Paulo'
      )::date
      AND e.status IN ('open', 'paused')
      AND e.slug NOT LIKE 'tla-teste-%'
    ORDER BY e.event_date, e.name
    LIMIT 30
  ) x;
$function$;

CREATE OR REPLACE FUNCTION public.tla_v49_event_occupancy(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_rounds jsonb;v_total integer;v_occupied integer;v_blocked integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id)
 THEN RAISE EXCEPTION 'Sem permissão' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.events WHERE id=p_event_id)
 THEN RAISE EXCEPTION 'Evento não encontrado';END IF;
 SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'round_id', r.id,'round_number',r.round_number,'start_time',r.start_time,
      'total',coalesce(rt.total,0),'occupied',coalesce(rt.occupied,0),
      'blocked',coalesce(rt.blocked,0),
      'categories',(
        SELECT coalesce(jsonb_agg(
          jsonb_build_object(
            'category',cat.category,
            'total',coalesce(ct.total,0),
            'occupied',coalesce(ct.occupied,0),
            'blocked',coalesce(ct.blocked,0),
            'free',coalesce(ct.total,0)-coalesce(ct.occupied,0)-coalesce(ct.blocked,0)
          ) ORDER BY cat.sort_order
        ),'[]'::jsonb)
        FROM (VALUES('tla',1),('sponsor',2),('public',3))cat(category,sort_order)
        LEFT JOIN LATERAL (
          SELECT count(s.id)::integer total,
            count(reg.id)::integer occupied,
            count(*) FILTER(WHERE s.id IS NOT NULL AND s.status='blocked' AND reg.id IS NULL)::integer blocked
          FROM public.event_slots s
          LEFT JOIN public.registrations reg ON reg.slot_id=s.id AND reg.status IN ('pending','confirmed')
          WHERE s.round_id=r.id AND s.category=cat.category AND s.position<=r.capacity
        )ct ON true
      )
    ) ORDER BY r.round_number
  ),'[]'::jsonb) INTO v_rounds
 FROM public.event_rounds r
 LEFT JOIN LATERAL (
  SELECT count(s.id)::integer total,
   count(reg.id)::integer occupied,
   count(*) FILTER(WHERE s.id IS NOT NULL AND s.status='blocked' AND reg.id IS NULL)::integer blocked
  FROM public.event_slots s
  LEFT JOIN public.registrations reg ON reg.slot_id=s.id AND reg.status IN ('pending','confirmed')
  WHERE s.round_id=r.id AND s.position<=r.capacity
 )rt ON true
 WHERE r.event_id=p_event_id;
 SELECT count(s.id)::integer, count(reg.id)::integer,
    count(*) FILTER(WHERE s.status='blocked' AND reg.id IS NULL)::integer
 INTO v_total,v_occupied,v_blocked
 FROM public.event_rounds r
 JOIN public.event_slots s ON s.round_id=r.id AND s.position<=r.capacity
 LEFT JOIN public.registrations reg ON reg.slot_id=s.id AND reg.status IN ('pending','confirmed')
 WHERE r.event_id=p_event_id;
 RETURN jsonb_build_object('event_id',p_event_id,
  'total',v_total,'occupied',v_occupied,'blocked',v_blocked,
  'free',v_total-v_occupied-v_blocked,
  'percentage',CASE WHEN v_total>0 THEN round(100.0*v_occupied/v_total,1) ELSE 0 END,
  'rounds',v_rounds);
END $$;

REVOKE ALL ON FUNCTION public.tla_v49_get_event_media(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v49_set_event_banner(uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.tla_v49_event_occupancy(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_v49_get_event_media(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v49_set_event_banner(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tla_v49_event_occupancy(uuid) TO authenticated;
