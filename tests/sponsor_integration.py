"""Apply the release on the disposable PostgreSQL 17 service used by the existing workflow."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4
import unittest

import psycopg
from psycopg.types.json import Jsonb
from scheduled_release import ROOT, connect

MIGRATIONS = ROOT / "supabase/migrations"


class SponsorIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with connect() as db:
            db.execute("""
                DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF; END $$;
                ALTER TABLE events ADD host_name text, ADD host_poppo_id text, ADD sponsors text,
                  ADD whatsapp_url text, ADD waitlist_sequence bigint DEFAULT 0;
                ALTER TABLE registrations ADD updated_at timestamptz DEFAULT now(), ADD created_at timestamptz DEFAULT now();
                ALTER TABLE event_waitlist ADD id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ADD participant_name text,
                  ADD preferred_round_id uuid, ADD position bigint, ADD declared_category text,
                  ADD flagged_for_review boolean, ADD created_at timestamptz DEFAULT now(), ADD updated_at timestamptz,
                  ADD rules_accepted_at timestamptz, ADD rules_fingerprint text, ADD promoted_at timestamptz,
                  ADD promoted_by uuid, ADD promoted_registration_id uuid;
                ALTER TABLE event_waitlist ALTER COLUMN status SET DEFAULT 'waiting';
            """)
            db.execute((MIGRATIONS / "20261205234800_tla_v494_transfer_waitlist_category.sql").read_text(encoding="utf-8"))
            for path in sorted(MIGRATIONS.glob("20261208*.sql")):
                db.execute(path.read_text(encoding="utf-8"))

    def setUp(self):
        self.db = connect()
        self.addCleanup(self.db.close)
        self.actor,self.ev,self.group,self.a,self.b=(uuid4() for _ in range(5))
        self.db.execute("INSERT INTO admin_users VALUES(%s,'organizer',true,'active',false)",(self.actor,))
        self.db.execute("SELECT set_config('request.jwt.claim.sub',%s,false)",(str(self.actor),))
        self.db.execute("INSERT INTO events(id,name,slug,status,registration_enabled,waitlist_enabled) VALUES(%s,'QA',%s,'open',true,true)",(self.ev,str(self.ev)))
        self.db.execute("INSERT INTO event_permissions VALUES(%s,%s,true)",(self.ev,self.actor))
        self.db.execute("INSERT INTO event_rounds(id,event_id,capacity,status,round_number) VALUES(%s,%s,3,'open',1)",(self.group,self.ev))
        self.db.execute("INSERT INTO round_category_access(round_id,category,is_open) VALUES(%s,'sponsor',true)",(self.group,))
        self.members=[{"id":str(self.a),"name":"STARK"},{"id":str(self.b),"name":"777"}]

    def rpc(self,name,*args):
        return self.db.execute("SELECT public."+name+"("+",".join(["%s"]*len(args))+")",args).fetchone()[0]

    def configure(self,mode="multiple",mapping=None):
        self.rpc("tla_set_sponsor_config",self.ev,mode,Jsonb(self.members if mode=="multiple" else []),Jsonb(mapping or {}))

    def slot(self,pos,sponsor=None):
        return self.db.execute("INSERT INTO event_slots(round_id,position,category,status,sponsor_id) VALUES(%s,%s,'sponsor','available',%s) RETURNING id",(self.group,pos,sponsor)).fetchone()[0]

    def join(self,sponsor,poppo="8765",phone=None,consent=False):
        return self.rpc("tla_sponsor_waitlist_join",self.ev,"Pessoa QA",poppo,None,"sponsor",True,False,sponsor,phone,consent)

    def test_explicit_migration_and_rename(self):
        slot=self.slot(1)
        reg=self.rpc("tla_admin_add_participant",self.ev,self.group,"sponsor","Pessoa QA","12345",uuid4())
        wait=self.rpc("tla_waitlist_join_contact",self.ev,"Outra pessoa","8765",None,"sponsor",True,False,None,False)
        with self.assertRaises(psycopg.Error):
            self.configure(mapping={"slots":{str(slot):str(self.a)}})
        self.assertEqual(self.rpc("tla_sponsor_config",self.ev)["mode"],"single")
        mapping={"slots":{str(slot):str(self.a)},"registrations":{str(reg):str(self.a)},"waiting":{wait["waitlist_id"]:str(self.b)}}
        self.configure(mapping=mapping)
        self.members[0]["name"]="  STARK   Portugal "
        self.configure()
        self.assertEqual(self.rpc("tla_admin_list_registrations",self.ev)[0]["sponsor_name"],"STARK Portugal")
        with self.assertRaises(psycopg.Error):
            self.configure("none")
        self.members[1]["name"]="stark portugal"
        with self.assertRaises(psycopg.Error): self.configure()

    def test_none_and_named_concurrency(self):
        self.configure("none")
        with self.assertRaises(psycopg.Error): self.slot(1)
        self.configure()
        self.slot(1,self.a);self.slot(2,self.b)
        gate=Barrier(2)
        def book(poppo):
            with connect() as db:
                gate.wait(timeout=4)
                try:
                    db.execute("SELECT public.tla_sponsor_register(%s,%s,'sponsor',%s,%s,false,true,%s)",(self.ev,self.group,"Pessoa QA",poppo,self.a))
                    return True
                except psycopg.errors.RaiseException as err:
                    self.assertIn("Sem vagas",str(err))
                    return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(book,["23450","23451"])),[False,True])
        self.assertEqual(self.rpc("tla_v471_admin_available_slots",self.ev)[0]["sponsor_id"],str(self.b))
        booked=self.rpc("tla_admin_list_registrations",self.ev)[0]
        self.assertEqual(booked["status"],"pending")
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA",booked["poppo_id"],False,True,self.b)
        receipt=self.rpc("tla_sponsor_operations",self.ev,"preview",self.b,None,None)
        self.assertEqual(len(receipt),1)
        self.rpc("tla_sponsor_operations",self.ev,"release",self.b,None,receipt)
        self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"preview",self.b,None,None),[])
        self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"metrics",None,None,None)[1]["released"],1)

    def test_contact_consent_scope_and_promotion(self):
        self.configure();self.slot(1,self.a);self.slot(2,self.b)
        with self.assertRaises(psycopg.Error): self.join(self.a,phone="+5511999999999")
        entry=self.join(self.a,phone="+5511999999999",consent=True)
        other=self.join(self.b,"8766")
        self.assertEqual(other["position"],entry["position"]+1)
        self.assertNotIn("whatsapp",entry)
        waiting=self.rpc("tla_v471_list_waitlist",self.ev)
        self.assertEqual(waiting[0]["whatsapp"],"+5511999999999");self.assertIsNone(waiting[1]["whatsapp"])
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_sponsor_promote_waitlist",entry["waitlist_id"],self.group,"sponsor","Confirmação",self.b,False)
        self.rpc("tla_sponsor_promote_waitlist",entry["waitlist_id"],self.group,"sponsor","Confirmação",self.a,False)
        self.assertEqual(self.rpc("tla_lookup_registration_internal",self.ev,"8765")["sponsor_name"],"STARK")
        self.assertNotIn("whatsapp",self.rpc("tla_lookup_registration_internal",self.ev,"8765"))
        self.db.execute("SELECT set_config('request.jwt.claim.sub',%s,false)",(str(uuid4()),))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege): self.rpc("tla_v471_list_waitlist",self.ev)
        self.assertFalse(self.db.execute("SELECT has_schema_privilege('anon','tla_contact','USAGE')").fetchone()[0])
        self.assertFalse(self.db.execute("SELECT has_table_privilege('authenticated','tla_contact.waitlist_numbers','SELECT')").fetchone()[0])

    def test_individual_and_general_gates(self):
        self.configure();self.slot(1,self.a);self.slot(2,self.b)
        self.rpc("tla_sponsor_operations",self.ev,"close",self.a,None,None)
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","12345",False,True,self.a)
        self.assertEqual(self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","12345",False,True,self.b)["status"],"pending")
        self.db.execute("UPDATE events SET registration_enabled=false WHERE id=%s",(self.ev,))
        with self.assertRaises(psycopg.Error):self.rpc("tla_sponsor_operations",self.ev,"open",self.a,None,None)


if __name__=="__main__":
    unittest.main(verbosity=2)

