"""V5.7.6 foundation contract on disposable PostgreSQL; never connects to production."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4
import os
import unittest

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

ROOT = Path(__file__).resolve().parents[1]
PORT = int(os.environ["TLA_TEST_POSTGRES_PORT"])
DB = "tla_withdrawal_" + uuid4().hex[:12]
MIGRATION = ROOT / "supabase/migrations/20261210204000_tla_v576_withdrawal_foundation.sql"
RPC = "SELECT public.tla_v576_submit_withdrawal(%s,%s,%s,%s)"
DECISIONS = ROOT / "supabase/migrations/20261210204600_tla_v576_withdrawal_decisions.sql"


def connect(database=DB, **kwargs):
    return psycopg.connect(host="127.0.0.1", port=PORT, dbname=database,
                           user="tla_qa", password="local-qa-only",
                           connect_timeout=5, options="-c statement_timeout=15000",
                           **kwargs)


FIXTURE = """
CREATE TABLE public.events (
    id uuid PRIMARY KEY, status text NOT NULL, archived_at timestamptz, name text NOT NULL DEFAULT 'Test event', slug text, event_date date NOT NULL DEFAULT current_date+1
);
CREATE TABLE public.event_rounds (
    id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES public.events,
    start_time timestamptz NOT NULL, round_number integer NOT NULL DEFAULT 1, capacity integer NOT NULL DEFAULT 1
);
CREATE TABLE public.event_slots (id uuid PRIMARY KEY, round_id uuid NOT NULL REFERENCES public.event_rounds, status text NOT NULL, position integer NOT NULL);
CREATE TABLE public.registrations (
    id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES public.events,
    round_id uuid NOT NULL REFERENCES public.event_rounds,
    poppo_id text NOT NULL, status text NOT NULL, category text NOT NULL,
    sponsor_id uuid, payment_status text, slot_id uuid NOT NULL REFERENCES public.event_slots,
    participant_name text NOT NULL DEFAULT 'Test participant', updated_at timestamptz DEFAULT now(),
    reviewed_at timestamptz, public_fee_coins_at_registration integer
);
CREATE TABLE public.event_waitlist (
    id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES public.events,
    poppo_id text NOT NULL, status text NOT NULL, declared_category text NOT NULL,
    sponsor_id uuid, preferred_round_id uuid REFERENCES public.event_rounds,
    participant_name text NOT NULL DEFAULT 'Test waitlist', updated_at timestamptz DEFAULT now(),
    position bigint NOT NULL DEFAULT 1, removed_at timestamptz, removed_by uuid, removal_reason text
);
CREATE TABLE public.audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES public.events,
    actor_user_id uuid, action text NOT NULL, entity_type text NOT NULL,
    entity_id uuid, details jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.admin_users(user_id uuid PRIMARY KEY,role text,is_active boolean,account_status text,must_change_password boolean,display_name text);
CREATE SCHEMA tla_sponsors;
CREATE TABLE tla_sponsors.members(id uuid PRIMARY KEY,event_id uuid,name text);
CREATE TABLE public.event_permissions(event_id uuid,user_id uuid,can_manage boolean);
CREATE TABLE public.tla_event_notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),audit_log_id uuid,recipient_user_id uuid,event_id uuid,actor_user_id uuid NOT NULL,event_name text,actor_name text,kind text,created_at timestamptz,read_at timestamptz,UNIQUE(recipient_user_id,audit_log_id),CONSTRAINT tla_event_notifications_kind_check CHECK(kind IN ('event_completed','event_archived')));
CREATE TABLE public.tla_github_capacity_notifications(recipient_user_id uuid,read_at timestamptz);
CREATE FUNCTION public.tla_get_event_snapshot(text) RETURNS jsonb LANGUAGE sql STABLE AS $qa$SELECT jsonb_build_object('id',id,'rounds','[]'::jsonb) FROM public.events WHERE slug=$1$qa$;
-- Test doubles for the existing auth/session layer. Actual device/session
-- authorization remains covered by the separate session-policy test suite.
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $qa$SELECT nullif(current_setting('tla.qa_actor',true),'')::uuid$qa$;
CREATE FUNCTION public.tla_session_allowed(boolean) RETURNS boolean LANGUAGE sql STABLE AS $qa$SELECT current_setting('tla.qa_session',true)='valid' AND auth.uid() IS NOT NULL$qa$;
CREATE FUNCTION public.tla_can_manage_event(uuid) RETURNS boolean LANGUAGE sql STABLE AS $qa$SELECT $1::text=current_setting('tla.qa_event',true) AND auth.uid() IS NOT NULL$qa$;
"""


class WithdrawalFoundation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with connect("tla_registration_test", autocommit=True) as db:
            for role in ("anon", "authenticated", "service_role"):
                if not db.execute("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=%s)", (role,)).fetchone()[0]:
                    db.execute(sql.SQL("CREATE ROLE {} NOLOGIN").format(sql.Identifier(role)))
            db.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(DB)))
        cls.addClassCleanup(cls.drop_database)
        with connect() as db:
            db.execute(FIXTURE)
            db.execute(MIGRATION.read_text(encoding="utf-8"))
            # Reuse the repository’s real participant removal procedures.
            import re
            for name in ("tla_v471_admin_remove_registration", "tla_v47_remove_waitlist"):
                definitions = []
                for source in sorted((ROOT / "supabase/v4").glob("[0-9]*.sql")) + sorted((ROOT / "supabase/migrations").glob("*.sql")):
                    pattern = rf"CREATE\s+OR\s+REPLACE\s+FUNCTION\s+(?:public\.)?{name}\s*\(.*?\bAS\s+(\$\w*\$).*?\1\s*;"
                    # Some legacy migration files omit the public qualifier.
                    definitions.extend(match.group() for match in re.finditer(pattern, source.read_text(encoding="utf-8"), re.I | re.S))
                if not definitions:
                    raise AssertionError(f"Existing removal function not found: {name}")
                db.execute(definitions[-1])
            db.execute(DECISIONS.read_text(encoding="utf-8"))
            for name in ("20261210205200_tla_v576_withdrawal_gateway.sql","20261210205800_tla_v576_withdrawal_integrations.sql"):
                db.execute((MIGRATION.parent / name).read_text(encoding="utf-8"))

    @classmethod
    def drop_database(cls):
        with connect("tla_registration_test", autocommit=True) as db:
            db.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(DB)))

    def setUp(self):
        self.event, self.round, self.reg, self.wait, self.sponsor, self.slot, self.actor = [uuid4() for _ in range(7)]
        with connect() as db:
            db.execute("UPDATE tla_withdrawal.control SET enabled=true")
            db.execute("INSERT INTO events(id,status,slug) VALUES (%s,'open',%s)", (self.event,"test-"+self.event.hex))
            db.execute("INSERT INTO admin_users VALUES (%s,'organizer',true,'active',false,'QA organizer')", (self.actor,))
            db.execute("INSERT INTO event_permissions VALUES (%s,%s,true)",(self.event,self.actor))
            db.execute("INSERT INTO tla_sponsors.members VALUES (%s,%s,'QA sponsor')",(self.sponsor,self.event))
            db.execute("INSERT INTO event_rounds(id,event_id,start_time) VALUES (%s,%s,now()+interval '3 days')", (self.round,self.event))
            db.execute("INSERT INTO event_slots VALUES (%s,%s,'available',1)", (self.slot,self.round))
            db.execute("INSERT INTO registrations(id,event_id,round_id,poppo_id,status,category,sponsor_id,payment_status,slot_id) VALUES (%s,%s,%s,'001234','confirmed','sponsor',%s,'paid',%s)",
                       (self.reg,self.event,self.round,self.sponsor,self.slot))
            db.execute("INSERT INTO event_waitlist(id,event_id,poppo_id,status,declared_category,sponsor_id,preferred_round_id) VALUES (%s,%s,'009876','waiting','public',NULL,NULL)",
                       (self.wait,self.event))

    def submit(self, poppo="001234", reason="Não posso participar", confirmed=True, role="service_role"):
        with connect() as db:
            db.execute(sql.SQL("SET LOCAL ROLE {}").format(sql.Identifier(role)))
            return db.execute(RPC, (self.event,poppo,reason,confirmed)).fetchone()[0]

    def requests(self):
        with connect() as db:
            return db.execute("SELECT registration_id,waitlist_entry_id,poppo_id,status,category,sponsor_id,payment_status,recovered_seats FROM tla_withdrawal.requests WHERE event_id=%s ORDER BY poppo_id", (self.event,)).fetchall()

    def test_registration_and_waitlist_preserved(self):
        self.submit()
        self.submit("009876")
        self.assertEqual(self.requests(), [
            (self.reg,None,"001234","pending","sponsor",self.sponsor,"paid",0),
            (None,self.wait,"009876","pending","public",None,None,0),
        ])
        with connect() as db:
            self.assertEqual(db.execute("SELECT status,payment_status FROM registrations WHERE id=%s",(self.reg,)).fetchone(),("confirmed","paid"))
            self.assertEqual(db.execute("SELECT status FROM event_waitlist WHERE id=%s",(self.wait,)).fetchone()[0],"waiting")
            self.assertEqual(db.execute("SELECT count(*) FROM audit_logs WHERE event_id=%s AND action='withdrawal_requested'",(self.event,)).fetchone()[0],2)

    def test_cutoff_boundary_exact(self):
        with connect() as db:
            values=db.execute("SELECT tla_withdrawal.deadline_expired('2030-01-01 19:00:00-03','2030-01-01 18:59:59.999999-03'),tla_withdrawal.deadline_expired('2030-01-01 19:00:00-03','2030-01-01 19:00:00-03'),tla_withdrawal.deadline_expired('2030-01-01 19:00:00-03','2030-01-01 19:00:00.000001-03')").fetchone()
            self.assertEqual(values,(False,False,True))

    def test_cutoff_event_first_group_and_no_identity_leak(self):
        with connect() as db:
            db.execute("INSERT INTO event_rounds(id,event_id,start_time,round_number) VALUES (%s,%s,now()+interval '47 hours',2)",(uuid4(),self.event))
        for poppo in ("001234","009876","000000"):
            self.assertEqual(self.submit(poppo),"DEADLINE_EXPIRED")
        self.assertEqual(self.requests(),[])
        with connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM audit_logs WHERE event_id=%s AND action='withdrawal_requested'",(self.event,)).fetchone()[0],0)
            snapshot=db.execute("SELECT public.tla_get_public_event_snapshot(%s)",("test-"+self.event.hex,)).fetchone()[0]
            self.assertTrue(snapshot["withdrawal_requests_enabled"])
            self.assertTrue(snapshot["withdrawal_deadline_expired"])
            self.assertIsNotNone(snapshot["withdrawal_deadline"])
            self.assertIsNotNone(snapshot["withdrawal_server_time"])

    def test_approval_after_cutoff_for_timely_request(self):
        self.assertEqual(self.submit(),"RECEIVED")
        with connect() as db:
            db.execute("UPDATE event_rounds SET start_time=now()+interval '47 hours' WHERE id=%s",(self.round,))
        self.assertEqual(self.submit("009876"),"DEADLINE_EXPIRED")
        self.assertEqual(self.decide(self.pending()[0])["code"],"approved")

    def test_concurrent_duplicate(self):
        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(lambda _: self.submit(), range(8)))
        self.assertEqual(len(self.requests()),1)
        with connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM audit_logs WHERE event_id=%s",(self.event,)).fetchone()[0],1)

    def test_invalid_input_and_unknown_id(self):
        for poppo,reason,confirmed in [("abc","valid reason",True),("001234","    ",True),("001234","a"*301,True),("001234","valid reason",False)]:
            with self.subTest(poppo=poppo,reason=reason[:12],confirmed=confirmed):
                with self.assertRaises(psycopg.errors.InvalidParameterValue):
                    self.submit(poppo,reason,confirmed)
        self.submit("0000000")
        self.assertEqual(self.requests(),[])

    def test_disabled_and_ineligible(self):
        with connect() as db:
            db.execute("UPDATE tla_withdrawal.control SET enabled=false")
        self.submit()
        with connect() as db:
            db.execute("UPDATE tla_withdrawal.control SET enabled=true")
            db.execute("UPDATE events SET withdrawal_requests_enabled=false WHERE id=%s",(self.event,))
        self.submit()
        with connect() as db:
            db.execute("UPDATE events SET withdrawal_requests_enabled=true,status='completed' WHERE id=%s",(self.event,))
        self.submit()
        with connect() as db:
            db.execute("UPDATE events SET status='open' WHERE id=%s",(self.event,))
            db.execute("UPDATE event_rounds SET start_time=now()-interval '1 minute' WHERE id=%s",(self.round,))
        self.submit()
        self.submit("009876")
        self.assertEqual(self.requests(),[])

    def test_closed_and_paused_eligible(self):
        with connect() as db:
            db.execute("UPDATE events SET status='closed' WHERE id=%s",(self.event,))
        self.submit()
        with connect() as db:
            db.execute("UPDATE events SET status='paused' WHERE id=%s",(self.event,))
        self.submit("009876")
        self.assertEqual(len(self.requests()),2)

    def test_no_direct_access(self):
        for role in ("anon","authenticated"):
            with self.subTest(role=role):
                with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                    self.submit(role=role)
        for role in ("anon","authenticated","service_role"):
            with connect() as db:
                db.execute(sql.SQL("SET LOCAL ROLE {}").format(sql.Identifier(role)))
                with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                    db.execute("SELECT * FROM tla_withdrawal.requests").fetchall()

    def test_history_survives_live_target_deletion(self):
        self.submit()
        with connect() as db:
            db.execute("DELETE FROM registrations WHERE id=%s",(self.reg,))
            self.assertEqual(db.execute("SELECT registration_id,live_registration_id FROM tla_withdrawal.requests WHERE event_id=%s",(self.event,)).fetchone(),(self.reg,None))


    def admin(self, query, params=(), *, event=None, session="valid", role="authenticated"):
        with connect() as db:
            db.execute("SELECT set_config('tla.qa_actor',%s,true),set_config('tla.qa_session',%s,true),set_config('tla.qa_event',%s,true)",
                       (str(self.actor),session,str(event or self.event)))
            db.execute(sql.SQL("SET LOCAL ROLE {}").format(sql.Identifier(role)))
            return db.execute(query,params).fetchone()[0]

    def pending(self):
        return self.admin("SELECT public.tla_v576_list_withdrawals(%s,false,30,0)",(self.event,))["items"]

    def decide(self, item, approve=True, verified=True, **kwargs):
        return self.admin("SELECT public.tla_v576_decide_withdrawal(%s,%s,%s,%s,%s)",
                          (item["id"],approve,verified,Jsonb(item["context"]),None),**kwargs)

    def test_notifications_and_metrics(self):
        self.submit()
        notices=self.admin("SELECT public.tla_v576_pending_withdrawals()")
        self.assertEqual(notices["pending_count"],1)
        item=notices["items"][0]
        self.assertIsNone(item["read_at"])
        self.assertTrue(self.admin("SELECT public.tla_v576_mark_withdrawal_read(%s)",(item["id"],)))
        notices=self.admin("SELECT public.tla_v576_pending_withdrawals()")
        self.assertEqual(notices["pending_count"],1)
        self.assertIsNotNone(notices["items"][0]["read_at"])
        self.assertEqual(self.decide(notices["items"][0])["recovered_seats"],1)
        metrics=self.admin("SELECT public.tla_v576_dashboard_metrics(NULL,NULL)")
        self.assertEqual((metrics["pending"],metrics["approved"],metrics["recovered_seats"]), (0,1,1))
        self.assertEqual(metrics["withdrawal_rate"],100)

    def test_lookup_and_rate_limit(self):
        self.submit()
        with connect() as db:
            db.execute("SET LOCAL ROLE service_role")
            self.assertEqual(db.execute("SELECT public.tla_v576_lookup_withdrawal(%s,%s)",(self.event,"001234")).fetchone()[0],{"status":"pending","kind":"registration"})
            self.assertIsNone(db.execute("SELECT public.tla_v576_lookup_withdrawal(%s,%s)",(self.event,"000000")).fetchone()[0])
            checks=[db.execute("SELECT public.tla_v576_check_rate_limit(%s,%s,%s)",(self.event,"a"*64,"b"*64)).fetchone()[0] for _ in range(4)]
            self.assertEqual(checks,[True,True,True,False])

    def test_paid_registration_approval_and_replay(self):
        self.submit()
        item=self.pending()[0]
        self.assertEqual(item['context']['sponsor_name'],'QA sponsor')
        self.assertEqual(self.decide(item),{"code":"approved","status":"approved","recovered_seats":1})
        self.assertEqual(self.decide(item)["code"],"already_resolved")
        with connect() as db:
            self.assertEqual(db.execute("SELECT status,payment_status FROM registrations WHERE id=%s",(self.reg,)).fetchone(),("cancelled","paid"))
            self.assertEqual(db.execute("SELECT recovered_seats FROM tla_withdrawal.requests WHERE id=%s",(item["id"],)).fetchone()[0],1)
        self.assertEqual(self.pending(),[])

    def test_waitlist_approval(self):
        self.submit("009876")
        item=self.pending()[0]
        self.assertEqual(self.decide(item)["recovered_seats"],0)
        with connect() as db:
            self.assertEqual(db.execute("SELECT status FROM event_waitlist WHERE id=%s",(self.wait,)).fetchone()[0],"removed")

    def test_rejection_no_cancellation(self):
        self.submit()
        item=self.pending()[0]
        self.assertEqual(self.decide(item,False,False)["code"],"rejected")
        with connect() as db:
            self.assertEqual(db.execute("SELECT status FROM registrations WHERE id=%s",(self.reg,)).fetchone()[0],"confirmed")

    def test_session_scope_and_identity_required(self):
        self.submit()
        item=self.pending()[0]
        for kwargs in ({"verified":False},{"session":"expired"},{"event":uuid4()},{"role":"anon"}):
            with self.subTest(kwargs=kwargs), self.assertRaises(psycopg.errors.InsufficientPrivilege):
                self.decide(item,**kwargs)
        self.assertEqual(len(self.pending()),1)

    def test_concurrent_approval(self):
        self.submit()
        item=self.pending()[0]
        with ThreadPoolExecutor(max_workers=2) as pool:
            codes=list(pool.map(lambda _: self.decide(item)["code"],range(2)))
        self.assertCountEqual(codes,["approved","already_resolved"])
        with connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM audit_logs WHERE entity_id=%s AND action='withdrawal_approved'",(item["id"],)).fetchone()[0],1)

    def test_transfer_requires_fresh_context(self):
        self.submit()
        item=self.pending()[0]
        with connect() as db:
            db.execute("UPDATE registrations SET category='tla',sponsor_id=NULL,updated_at=now() WHERE id=%s",(self.reg,))
        self.assertEqual(self.decide(item)["code"],"stale_context")
        self.assertEqual(self.decide(self.pending()[0])["code"],"approved")

    def test_external_removal_invalidates_pending(self):
        self.submit()
        item=self.pending()[0]
        with connect() as db:
            db.execute("UPDATE registrations SET status='cancelled' WHERE id=%s",(self.reg,))
        self.assertEqual(self.decide(item)["code"],"already_resolved")
        with connect() as db:
            self.assertEqual(db.execute("SELECT status FROM tla_withdrawal.requests WHERE id=%s",(item["id"],)).fetchone()[0],"invalidated")

    def test_event_completion_invalidates_pending(self):
        self.submit()
        with connect() as db:
            db.execute("UPDATE events SET status='completed' WHERE id=%s",(self.event,))
        self.assertEqual(self.pending(),[])
        self.assertEqual(self.requests()[0][3],"invalidated")

    def test_failed_approval_rolls_back(self):
        self.submit()
        item=self.pending()[0]
        with connect() as db:
            db.execute("ALTER TABLE registrations ADD CONSTRAINT qa_no_cancel CHECK (status<>'cancelled') NOT VALID")
        try:
            with self.assertRaises(psycopg.errors.CheckViolation):
                self.decide(item)
            self.assertEqual(len(self.pending()),1)
        finally:
            with connect() as db:
                db.execute("ALTER TABLE registrations DROP CONSTRAINT qa_no_cancel")


if __name__ == "__main__":
    unittest.main(verbosity=2)
