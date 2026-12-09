"""Policy integration on disposable PostgreSQL only. No production identities or dates."""
import unittest
from datetime import timedelta
from uuid import uuid4

import psycopg
from scheduled_release import ROOT, connect, clock


class SessionPolicy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with connect() as db:
            db.execute("""
                CREATE ROLE authenticator;
                CREATE TABLE auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz,not_after timestamptz);
                CREATE TABLE auth.users(id uuid primary key,encrypted_password text,last_sign_in_at timestamptz);
                CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
                  SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
                CREATE SCHEMA IF NOT EXISTS storage;
                CREATE TABLE IF NOT EXISTS storage.objects(bucket_id text);
                CREATE SCHEMA cron;
                CREATE TABLE cron.qa_jobs(name text,schedule text,command text);
                CREATE FUNCTION cron.schedule(text,text,text) RETURNS void LANGUAGE sql AS $$
                  INSERT INTO cron.qa_jobs VALUES ($1,$2,$3) $$;
            """)
            legacy=(ROOT/"supabase/v4/002_events_v42_management.sql").read_text(encoding="utf-8")
            for name in ("tla_v42_delete_draft_event","tla_v42_set_admin_status"):
                start=legacy.index("CREATE OR REPLACE FUNCTION public."+name+"(")
                end=legacy.index("REVOKE ALL ON FUNCTION public."+name,start)
                db.execute(legacy[start:end])
            hardened=(ROOT/"supabase/migrations/20261205162000_tla_events_v48_legacy_auth_hardening.sql").read_text(encoding="utf-8")
            start=hardened.index("CREATE OR REPLACE FUNCTION public.tla_v4_set_organizer_access(")
            end=hardened.index("END $function$;",start)+len("END $function$;")
            db.execute(hardened[start:end])
            cls.legacy_owner,cls.legacy_session=uuid4(),uuid4()
            db.execute("INSERT INTO admin_users VALUES(%s,'organizer',true,'active',false)",(cls.legacy_owner,))
            db.execute("INSERT INTO auth.sessions VALUES(%s,%s,now()-interval '6 days',NULL)",(cls.legacy_session,cls.legacy_owner))
            db.execute((ROOT/"supabase/migrations/20261208235229_admin_session_policy.sql").read_text(encoding="utf-8"))
            db.execute((ROOT/"supabase/migrations/20261209154500_admin_account_last_access.sql").read_text(encoding="utf-8"))

    def setUp(self):
        self.db=connect()
        self.addCleanup(self.db.close)
        self.actor,self.sid,self.other=uuid4(),uuid4(),uuid4()
        self.db.execute("INSERT INTO admin_users VALUES(%s,'organizer',true,'active',false)",(self.actor,))
        self.db.execute("INSERT INTO auth.users VALUES(%s,'first')",(self.actor,))
        for sid in (self.sid,self.other):
            self.db.execute("INSERT INTO auth.sessions VALUES(%s,%s,now(),NULL)",(sid,self.actor))
        self.select(self.actor,self.sid)

    def select(self,user,sid):
        self.db.execute("SELECT set_config('request.jwt.claim.sub',%s,false),set_config('request.jwt.claims',jsonb_build_object('session_id',%s::text)::text,false)",(str(user),str(sid)))

    def rpc(self,name,*args):
        return self.db.execute("SELECT public."+name+"("+",".join(["%s"]*len(args))+")",args).fetchone()[0]

    def grant(self,operation,target):
        attempt=self.rpc("tla_security_begin",operation,target)
        return self.rpc("tla_security_issue",self.actor,attempt["session"],operation,target)

    def test_existing_login_migrates_without_fabricated_activity(self):
        self.select(self.legacy_owner,self.legacy_session)
        self.assertTrue(self.rpc("tla_session_allowed"))
        row=self.rpc("tla_security_sessions")["devices"][0]
        self.assertEqual(row["started"],row["activity"])

    def test_account_last_access(self):
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.rpc("tla_admin_account_last_access")
        self.db.execute("UPDATE admin_users SET role='super_admin' WHERE user_id=%s",(self.actor,))
        # Promotion invalidates previous sessions. Authenticate a fresh fixture session.
        self.sid=uuid4()
        self.db.execute("INSERT INTO auth.sessions VALUES(%s,%s,now(),NULL)",(self.sid,self.actor))
        self.select(self.actor,self.sid)
        def current():
            return self.db.execute("SELECT accessed_at,access_source FROM public.tla_admin_account_last_access() WHERE account_id=%s",(self.actor,)).fetchone()
        self.assertEqual(current(),(None,"none"))
        login=clock(self.db)-timedelta(days=2)
        self.db.execute("UPDATE auth.users SET last_sign_in_at=%s WHERE id=%s",(login,self.actor))
        self.assertEqual(current(),(login,"login"))
        self.rpc("tla_session_touch",False)
        self.assertEqual(current(),(login,"login"))
        self.db.execute("UPDATE tla_security.devices SET started_at=%s,active_at=%s WHERE id=%s",(login,login+timedelta(hours=2),self.sid))
        self.assertEqual(current(),(login+timedelta(hours=2),"activity"))
        self.assertFalse(self.db.execute("SELECT has_function_privilege('anon','public.tla_admin_account_last_access()','execute')").fetchone()[0])
        hidden=uuid4()
        self.db.execute("INSERT INTO admin_users VALUES(%s,'organizer',false,'blocked',false)",(hidden,))
        self.assertIsNone(self.db.execute("SELECT 1 FROM public.tla_admin_account_last_access() WHERE account_id=%s",(hidden,)).fetchone())
        self.db.execute("UPDATE tla_security.devices SET revoked_at=now() WHERE id=%s",(self.sid,))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.rpc("tla_admin_account_last_access")

    def test_expiry_boundaries_and_hit_throttling(self):
        self.assertTrue(self.rpc("tla_session_touch",False,"Chrome","Windows"))
        row=self.rpc("tla_security_sessions")["devices"][0]
        self.db.execute("UPDATE tla_security.devices SET active_at=now()-interval '167 hours' WHERE id=%s",(self.sid,))
        self.assertTrue(self.rpc("tla_session_allowed"))
        self.rpc("tla_session_touch",False)
        self.assertLess(self.db.execute("SELECT active_at FROM tla_security.devices WHERE id=%s",(self.sid,)).fetchone()[0],clock(self.db)-timedelta(days=6))
        self.assertTrue(self.rpc("tla_session_touch",True))
        self.db.execute("UPDATE tla_security.devices SET active_at=now()-interval '168 hours' WHERE id=%s",(self.sid,))
        self.assertFalse(self.rpc("tla_session_touch",True))
        self.assertEqual(self.rpc("tla_session_denial"),"idle")
        self.db.execute("SELECT tla_security.cleanup()")
        self.select(self.actor,self.other)
        devices=self.rpc("tla_security_sessions")["devices"]
        self.assertEqual(next(d for d in devices if d["id"]==str(self.sid))["status"],"expired")

    def test_absolute_limit_ignores_recent_activity(self):
        self.assertTrue(self.rpc("tla_session_touch",True))
        self.db.execute("UPDATE auth.sessions SET created_at=now()-interval '720 hours' WHERE id=%s",(self.sid,))
        self.db.execute("UPDATE tla_security.devices SET active_at=now() WHERE id=%s",(self.sid,))
        self.assertFalse(self.rpc("tla_session_allowed"))
        self.assertEqual(self.rpc("tla_session_denial"),"absolute")
        self.select(self.actor,self.other)
        self.assertTrue(self.rpc("tla_session_allowed"))

    def test_scope_and_single_use(self):
        token=self.grant("revoke_one",self.other)
        for op,target in [("revoke_others",self.actor),("revoke_one",self.sid)]:
            with self.assertRaises(psycopg.Error):self.rpc("tla_security_consume",token,op,target)
        self.select(self.actor,self.other)
        with self.assertRaises(psycopg.Error):self.rpc("tla_security_consume",token,"revoke_one",self.other)
        self.select(self.actor,self.sid)
        self.assertEqual(self.rpc("tla_security_revoke","revoke_one",self.other,token),1)
        with self.assertRaises(psycopg.Error):self.rpc("tla_security_revoke","revoke_one",self.other,token)
        self.select(self.actor,self.other)
        self.assertFalse(self.rpc("tla_session_allowed"))

    def test_account_cutoff_and_new_login(self):
        self.db.execute("UPDATE admin_users SET account_status='blocked' WHERE user_id=%s",(self.actor,))
        self.assertFalse(self.rpc("tla_session_allowed"))
        self.db.execute("UPDATE admin_users SET account_status='active' WHERE user_id=%s",(self.actor,))
        self.assertFalse(self.rpc("tla_session_allowed"))
        sid=uuid4()
        self.db.execute("INSERT INTO auth.sessions VALUES(%s,%s,now(),NULL)",(sid,self.actor))
        self.select(self.actor,sid)
        self.assertTrue(self.rpc("tla_session_allowed"))
        self.db.execute("UPDATE auth.users SET encrypted_password='changed' WHERE id=%s",(self.actor,))
        self.assertFalse(self.rpc("tla_session_allowed"))

    def test_role_visibility_rate_limit_and_retention(self):
        with self.assertRaises(psycopg.Error):self.rpc("tla_security_sessions",self.legacy_owner)
        for _ in range(5):self.assertIn("owner",self.rpc("tla_security_begin","revoke_one",self.other))
        self.assertTrue(self.rpc("tla_security_begin","revoke_one",self.other)["limited"])
        self.db.execute("INSERT INTO tla_security.history(owner_id,happened_at,event) VALUES(%s,now()-interval '31 days','old')",(self.actor,))
        self.db.execute("SELECT tla_security.cleanup()")
        self.assertNotIn("old",[r["event"] for r in self.rpc("tla_security_sessions")["history"]])
        self.assertEqual(self.db.execute("SELECT count(*) FROM cron.qa_jobs WHERE name='tla-security-retention'").fetchone()[0],1)
        for role in ["anon","authenticated"]:
            self.db.execute("SET ROLE "+role)
            with self.assertRaises(psycopg.Error):self.rpc("tla_security_issue",self.actor,self.sid,"delete_event",uuid4())
            with self.assertRaises(psycopg.Error):self.db.execute("SELECT * FROM tla_security.devices")
            self.db.execute("RESET ROLE")

    def test_local_logout_and_collective_revocation(self):
        self.rpc("tla_security_revoke","revoke_others",self.actor,self.grant("revoke_others",self.actor))
        self.assertTrue(self.rpc("tla_session_allowed"))
        self.assertEqual(self.rpc("tla_security_revoke","logout",self.actor),1)
        self.assertFalse(self.rpc("tla_session_allowed"))

if __name__=="__main__":
    unittest.main()
