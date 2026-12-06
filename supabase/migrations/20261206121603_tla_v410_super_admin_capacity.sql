-- TLA Events V4.10.0 — daily Super Admin capacity monitoring.
-- Applied via Supabase migration 20261206121603.
-- Read-only capacity RPC; no table, storage policy, or event business rule changes.
CREATE OR REPLACE FUNCTION public.tla_super_admin_capacity()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_db bigint;
  v_storage bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.admin_users a
    WHERE a.user_id = auth.uid()
      AND a.role = 'super_admin'
      AND a.is_active = true
      AND a.account_status = 'active'
      AND a.must_change_password = false
  ) THEN
    RAISE EXCEPTION 'Acesso reservado ao Super Administrador.'
      USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.pg_database_size(pg_catalog.current_database())::bigint
    INTO v_db;

  SELECT COALESCE(SUM(
    CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,18}$'
      THEN (o.metadata->>'size')::bigint
      ELSE 0
    END
  ), 0)::bigint
    INTO v_storage
    FROM storage.objects o;

  RETURN pg_catalog.jsonb_build_object(
    'database_bytes', v_db,
    'storage_bytes', v_storage,
    'measured_at', pg_catalog.now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.tla_super_admin_capacity() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tla_super_admin_capacity() FROM anon;
GRANT EXECUTE ON FUNCTION public.tla_super_admin_capacity() TO authenticated;

COMMENT ON FUNCTION public.tla_super_admin_capacity() IS
  'Authorized read-only capacity indicator: PostgreSQL database size and Storage object metadata size.';
