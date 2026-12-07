"""Exercise dashboard scoping and history on the ephemeral CI PostgreSQL instance."""
import os
from pathlib import Path
from uuid import UUID, uuid4
import unittest

from registration_concurrency import connect
import psycopg

ROOT = Path(__file__).resolve().parents[1]
FUNCTION = "public.tla_v5_dashboard(text,date,date)"


class Dashboard(unittest.TestCase):
    def test_role_period_and_lifecycle(self):
        with connect() as db:
            # The previous test owns a committed, unrelated registration fixture.
            # Use a separate database on the disposable runner for this schema.
            db.autocommit = True
            db.execute("CREATE DATABASE tla_dashboard_test")
        with psycopg.connect(host="127.0.0.1", port=int(os.environ["TLA_TEST_POSTGRES_PORT"]), dbname="tla_dashboard_test",
                             user="tla_qa", password="local-qa-only") as db:
            db.execute("""
                CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
                CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
                  $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
                CREATE TABLE admin_users(user_id uuid,role text,is_active bool,account_status text,must_change_password bool);
                CREATE TABLE events(id uuid PRIMARY KEY,name text,event_date date,status text,archived_at timestamptz);
                CREATE TABLE event_permissions(event_id uuid,user_id uuid,can_manage bool);
                CREATE OR REPLACE FUNCTION public.tla_can_manage_event(p_event_id uuid)
                 RETURNS boolean
                 LANGUAGE sql
                 STABLE SECURITY DEFINER
                 SET search_path TO ''
                AS $function$
                 SELECT EXISTS (
                   SELECT 1 FROM public.admin_users a
                   WHERE a.user_id=auth.uid() AND a.is_active=true
                     AND a.account_status='active'
                     AND a.must_change_password=false
                     AND (
                       a.role='super_admin' OR
                       (a.role='organizer' AND EXISTS (
                         SELECT 1 FROM public.event_permissions ep
                         WHERE ep.event_id=p_event_id AND ep.user_id=a.user_id AND ep.can_manage=true
                       ))
                     )
                 );
                $function$
                ;
                CREATE TABLE registrations(event_id uuid,status text,category text,reviewed_at timestamptz,created_at timestamptz);
                CREATE TABLE event_rounds(event_id uuid,capacity int,start_time timestamptz);
                CREATE TABLE event_waitlist(event_id uuid,status text);
                CREATE TABLE tla_event_metric_snapshots(event_id uuid REFERENCES events ON DELETE CASCADE,metrics jsonb);
            """)
            paths = list((ROOT / "supabase").glob("**/*_tla_v5_executive_dashboard.sql"))
            self.assertEqual(len(paths), 1)
            db.execute(paths[0].read_text(encoding="utf-8"))
            boss, admin, blocked = (uuid4() for _ in range(3))
            own, other, old = (uuid4() for _ in range(3))
            day = db.execute("SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date").fetchone()[0]
            for uid, role, active in ((boss,"super_admin",True),(admin,"organizer",True),(blocked,"organizer",False)):
                db.execute("INSERT INTO admin_users VALUES (%s,%s,%s,'active',false)", (uid,role,active))
            for eid, name, delta, status in ((own,"Evento atribuído",0,"open"),(other,"Outro evento",10,"open"),(old,"Histórico",-20,"completed")):
                db.execute("INSERT INTO events VALUES (%s,%s,%s::date + %s,%s,NULL)", (eid,name,day,delta,status))
                db.execute("INSERT INTO event_rounds VALUES (%s,8,now())",(eid,))
            db.execute("INSERT INTO event_permissions VALUES (%s,%s,true)",(own,admin))
            for eid, state, category in ((own,"confirmed","public"),(own,"pending","tla"),(own,"rejected","tla"),(other,"pending","sponsor"),(old,"confirmed","tla")):
                db.execute("INSERT INTO registrations VALUES (%s,%s,%s,NULL,now())",(eid,state,category))
            db.execute("INSERT INTO event_waitlist VALUES (%s,'waiting'),(%s,'promoted')",(own,own))
            db.execute("UPDATE events SET archived_at=now() WHERE id=%s",(old,))
            db.execute("""INSERT INTO tla_event_metric_snapshots VALUES
                        (%s,'{"capacity":8,"confirmed":4,"pending":0,"categories":{"tla":4}}')""",(old,))
            self.assertFalse(db.execute("SELECT has_function_privilege('anon',%s,'execute')",(FUNCTION,)).fetchone()[0])
            self.assertTrue(db.execute("SELECT has_function_privilege('authenticated',%s,'execute')",(FUNCTION,)).fetchone()[0])

            def get(uid, period):
                db.execute("SELECT set_config('request.jwt.claim.sub',%s,true)",(str(uid),))
                db.execute("SET LOCAL ROLE authenticated")
                try:
                    return db.execute("SELECT tla_v5_dashboard(%s,NULL,NULL)",(period,)).fetchone()[0]
                finally:
                    if db.info.transaction_status != psycopg.pq.TransactionStatus.INERROR:
                        db.execute("RESET ROLE")

            data = get(admin,"all")
            self.assertEqual({UUID(e["id"]) for e in data["events"]},{own})
            self.assertEqual(data["totals"],{"events":1,"capacity":8,"confirmed":1,"reserved":2,"pending":1,
                                             "waiting":1,"tla":0,"sponsor":0,"public":1})
            self.assertEqual({UUID(o["id"]) for o in data["operations"]},{own})
            today = get(boss,"today")
            self.assertEqual(today["totals"]["events"],1)
            self.assertEqual({UUID(o["id"]) for o in today["operations"]},{own,other})
            self.assertEqual(get(boss,"all")["totals"]["confirmed"],5)
            db.execute("UPDATE events SET archived_at=NULL WHERE id=%s",(old,))
            self.assertEqual(get(boss,"all")["totals"]["confirmed"],2)
            db.execute("DELETE FROM events WHERE id=%s",(old,))
            self.assertEqual(get(boss,"all")["totals"]["confirmed"],1)
            self.assertEqual(len(get(boss,"all")["events"]),2)
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), db.transaction():
                get(blocked,"all")



if __name__ == "__main__":
    unittest.main(verbosity=2)
