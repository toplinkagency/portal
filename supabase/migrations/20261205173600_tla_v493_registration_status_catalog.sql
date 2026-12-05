-- V4.9.3: differentiate event opened from registration enabled.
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
        'registration_enabled', x.registration_enabled,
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
      e.registration_enabled,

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
$function$
