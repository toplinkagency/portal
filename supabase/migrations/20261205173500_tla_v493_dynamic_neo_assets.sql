-- TLA Events V4.9.3 — variable-size original NEO collection.
-- Public may list safe filenames only; only active Super Admin can upload/update/delete.
-- No 12-pose allowlist. Name validation prevents traversal and arbitrary assets.
DROP POLICY IF EXISTS tla_v49_neo_upload ON storage.objects;
DROP POLICY IF EXISTS tla_v49_neo_update ON storage.objects;
CREATE POLICY tla_v493_neo_upload ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id='tla-neo-poses'
  AND name ~ '^neo-[a-z0-9][a-z0-9-]{0,80}\.png$'
  AND public.tla_v49_is_super_admin()
);
CREATE POLICY tla_v493_neo_update ON storage.objects
FOR UPDATE TO authenticated
USING (
 bucket_id='tla-neo-poses'
 AND public.tla_v49_is_super_admin()
)
WITH CHECK (
 bucket_id='tla-neo-poses'
 AND name ~ '^neo-[a-z0-9][a-z0-9-]{0,80}\.png$'
 AND public.tla_v49_is_super_admin()
);

-- Returns just public assets, never private Storage object metadata or identities.
CREATE OR REPLACE FUNCTION public.tla_v493_list_poses()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $$
 SELECT coalesce(jsonb_agg(s.name ORDER BY s.name),'[]'::jsonb)
 FROM storage.objects s
 WHERE s.bucket_id='tla-neo-poses'
   AND s.name ~ '^neo-[a-z0-9][a-z0-9-]{0,80}\.png$'
   AND s.metadata->>'mimetype'='image/png';
$$;
REVOKE ALL ON FUNCTION public.tla_v493_list_poses() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tla_v493_list_poses() TO anon,authenticated;
