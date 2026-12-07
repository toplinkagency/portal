"""Exercise administrative bookings on the workflow's disposable PostgreSQL service."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4
import unittest

import psycopg
from scheduled_release import ROOT, connect

MIGRATION = ROOT / "supabase/migrations/20261207220000_tla_admin_add_participant.sql"
ADD = "SELECT public.tla_admin_add_participant(%s,%s,%s,%s,%s,%s)"


class ManualRegistration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with connect() as db:
            db.execute("ALTER TABLE registrations ADD COLUMN IF NOT EXISTS reviewed_at timestamptz")
            db.execute(MIGRATION.read_text(encoding="utf-8"))

    def setUp(self):
        self.db = connect()
        self.addCleanup(self.db.close)
        self.actor, self.event, self.group = (uuid4() for _ in range(3))
        self.db.execute("INSERT INTO admin_users VALUES(%s,'organizer',true,'active',false)", (self.actor,))
        self.db.execute("INSERT INTO events(id,status,registration_enabled,registration_fee_coins) VALUES(%s,'closed',false,20000)", (self.event,))
        self.db.execute("INSERT INTO event_permissions VALUES(%s,%s,true)", (self.event,self.actor))
        self.db.execute("INSERT INTO event_rounds(id,event_id,capacity,status,round_number) VALUES(%s,%s,3,'closed',1)", (self.group,self.event))
        for i, cat in enumerate(["tla","sponsor","public"],1):
            self.db.execute("INSERT INTO event_slots(round_id,position,category,status) VALUES(%s,%s,%s,'available')",(self.group,i,cat))
        self.db.execute("SELECT set_config('request.jwt.claim.sub',%s,false)", (str(self.actor),))

    def args(self, poppo="81011", category="tla"):
        return (self.event,self.group,category,"Convidado QA",poppo,uuid4())

    def test_private_group_payment_retry_and_audit(self):
        args=self.args(category="public")
        for _ in range(2):
            self.assertEqual(self.db.execute(ADD,args).fetchone()[0],args[-1])
        self.assertEqual(self.db.execute("SELECT status,payment_status,public_fee_coins_at_registration,rules_accepted_at FROM registrations WHERE id=%s",(args[-1],)).fetchone(),("confirmed","pending",20000,None))
        self.assertEqual(self.db.execute("SELECT count(*) FROM audit_logs WHERE entity_id=%s AND actor_user_id=%s AND action='registration_added_by_admin'",(args[-1],self.actor)).fetchone()[0],1)
        with self.assertRaisesRegex(psycopg.Error,"inscrição ativa"):
            self.db.execute(ADD,self.args(category="sponsor"))

    def test_permissions_queue_and_lifecycle(self):
        signature="public.tla_admin_add_participant(uuid,uuid,text,text,text,uuid)"
        self.assertFalse(self.db.execute("SELECT has_function_privilege('anon',%s,'EXECUTE')",(signature,)).fetchone()[0])
        self.db.execute("SELECT set_config('request.jwt.claim.sub',%s,false)",(str(uuid4()),))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.db.execute(ADD,self.args())
        self.db.execute("SELECT set_config('request.jwt.claim.sub',%s,false)",(str(self.actor),))
        self.db.execute("INSERT INTO event_waitlist(event_id,poppo_id,status) VALUES(%s,'81011','waiting')",(self.event,))
        with self.assertRaisesRegex(psycopg.Error,"lista de espera"):
            self.db.execute(ADD,self.args())
        with self.assertRaisesRegex(psycopg.Error,"Sem vagas"):
            self.db.execute(ADD,(self.event,uuid4(),"tla","Nome QA","81012",uuid4()))
        self.db.execute("UPDATE events SET status='completed' WHERE id=%s",(self.event,))
        with self.assertRaisesRegex(psycopg.Error,"concluído"):
            self.db.execute(ADD,self.args("81013"))
        self.db.execute("UPDATE events SET archived_at=now() WHERE id=%s",(self.event,))
        with self.assertRaisesRegex(psycopg.Error,"arquivado"):
            self.db.execute(ADD,self.args("81014"))

    def test_simultaneous_last_slot(self):
        barrier=Barrier(2)
        def attempt(poppo):
            with connect() as db:
                db.execute("SELECT set_config('request.jwt.claim.sub',%s,false)",(str(self.actor),))
                barrier.wait(timeout=5)
                try:
                    db.execute(ADD,self.args(poppo))
                    return True
                except psycopg.errors.RaiseException as error:
                    self.assertIn("Sem vagas",str(error))
                    return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(attempt,["81021","81022"])),[False,True])


if __name__=="__main__":
    unittest.main(verbosity=2)
