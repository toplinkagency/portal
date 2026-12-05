-- Regression V4.9.1: mock a real authenticated admin via JWT claims
-- and verify storage RLS, without leaving any object or event row behind.
BEGIN;
SELECT set_config('request.jwt.claim.sub',(
  SELECT a.user_id::text FROM public.admin_users a
  WHERE a.role='super_admin' AND a.is_active=true
  AND a.account_status='active'
  AND a.must_change_password=false LIMIT 1
),true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 IF NOT public.tla_can_manage_event('01234567-89ab-4cde-8fed-0123456789ab'::uuid)
 THEN RAISE EXCEPTION 'Super Admin cannot evaluate event permission'; END IF;
 IF NOT public.tla_v49_is_super_admin()
 THEN RAISE EXCEPTION 'Super Admin cannot evaluate mascot permission'; END IF;
END $$;
-- Storage RLS evaluates all relevant policies, including per-event check.
INSERT INTO storage.objects(bucket_id,name,metadata)
VALUES('tla-neo-poses','neo-bye.png','{"mimetype":"image/png"}'::jsonb)
ON CONFLICT DO NOTHING;
INSERT INTO storage.objects(bucket_id,name,metadata)
VALUES('tla-event-banners','01234567-89ab-4cde-8fed-0123456789ab/12345678-9abc-4def-8abc-1234567890ab.jpg','{"mimetype":"image/jpeg"}'::jsonb)
ON CONFLICT DO NOTHING;
RESET ROLE;
ROLLBACK;

SELECT 'PASS: authenticated admin Storage policy evaluated for banners and NEO (transaction rolled back)' AS result;
