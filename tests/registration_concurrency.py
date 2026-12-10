"""Exercise the versioned registration RPC in an empty, runner-local PostgreSQL 17."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from time import monotonic, sleep
from uuid import UUID, uuid4
import os
import re
import unittest

import psycopg

ROOT = Path(__file__).resolve().parents[1]
# The test only connects to the disposable service published on runner loopback.
PORT = int(os.environ["TLA_TEST_POSTGRES_PORT"])
RPC = "SELECT public.tla_v42_register_with_consent(%s, %s, %s, %s, %s, false, true)"


def connect():
    return psycopg.connect(host="127.0.0.1", port=PORT, dbname="tla_registration_test",
                           user="tla_qa", password="local-qa-only", connect_timeout=5,
                           options="-c statement_timeout=30000")


def registration_functions():
    names = ("tla_register_internal", "tla_v42_register_with_consent")
    definitions = {}
    files = sorted((ROOT / "supabase/v4").glob("[0-9]*.sql"))
    files.extend(sorted((ROOT / "supabase/migrations").glob("*.sql")))
    for path in files:
        source = path.read_text(encoding="utf-8")
        for name in names:
            pattern = (rf"CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.{name}\s*\("
                       r".*?\bAS\s+(\$\w*\$).*?\1\s*;")
            for match in re.finditer(pattern, source, re.I | re.S):
                definitions[name] = match.group()
    return [definitions[name] for name in names]


def register(db, event, group, category, poppo_id):
    return db.execute(RPC, (event, group, category, "Participante de teste", poppo_id)).fetchone()[0]


def new_event(db, layout):
    event = uuid4()
    groups = []
    db.execute("INSERT INTO events(id,status,archived_at,registration_enabled,rules,registration_fee_coins) VALUES (%s, 'open', NULL, true, 'Teste', 20000)", (event,))
    for categories in layout:
        group = uuid4()
        groups.append(group)
        db.execute("INSERT INTO event_rounds VALUES (%s, %s, %s, 'open')",
                   (group, event, len(categories)))
        for category in set(categories):
            db.execute("INSERT INTO round_category_access VALUES (%s, %s, true)", (group, category))
        for index, category in enumerate(categories, start=1):
            db.execute("INSERT INTO event_slots (round_id, position, category, status) "
                       "VALUES (%s, %s, %s, 'available')", (group, index, category))
    return event, groups


class RegistrationConcurrency(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with connect() as db:
            db.execute((ROOT / "tests/fixtures/registration-contract.sql").read_text(encoding="utf-8"))
            db.execute("ALTER TABLE events ADD event_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date + 1)")
            for definition in registration_functions():
                db.execute(definition)

    def test_two_sessions(self):
        cases = [
            ("last public slot", [["public"]], 0, "public", "90000002", "sold_out"),
            ("pending ID in another group", [["tla"], ["public"]], 1, "public", "90000001", "duplicate"),
            ("confirmed ID in another group", [["public"], ["sponsor"]], 1, "sponsor", "90000001", "duplicate"),
        ]
        for label, layout, second_group, second_category, second_id, rejection in cases:
            with self.subTest(case=label), connect() as observer:
                observer.autocommit = True
                event, groups = new_event(observer, layout)
                with connect() as first, connect() as second, ThreadPoolExecutor(max_workers=1) as pool:
                    try:
                        initial = register(first, event, groups[0], layout[0][0], "90000001")
                        contender = pool.submit(register, second, event, groups[second_group],
                                                second_category, second_id)
                        deadline = monotonic() + 10
                        while monotonic() < deadline:
                            if contender.done():
                                self.fail("Second session finished before the first transaction committed")
                            blocked = observer.execute("SELECT %s = ANY(pg_blocking_pids(%s))",
                                                       (first.info.backend_pid, second.info.backend_pid)).fetchone()[0]
                            if blocked:
                                break
                            sleep(0.02)
                        else:
                            self.fail("Expected overlapping database transactions")
                    finally:
                        first.commit()
                    with self.assertRaises(psycopg.Error) as failure:
                        contender.result(timeout=10)
                    second.rollback()
                error = failure.exception
                if rejection == "sold_out":
                    self.assertEqual(error.sqlstate, "P0001")
                    self.assertEqual(error.diag.message_primary, "Sem vagas disponiveis")
                else:
                    self.assertEqual(error.sqlstate, "23505")
                    self.assertEqual(error.diag.constraint_name, "idx_unique_active_poppo")
                records = observer.execute("SELECT id, status FROM registrations WHERE event_id=%s", (event,)).fetchall()
                expected_status = "confirmed" if layout[0][0] == "public" else "pending"
                self.assertEqual(records, [(UUID(initial["registration_id"]), expected_status)])
                if second_group:
                    next_result = register(observer, event, groups[second_group], second_category, "90000003")
                    self.assertEqual(next_result["position"], 1)

    def test_64_distinct_registrations(self):
        categories = ["public"] * 4 + ["tla"] * 2 + ["sponsor"] * 2
        with connect() as db:
            event, groups = new_event(db, [categories] * 8)
        start = Barrier(64, timeout=30)

        def participate(index):
            with connect() as db:
                start.wait()
                return register(db, event, groups[index // 8], categories[index % 8], str(91000000 + index))

        with ThreadPoolExecutor(max_workers=64) as pool:
            outcomes = list(pool.map(participate, range(64)))
        self.assertEqual(len({result["registration_id"] for result in outcomes}), 64)
        with connect() as db:
            totals = db.execute(
                "SELECT count(DISTINCT slot_id), count(DISTINCT poppo_id), "
                "count(*) FILTER (WHERE status='confirmed' AND category='public'), "
                "count(*) FILTER (WHERE status='pending' AND category IN ('tla','sponsor')), "
                "count(rules_accepted_at) FROM registrations WHERE event_id=%s", (event,)
            ).fetchone()
        self.assertEqual(totals, (64, 64, 32, 32, 64))


if __name__ == "__main__":
    unittest.main(verbosity=2)
