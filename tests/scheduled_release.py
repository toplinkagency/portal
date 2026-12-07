"""Pilar 02: exercise the release transaction on disposable PostgreSQL 17."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import os
from pathlib import Path
import time
import unittest
from uuid import uuid4

import psycopg

ROOT = Path(__file__).resolve().parents[1]
NAME = "tla_automatic_release_test"
PORT = int(os.environ["TLA_TEST_POSTGRES_PORT"])
RUN = "SELECT * FROM tla_automation.run_reserved_release(%s,%s,%s,%s,%s)"


def connect(name=NAME):
    return psycopg.connect(host="127.0.0.1", port=PORT, dbname=name, user="tla_qa",
                           password="local-qa-only", connect_timeout=5,
                           options="-c statement_timeout=15000", autocommit=True)


def clock(db):
    return db.execute("SELECT clock_timestamp()").fetchone()[0]


class AutomaticRelease(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with connect("tla_registration_test") as db:
            db.execute("CREATE DATABASE tla_automatic_release_test")
        with connect() as db:
            db.execute((ROOT / "tests/fixtures/registration-contract.sql").read_text())
            db.execute("""
                CREATE SCHEMA auth;
                CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
                  SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
                ALTER TABLE events ADD event_date date NOT NULL DEFAULT current_date + 1;
                ALTER TABLE event_rounds ADD start_time timestamptz DEFAULT now() + interval '1 day';
                CREATE TABLE admin_users(user_id uuid PRIMARY KEY,role text,is_active bool,
                                         account_status text,must_change_password bool);
                CREATE TABLE event_permissions(event_id uuid,user_id uuid,can_manage bool);
                CREATE TABLE audit_logs(event_id uuid,actor_user_id uuid,action text,entity_type text,
                                        entity_id uuid,details jsonb);
                CREATE FUNCTION public.tla_can_manage_event(p_event_id uuid) RETURNS boolean
                LANGUAGE sql STABLE AS $$
                  SELECT EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.is_active
                    AND a.account_status='active' AND NOT a.must_change_password AND
                    (a.role='super_admin' OR EXISTS (SELECT 1 FROM public.event_permissions e
                     WHERE e.user_id=a.user_id AND e.event_id=p_event_id AND e.can_manage))) $$;
            """)
            for role in ("anon", "authenticated"):
                if not db.execute("SELECT 1 FROM pg_roles WHERE rolname=%s", (role,)).fetchone():
                    db.execute(psycopg.sql.SQL("CREATE ROLE {}").format(psycopg.sql.Identifier(role)))
            db.execute((ROOT / "supabase/migrations/20261207153000_tla_v5_reserved_release.sql")
                       .read_text(encoding="utf-8"))

    def setUp(self):
        self.db = connect()
        self.addCleanup(self.db.close)
        self.actor, self.event, self.group = (uuid4() for _ in range(3))
        self.db.execute("INSERT INTO admin_users VALUES (%s,'organizer',true,'active',false)", (self.actor,))
        self.db.execute("INSERT INTO events(id,status,registration_enabled) VALUES (%s,'open',false)", (self.event,))
        self.db.execute("INSERT INTO event_permissions VALUES (%s,%s,true)", (self.event,self.actor))
        self.db.execute("INSERT INTO event_rounds(id,event_id,capacity,status) VALUES (%s,%s,6,'open')",
                        (self.group,self.event))
        self.slots = []
        for pos, (category, status) in enumerate((
                ("tla","available"),("sponsor","available"),("tla","available"),
                ("tla","blocked"),("tla","available"),("public","available"),("tla","available")), 1):
            slot = self.db.execute("INSERT INTO event_slots(round_id,position,category,status) "
                                   "VALUES (%s,%s,%s,%s) RETURNING id",
                                   (self.group,pos,category,status)).fetchone()[0]
            self.slots.append(slot)
        for pos, state in ((2, "pending"), (4, "confirmed")):
            self.db.execute("INSERT INTO registrations(event_id,round_id,slot_id,poppo_id,participant_name,"
                            "category,status,flagged_for_review) VALUES(%s,%s,%s,%s,'QA','tla',%s,false)",
                            (self.event,self.group,self.slots[pos],str(pos),state))

    def args(self, delta=timedelta(minutes=-1), category="tla"):
        return (uuid4(), self.event, self.actor, category, clock(self.db) + delta)

    def invoke(self, args):
        return self.db.execute(RUN, args).fetchone()

    def categories(self):
        return [r[0] for r in self.db.execute("SELECT category FROM event_slots WHERE round_id=%s ORDER BY position",
                                               (self.group,))]

    def test_exact_boundary_and_timezone(self):
        for zone in ("UTC","America/Sao_Paulo","Europe/Lisbon"):
            self.db.execute("SELECT set_config('TimeZone',%s,false)", (zone,))
            rows = self.db.execute("""
                WITH t AS (SELECT '2026-12-09 23:55:00-03'::timestamptz AS scheduled)
                SELECT tla_automation.release_window(scheduled, scheduled+delta)
                FROM t, unnest(ARRAY[interval '-1 microsecond',interval '0',interval '14 minutes 59.999999 seconds',
                   interval '15 minutes',interval '15 minutes 0.000001 seconds']) WITH ORDINALITY AS d(delta,n)
                ORDER BY n""").fetchall()
            self.assertEqual([x[0] for x in rows], ["scheduled","due","due","due","review_required"])

    def test_expiry_retry_and_early_delivery(self):
        before = self.categories()
        self.assertEqual(self.invoke(self.args(timedelta(minutes=2))), ("scheduled","not_due",0))
        for category in ("tla","sponsor"):
            args = self.args(timedelta(minutes=-16), category)
            for _ in range(2):
                self.assertEqual(self.invoke(args), ("review_required","release_window_expired",0))
            with self.assertRaises(psycopg.errors.InvalidParameterValue):
                self.invoke((*args[:-1], clock(self.db)))
        self.assertEqual(before, self.categories())
        self.assertEqual(self.db.execute("SELECT count(*) FROM audit_logs WHERE event_id=%s",
                                         (self.event,)).fetchone()[0], 0)

    def test_categories_capacity_idempotency_and_closed_registration(self):
        args = self.args()
        def deliver():
            with connect() as db:
                return db.execute(RUN,args).fetchone()
        with ThreadPoolExecutor(2) as pool:
            deliveries = [pool.submit(deliver) for _ in range(2)]
            self.assertEqual([f.result() for f in deliveries], [("completed","released",1)] * 2)
        self.assertEqual(self.categories(), ["public","sponsor","tla","tla","tla","public","tla"])
        self.assertEqual(self.invoke(self.args()), ("completed","no_eligible_slots",0))
        self.assertEqual(self.invoke(self.args(category="sponsor")), ("completed","released",1))
        self.assertEqual(self.db.execute("SELECT registration_enabled FROM events WHERE id=%s",
                                         (self.event,)).fetchone(), (False,))
        self.assertEqual(self.db.execute("SELECT count(*) FROM audit_logs WHERE event_id=%s",
                                         (self.event,)).fetchone()[0], 2)

    def test_deadline_crossed_waiting_for_real_lock(self):
        before = self.categories()
        with connect() as blocker, connect() as worker, ThreadPoolExecutor(1) as pool:
            with blocker.transaction():
                blocker.execute("SELECT id FROM event_rounds WHERE id=%s FOR UPDATE", (self.group,))
                pid = worker.info.backend_pid
                args = self.args(timedelta(minutes=-15, seconds=3))
                future = pool.submit(lambda: worker.execute(RUN,args).fetchone())
                until = time.monotonic() + 2
                while not self.db.execute("SELECT cardinality(pg_blocking_pids(%s)) > 0", (pid,)).fetchone()[0]:
                    if time.monotonic() >= until:
                        self.fail("Worker did not reach the round lock in time")
                    time.sleep(0.02)
                self.db.execute("SELECT pg_sleep(greatest(0,extract(epoch from "
                                "(%s::timestamptz + interval '15 minutes' - clock_timestamp()))) + 0.05)",
                                (args[-1],))
            self.assertEqual(future.result(), ("review_required","release_window_expired",0))
        self.assertEqual(before,self.categories())

    def test_rollback_if_the_batch_cannot_finish_in_time(self):
        self.db.execute("CREATE FUNCTION public.qa_delay_release() RETURNS trigger LANGUAGE plpgsql AS $$ "
                        "BEGIN PERFORM pg_sleep(2); RETURN NEW; END $$")
        self.db.execute("CREATE TRIGGER qa_delay AFTER UPDATE OF category ON event_slots "
                        "FOR EACH ROW EXECUTE FUNCTION public.qa_delay_release()")
        try:
            before = self.categories()
            args = self.args(timedelta(minutes=-15, seconds=1))
            self.assertEqual(self.invoke(args), ("review_required","release_window_expired",0))
            self.assertEqual(before,self.categories())
            self.assertEqual(self.db.execute("SELECT count(*) FROM audit_logs WHERE event_id=%s",
                                             (self.event,)).fetchone(), (0,))
        finally:
            self.db.execute("DROP TRIGGER qa_delay ON event_slots")
            self.db.execute("DROP FUNCTION public.qa_delay_release()")

    def test_permissions_and_manual_compatibility(self):
        self.db.execute("SELECT set_config('request.jwt.claim.sub',%s,false)", (str(self.actor),))
        result = self.db.execute("SELECT public.tla_release_slot_to_public(%s)", (self.slots[1],)).fetchone()[0]
        self.assertEqual((result["previous_category"],result["new_category"],result["public_registration_open"]),
                         ("sponsor","public",False))
        self.db.execute("UPDATE event_permissions SET can_manage=false WHERE event_id=%s", (self.event,))
        self.assertEqual(self.invoke(self.args()), ("review_required","permission_revoked",0))
        self.assertEqual(self.categories()[0], "tla")
        for role in ("anon","authenticated"):
            self.assertFalse(self.db.execute("SELECT has_schema_privilege(%s,'tla_automation','USAGE') "
                                             "OR has_function_privilege(%s,'tla_automation.run_reserved_release"
                                             "(uuid,uuid,uuid,text,timestamptz)','EXECUTE')", (role,role)).fetchone()[0])


if __name__ == "__main__":
    unittest.main(verbosity=2)
