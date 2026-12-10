"""V5.7.6 foundation contract on disposable PostgreSQL; never connects to production."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4
import os
import unittest

import psycopg
from psycopg import sql

ROOT = Path(__file__).resolve().parents[1]
PORT = int(os.environ["TLA_TEST_POSTGRES_PORT"])
DB = "tla_withdrawal_" + uuid4().hex[:12]
MIGRATION = ROOT / "supabase/migrations/20261210204000_tla_v576_withdrawal_foundation.sql"
RPC = "SELECT public.tla_v576_submit_withdrawal(%s,%s,%s,%s)"


def connect(database=DB, **kwargs):
    return psycopg.connect(host="127.0.0.1", port=PORT, dbname=database,
                           user="tla_qa", password="local-qa-only",
                           connect_timeout=5, options="-c statement_timeout=15000",
                           **kwargs)


FIXTURE = """
CREATE TABLE public.events (
    id uuid PRIMARY KEY, status text NOT NULL, archived_at timestamptz
);
CREATE TABLE public.event_rounds (
    id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES public.events,
    start_time timestamptz NOT NULL
);
CREATE TABLE public.registrations (
    id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES public.events,
    round_id uuid NOT NULL REFERENCES public.event_rounds,
    poppo_id text NOT NULL, status text NOT NULL, category text NOT NULL,
    sponsor_id uuid, payment_status text
);
CREATE TABLE public.event_waitlist (
    id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES public.events,
    poppo_id text NOT NULL, status text NOT NULL, declared_category text NOT NULL,
    sponsor_id uuid, preferred_round_id uuid REFERENCES public.event_rounds
);
CREATE TABLE public.audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES public.events,
    actor_user_id uuid, action text NOT NULL, entity_type text NOT NULL,
    entity_id uuid, details jsonb
);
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

    @classmethod
    def drop_database(cls):
        with connect("tla_registration_test", autocommit=True) as db:
            db.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(DB)))

    def setUp(self):
        self.event, self.round, self.reg, self.wait, self.sponsor = [uuid4() for _ in range(5)]
        with connect() as db:
            db.execute("UPDATE tla_withdrawal.control SET enabled=true")
            db.execute("INSERT INTO events(id,status) VALUES (%s,'open')", (self.event,))
            db.execute("INSERT INTO event_rounds VALUES (%s,%s,now()+interval '1 day')", (self.round,self.event))
            db.execute("INSERT INTO registrations VALUES (%s,%s,%s,'001234','confirmed','sponsor',%s,'paid')",
                       (self.reg,self.event,self.round,self.sponsor))
            db.execute("INSERT INTO event_waitlist VALUES (%s,%s,'009876','waiting','public',NULL,NULL)",
                       (self.wait,self.event))

    def submit(self, poppo="001234", reason="Não posso participar", confirmed=True, role="service_role"):
        with connect() as db:
            db.execute(sql.SQL("SET LOCAL ROLE {}").format(sql.Identifier(role)))
            db.execute(RPC, (self.event,poppo,reason,confirmed))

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


if __name__ == "__main__":
    unittest.main(verbosity=2)
