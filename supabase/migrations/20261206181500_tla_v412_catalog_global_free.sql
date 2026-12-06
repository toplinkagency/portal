-- TLA Events V4.10.2: public catalog free slots, including TLA/Sponsor/Public.
-- Extends an existing read-only catalog response; no new permissions, tables,
-- business rules or changes to registration/priority/slot assignment.
-- Backwards compatible: preserves public_available for existing consumers.
CREATE OR REPLACE FUNCTION public.tla_public_catalog()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $catalog$
 SELECT COALESCE(
   jsonb_agg(
     jsonb_build_object(
       'name', x.name,
       'slug', x.slug,
       'description', x.description,
       'event_date', x.event_date,
       'status', x.status,
       'registration_enabled', x.registration_enabled,
       'rounds_count', x.rounds_count,
       'public_available', x.public_available,
       'free_total', x.free_total,
       'free_by_category', jsonb_build_object(
         'tla', x.tla_free,
         'sponsor', x.sponsor_free,
         'public', x.public_free
       ),
       'open_free', x.open_free,
       'waitlist_enabled', x.waitlist_enabled,
       'waitlist_count', x.waitlist_count,
       'banner_path', x.banner_path
     ) ORDER BY x.event_date,x.name
   ),'[]'::jsonb
 )
 FROM (
   SELECT
     e.name,e.slug,e.description,e.event_date,e.status,
     e.registration_enabled,e.waitlist_enabled,
     e.event_banner_path AS banner_path,
     (SELECT count(*) FROM public.event_waitlist w
      WHERE w.event_id=e.id AND w.status='waiting') AS waitlist_count,
     (SELECT count(*) FROM public.event_rounds r
      WHERE r.event_id=e.id) AS rounds_count,
     COALESCE(f.free_total,0) AS free_total,
     COALESCE(f.tla_free,0) AS tla_free,
     COALESCE(f.sponsor_free,0) AS sponsor_free,
     COALESCE(f.public_free,0) AS public_free,
     COALESCE(f.open_free,0) AS open_free,
     COALESCE(f.public_available,0) AS public_available
   FROM public.events e
   LEFT JOIN LATERAL (
     SELECT
       count(*) AS free_total,
       count(*) FILTER(WHERE s.category='tla') AS tla_free,
       count(*) FILTER(WHERE s.category='sponsor') AS sponsor_free,
       count(*) FILTER(WHERE s.category='public') AS public_free,
       count(*) FILTER(
         WHERE e.status='open' AND e.registration_enabled=TRUE
           AND r.status='open' AND a.is_open=TRUE
       ) AS open_free,
       count(*) FILTER(
         WHERE e.registration_enabled=TRUE AND r.status='open'
           AND a.is_open=TRUE AND s.category='public'
       ) AS public_available
     FROM public.event_rounds r
     JOIN public.event_slots s ON s.round_id=r.id
       AND s.status='available'
       AND s.position<=r.capacity
     LEFT JOIN public.round_category_access a
       ON a.round_id=r.id AND a.category=s.category
     WHERE r.event_id=e.id
       AND NOT EXISTS (
         SELECT 1 FROM public.registrations reg
         WHERE reg.slot_id=s.id AND reg.status IN ('pending','confirmed')
       )
   ) f ON TRUE
   WHERE e.archived_at IS NULL
     AND e.event_date >= (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
     AND e.status IN ('open','paused')
     AND e.slug NOT LIKE 'tla-teste-%'
   ORDER BY e.event_date,e.name
   LIMIT 30
 ) x;
$catalog$;
