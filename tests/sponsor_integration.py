"""Apply the release on the disposable PostgreSQL 17 service used by the existing workflow."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from datetime import timedelta
from scheduled_release import clock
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
                ALTER TABLE events ALTER COLUMN id SET DEFAULT gen_random_uuid(), ALTER COLUMN registration_enabled SET DEFAULT false;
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
            db.execute("""
                ALTER TABLE event_rounds DROP CONSTRAINT event_rounds_event_id_fkey, ADD FOREIGN KEY(event_id) REFERENCES events ON DELETE CASCADE;
                ALTER TABLE event_slots DROP CONSTRAINT event_slots_round_id_fkey, ADD FOREIGN KEY(round_id) REFERENCES event_rounds ON DELETE CASCADE;
                ALTER TABLE round_category_access DROP CONSTRAINT round_category_access_round_id_fkey, ADD FOREIGN KEY(round_id) REFERENCES event_rounds ON DELETE CASCADE;
                CREATE TABLE IF NOT EXISTS tla_event_notifications(event_id uuid REFERENCES events);
            """)
            db.execute((ROOT / "tests/fixtures/sponsor-legacy-lifecycle.sql").read_text(encoding="utf-8"))
            for name in ("20261207123000_tla_v420_event_lifecycle.sql","20261207143000_tla_v421_archived_permanent_delete_guard.sql"):
                db.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
            for path in sorted(p for p in MIGRATIONS.glob("20261208*.sql") if p.name <= "20261208230749_participation_requirement.sql"):
                db.execute(path.read_text(encoding="utf-8"))
            # The hosted public snapshot wrapper predates the repository migrations.
            # Seed the same restricted baseline in this disposable database if missing.
            db.execute("""
                DO $qa$ BEGIN
                  IF to_regprocedure('public.tla_get_public_event_snapshot(text)') IS NULL THEN
                    EXECUTE 'CREATE FUNCTION public.tla_get_public_event_snapshot(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '''' AS $body$ SELECT public.tla_get_event_snapshot(p_slug) $body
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

    def test_public_visibility_until_manual_completion(self):
        self.configure()
        self.slot(1,self.a)
        slug = str(self.ev)
        def entry():
            return next((e for e in self.rpc("tla_public_catalog") if e["slug"] == slug), None)
        def detail():
            return self.rpc("tla_get_public_event_snapshot",slug)
        self.db.execute("UPDATE events SET event_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date WHERE id=%s",(self.ev,))
        self.assertTrue(entry()["registration_enabled"])
        self.assertTrue(detail()["registration_enabled"])
        self.db.execute("UPDATE events SET event_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date-1 WHERE id=%s",(self.ev,))
        for zone in ("UTC","America/Sao_Paulo","Asia/Tokyo"):
            self.db.execute("SELECT set_config('TimeZone',%s,false)",(zone,))
            past=entry()
            snap=detail()
            self.assertIsNotNone(past)
            self.assertIsNotNone(snap)
            self.assertEqual(past["status"],"closed")
            self.assertEqual(snap["status"],"closed")
            self.assertEqual((past["open_free"],past["public_available"]),(0,0))
            self.assertFalse(past["registration_enabled"])
            self.assertFalse(past["waitlist_enabled"])
            self.assertFalse(snap["registration_enabled"])
            self.assertFalse(snap["waitlist_enabled"])
            self.assertTrue(all(not c["registration_open"] for r in snap["rounds"] for c in r["categories"]+r["sponsor_breakdown"]))
        self.assertEqual(self.db.execute("SELECT status,registration_enabled,waitlist_enabled FROM events WHERE id=%s",(self.ev,)).fetchone(),("open",True,True))
        for name,args,message in (
            ("tla_v42_register_with_consent",(self.ev,self.group,"public","QA pessoa","70102",False,True),"Evento nao disponivel"),
            ("tla_sponsor_register",(self.ev,self.group,"sponsor","QA pessoa","70103",False,True,self.a),"Evento nao disponivel"),
            ("tla_waitlist_join_contact",(self.ev,"QA pessoa","70104",None,"public",True,False,None,False),"Lista de espera indisponivel"),
            ("tla_sponsor_waitlist_join",(self.ev,"QA pessoa","70105",None,"sponsor",True,False,self.a,None,False),"Lista de espera indisponivel"),
            ("tla_submit_requirement",(Jsonb({"p_event_id":str(self.ev),"p_category":"public"}),None,False),"Evento nao disponivel"),
        ):
            with self.assertRaisesRegex(psycopg.Error,message):
                self.rpc(name,*args)
        self.assertEqual(self.db.execute("SELECT count(*) FROM registrations WHERE event_id=%s",(self.ev,)).fetchone()[0],0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM event_waitlist WHERE event_id=%s",(self.ev,)).fetchone()[0],0)
        for state in ("paused","closed"):
            self.db.execute("UPDATE events SET status=%s WHERE id=%s",(state,self.ev))
            self.assertIsNotNone(entry())
            self.assertIsNotNone(detail())
        self.db.execute("UPDATE events SET status='completed' WHERE id=%s",(self.ev,))
        self.assertIsNone(entry())
        self.assertIsNone(detail())
        self.assertFalse(self.db.execute("SELECT has_function_privilege('anon','public.tla_get_public_event_snapshot(text)','EXECUTE')").fetchone()[0])

    def test_requirement_scope_version_and_evidence(self):
        self.configure()
        self.slot(1,self.a)
        self.slot(2,self.b)
        self.assertFalse(self.rpc("tla_requirement_settings",self.ev)["enabled"])
        for body, audience in [("", [str(self.a)]), ("x"*3001, ["sponsor"]), ("<b>QA</b>",["sponsor"]), ("QA", []), ("QA", [str(uuid4())]), ("QA",["sponsor",str(self.a)])]:
            with self.assertRaises(psycopg.Error):
                self.rpc("tla_save_requirement",self.ev,None,True,body,audience)
        v1=self.rpc("tla_save_requirement",self.ev,None,True,"Primeira versão",[str(self.a)])
        v2=self.rpc("tla_save_requirement",self.ev,v1["id"],True,"Nova versão",[str(self.a)])
        args={"p_event_id":str(self.ev),"p_round_id":str(self.group),"p_sponsor_id":str(self.a),
              "p_category":"sponsor","p_name":"Pessoa QA","p_poppo_id":"90901","p_flagged":False,"p_rules_accepted":True}
        with connect() as user:
            def submit(version,confirmed):
                return user.execute("SELECT tla_submit_requirement(%s,%s,%s)",(Jsonb(args),version,confirmed)).fetchone()[0]
            for version,check in [(v1["id"],True),(v2["id"],False),(uuid4(),True)]:
                with self.assertRaises(psycopg.Error) as err: submit(version,check)
                self.assertEqual(err.exception.sqlstate,"P5501")
            with self.assertRaises(psycopg.Error) as err:
                user.execute("SELECT tla_sponsor_register(%s,%s,'sponsor','Pessoa QA','90901',false,true,%s)",(self.ev,self.group,self.a))
            self.assertEqual(err.exception.sqlstate,"P5501")
            self.assertEqual(self.rpc("tla_admin_list_registrations",self.ev),[])
            self.assertEqual(submit(v2["id"],True)["status"],"pending")
            with self.assertRaises(psycopg.Error): submit(v2["id"],True)
            with self.assertRaises(psycopg.Error):
                user.execute("SELECT tla_requirement_settings(%s)",(self.ev,))
            user.execute("SET ROLE anon")
            with self.assertRaises(psycopg.errors.InsufficientPrivilege): submit(v2["id"],True)
        ops=self.rpc("tla_admin_list_registrations",self.ev)[0]["requirement"]
        self.assertEqual((ops["state"],ops["version_id"]),("participant",v2["id"]))
        self.assertTrue(ops["at"])
        self.assertEqual(self.rpc("tla_requirement_history",self.ev,v1["id"])["body"],"Primeira versão")
        self.rpc("tla_save_requirement",self.ev,v2["id"],False,"Nova versão",[str(self.a)])
        self.assertEqual(self.rpc("tla_admin_list_registrations",self.ev)[0]["requirement"],ops)

    def test_requirement_competing_for_one_slot(self):
        self.configure()
        self.slot(1,self.a)
        v=self.rpc("tla_save_requirement",self.ev,None,True,"Condição atual",["sponsor"])["id"]
        start=Barrier(2)
        def enter(poppo):
            with connect() as db:
                args={"p_name":"Pessoa QA","p_event_id":str(self.ev),"p_round_id":str(self.group),
                      "p_sponsor_id":str(self.a),"p_category":"sponsor","p_poppo_id":poppo,
                      "p_flagged":False,"p_rules_accepted":True}
                start.wait(timeout=4)
                try:
                    db.execute("SELECT tla_submit_requirement(%s,%s,true)",(Jsonb(args),v))
                    return True
                except psycopg.Error as error:
                    self.assertIn("Sem vagas",str(error))
                    return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(enter,["63211","63212"])),[False,True])
        self.assertEqual(self.db.execute("SELECT count(*) FROM tla_requirement.declarations WHERE event_id=%s",(self.ev,)).fetchone()[0],1)

    def test_requirement_queue_and_admin(self):
        self.configure()
        self.slot(1,self.a)
        self.slot(2,self.b)
        v=self.rpc("tla_save_requirement",self.ev,None,True,"Condições da agência",[str(self.a)])["id"]
        args={"p_event_id":str(self.ev),"p_declared_category":"sponsor","p_sponsor_id":str(self.a),
              "p_name":"Fila QA","p_poppo_id":"52133","p_rules_accepted":True,"p_flagged":False,
              "p_whatsapp":"+5511900000000","p_contact_consent":True}
        with connect() as user:
            entry=user.execute("SELECT tla_submit_requirement(%s,%s,true)",(Jsonb(args),v)).fetchone()[0]
            args["p_poppo_id"]="52134"
            user.execute("SELECT tla_sponsor_waitlist_join(%s,'Fila QA','52134',NULL,'sponsor',true,false,%s,NULL,false)",(self.ev,self.b))
        waiting=self.rpc("tla_v471_list_waitlist",self.ev)
        self.assertEqual([w["requirement"]["state"] for w in waiting],["participant","exempt"])
        self.assertEqual(waiting[0]["whatsapp"],"+5511900000000")
        promote={"p_waitlist_id":entry["waitlist_id"],"p_round_id":str(self.group),"p_category":"sponsor",
                 "p_reason":"Atribuição confirmada","p_sponsor_id":str(self.a),"p_change_sponsor":False}
        self.rpc("tla_acknowledge_admin_operation","tla_sponsor_promote_waitlist",Jsonb(promote),None)
        self.assertEqual(self.rpc("tla_admin_list_registrations",self.ev)[0]["requirement"]["at"],waiting[0]["requirement"]["at"])
        updated=self.rpc("tla_save_requirement",self.ev,v,True,"Condições para todos",["sponsor"])["id"]
        args={"p_event_id":str(self.ev),"p_round_id":str(self.group),"p_category":"sponsor","p_name":"Admin QA",
              "p_poppo_id":"54111","p_sponsor_id":str(self.b),"p_request_id":str(uuid4())}
        with self.assertRaises(psycopg.Error) as err:
            self.rpc("tla_sponsor_add_participant",self.ev,self.group,"sponsor","Admin QA","54111",uuid4(),self.b)
        self.assertEqual(err.exception.sqlstate,"P5502")
        self.rpc("tla_acknowledge_admin_operation","tla_sponsor_add_participant",Jsonb(args),updated)
        rows=self.rpc("tla_admin_list_registrations",self.ev)
        self.assertEqual(next(r for r in rows if r["poppo_id"]=="54111")["requirement"]["state"],"admin")

    def test_requirement_draft_and_opening(self):
        day=(clock(self.db)+timedelta(days=5)).date().isoformat()
        args={"p_event_date":day,"p_name":"Evento QA","p_slug":str(uuid4()),"p_timezone_name":"America/Sao_Paulo"}
        result=self.rpc("tla_create_event_with_requirement",Jsonb(args),"single",Jsonb([]),
                        Jsonb({"enabled":True,"audience":["tla"],"body":"Requisito de criação"}))
        eid=result["event_id"]
        self.assertTrue(self.rpc("tla_requirement_settings",eid)["planned"])
        with self.assertRaises(psycopg.Error):
            self.db.execute("UPDATE events SET status='open',registration_enabled=true WHERE id=%s",(eid,))
        group=uuid4()
        self.db.execute("INSERT INTO event_rounds(id,event_id,capacity,status,round_number) VALUES(%s,%s,1,'open',1)",(group,eid))
        self.db.execute("INSERT INTO event_slots(round_id,position,category,status) VALUES(%s,1,'tla','available')",(group,))
        self.db.execute("UPDATE events SET status='open',registration_enabled=true WHERE id=%s",(eid,))
        self.assertFalse(self.rpc("tla_requirement_settings",eid)["planned"])

    def test_create_modes_and_atomic_invalid_creation(self):
        day=(clock(self.db)+timedelta(days=5)).date()
        for mode in ("none","single","multiple"):
            members=[{"id":str(uuid4()),"name":m["name"]} for m in self.members] if mode=="multiple" else []
            event=self.rpc("tla_create_sponsored_event","Evento QA",str(uuid4()),day,"America/Sao_Paulo",None,None,None,None,None,None,None,None,mode,Jsonb(members))
            self.assertEqual(self.rpc("tla_sponsor_config",event["event_id"])["mode"],mode)
        slug=str(uuid4())
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_create_sponsored_event","Evento QA",slug,day,"America/Sao_Paulo",None,None,None,None,None,None,None,None,"multiple",Jsonb([]))
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE slug=%s",(slug,)).fetchone()[0],0)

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
        request=uuid4()
        for _ in range(2):
            self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"release",self.b,None,receipt,request)["affected"],1)
        self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"preview",self.b,None,None),[])
        self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"metrics",None,None,None)[1]["released"],1)

    def test_contact_consent_scope_and_promotion(self):
        self.configure();self.slot(1,self.a);self.slot(2,self.b)
        with self.assertRaises(psycopg.Error): self.join(self.a,phone="+5511999999999")
        entry=self.join(self.a,phone="+5511999999999",consent=True)
        other=self.join(self.b,"8766")
        self.assertEqual(other["position"],entry["position"]+1)
        self.assertEqual(self.rpc("tla_lookup_registration_internal",self.ev,"8766")["queue_rank"],2)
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

    def test_review_transfer_replace_remove_and_foreign_member(self):
        self.configure();self.slot(1,self.a);self.slot(2,self.b)
        self.db.execute("INSERT INTO event_slots(round_id,position,category,status) VALUES(%s,3,'public','available')",(self.group,))
        self.db.execute("UPDATE events SET registration_fee_coins=20000 WHERE id=%s",(self.ev,))
        second=uuid4()
        self.db.execute("INSERT INTO event_rounds(id,event_id,capacity,status,round_number) VALUES(%s,%s,1,'open',2)",(second,self.ev))
        self.db.execute("INSERT INTO event_slots(round_id,position,category,status,sponsor_id) VALUES(%s,1,'sponsor','available',%s)",(second,self.a))
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","30101",False,True,uuid4())
        reg=self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","30101",False,True,self.a)["registration_id"]
        self.assertEqual(self.rpc("tla_review_registration",reg,"approve",None)["status"],"confirmed")
        self.rpc("tla_sponsor_transfer",reg,second,self.a,False,"sponsor")
        with self.assertRaises(psycopg.Error):self.rpc("tla_sponsor_transfer",reg,self.group,self.b,False,"sponsor")
        self.rpc("tla_sponsor_transfer",reg,self.group,None,True,"public")
        self.db.execute("UPDATE registrations SET payment_status='paid' WHERE id=%s",(reg,))
        self.rpc("tla_sponsor_transfer",reg,self.group,self.b,True,"sponsor")
        self.assertEqual(self.db.execute("SELECT sponsor_id,payment_status,public_fee_coins_at_registration FROM registrations WHERE id=%s",(reg,)).fetchone(),(self.b,"paid",20000))
        self.rpc("tla_sponsor_replace",reg,"Nova Pessoa","30102","sponsor",self.a)
        replacement=self.db.execute("SELECT id FROM registrations WHERE event_id=%s AND poppo_id='30102'",(self.ev,)).fetchone()[0]
        self.rpc("tla_v481_admin_remove_registration",replacement)
        nxt=self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","30103",False,True,self.b)["registration_id"]
        self.assertEqual(self.rpc("tla_review_registration",nxt,"reject","Não elegível")["status"],"rejected")

    def test_rebalance_protects_occupants_and_event_boundaries(self):
        self.configure()
        self.slot(1,self.a);self.slot(2,self.b);self.slot(3,self.b)
        self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","40201",False,True,self.b)
        quantities=Jsonb({str(self.a):2,str(self.b):1})
        self.assertEqual(self.rpc("tla_redistribute_sponsor_slots",self.ev,self.group,quantities),1)
        self.assertEqual(self.rpc("tla_redistribute_sponsor_slots",self.ev,None,quantities),0)
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_redistribute_sponsor_slots",self.ev,None,Jsonb({str(self.a):3,str(self.b):0}))
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_redistribute_sponsor_slots",self.ev,uuid4(),quantities)
        foreign=uuid4()
        self.db.execute("INSERT INTO events(id,name,slug,status,registration_enabled) VALUES(%s,'Outro',%s,'draft',false)",(foreign,str(foreign)))
        self.db.execute("INSERT INTO event_permissions VALUES(%s,%s,true)",(foreign,self.actor))
        foreign_members=[{"id":str(uuid4()),"name":"Outro A"},{"id":str(uuid4()),"name":"Outro B"}]
        self.rpc("tla_set_sponsor_config",foreign,"multiple",Jsonb(foreign_members),Jsonb({}))
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","40202",False,True,foreign_members[0]["id"])
        self.members=[self.members[0],{"id":str(uuid4()),"name":"Novo"}]
        with self.assertRaises(psycopg.Error):self.configure()
        self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"metrics",None,None,None)[1]["pending"],1)

    def test_schedules_templates_and_lifecycle(self):
        self.configure();self.slot(1,self.a);self.slot(2,self.b)
        def command(action,**data):
            return self.rpc("tla_v5_automation_command",self.ev,action,Jsonb(dict(confirmed=True,**data)))
        due=(clock(self.db)+timedelta(minutes=10)).isoformat()
        op=command("create",id=str(uuid4()),kind="close",category="sponsor",sponsor_id=str(self.a),at=due)
        other=command("create",id=str(uuid4()),kind="close",category="sponsor",sponsor_id=str(self.b),at=due)
        self.assertNotEqual(op["id"],other["id"])
        with self.assertRaises(psycopg.Error):
            command("create",id=str(uuid4()),kind="close",category="sponsor",sponsor_id=str(self.a),at=due)
        with self.assertRaises(psycopg.Error):
            command("create",id=str(uuid4()),kind="close",category="sponsor",at=due)
        self.assertEqual(command("now",id=op["id"],revision=op["revision"])["state"],"done")
        self.assertEqual([m["is_open"] for m in self.rpc("tla_sponsor_config",self.ev)["members"]],[False,True])
        self.assertEqual(next(e for e in self.rpc("tla_public_catalog") if e["slug"]==str(self.ev))["open_free"],1)
        self.join(self.a,phone="+351910000000",consent=True)
        self.rpc("tla_save_requirement",self.ev,None,True,"Condições de 777",[str(self.b)])
        req=str(uuid4())
        config={"sponsor_mode":"multiple","members":self.members,"groups":[{"time":"19:00","day":0,"tla":0,"sponsor":2,"public":0,"sponsor_slots":[str(self.a),str(self.b)]}],"automations":[{"kind":"close","category":"sponsor","sponsor_id":str(self.b),"mode":"minutes","offset":-90}]}
        day=str((clock(self.db)+timedelta(days=7)).date())
        preview=self.rpc("tla_v5_copy","prepare",Jsonb({"request":req,"event":str(self.ev),"mode":"event","fields":["groups","automations"],"day":day,"title":"Evento duplicado","settings":config}))
        self.assertEqual(preview["preview"]["groups"][0]["sponsor_slots"],[str(self.a),str(self.b)])
        clone=self.rpc("tla_v5_copy","commit",Jsonb({"request":req,"confirmed":True}))["id"]
        copied=self.rpc("tla_sponsor_config",clone)
        self.assertEqual([m["name"] for m in copied["members"]],["STARK","777"])
        self.assertTrue({str(self.a),str(self.b)}.isdisjoint(m["id"] for m in copied["members"]))
        req_copy=self.rpc("tla_requirement_settings",clone)
        self.assertEqual(req_copy["body"],"Condições de 777")
        self.assertEqual(req_copy["audience"],[copied["members"][1]["id"]])
        self.assertEqual(copied["slots"][1]["sponsor_id"],copied["members"][1]["id"])
        self.assertEqual(str(self.db.execute("SELECT sponsor_id FROM tla_automation.operations WHERE event_id=%s",(clone,)).fetchone()[0]),copied["members"][1]["id"])
        self.assertEqual(self.rpc("tla_v471_list_waitlist",clone),[])
        with self.assertRaises(psycopg.Error):self.rpc("tla_v420_delete_event",self.ev,"SIM")
        self.db.execute("UPDATE admin_users SET role='super_admin' WHERE user_id=%s",(self.actor,))
        self.db.execute("UPDATE events SET status='completed' WHERE id=%s",(self.ev,))
        self.assertEqual(self.rpc("tla_v420_archive_event",self.ev)["metrics"]["sponsors"][0]["waiting"],1)
        with self.assertRaises(psycopg.Error):self.configure()
        self.rpc("tla_v420_delete_event",self.ev,"SIM")
        self.assertEqual(self.db.execute("SELECT count(*) FROM tla_sponsors.members WHERE event_id=%s",(self.ev,)).fetchone()[0],0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM tla_contact.waitlist_numbers WHERE e164='+351910000000'").fetchone()[0],0)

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

;
                  END IF;
                END $qa$;
                REVOKE ALL ON FUNCTION public.tla_get_public_event_snapshot(text) FROM PUBLIC,anon,authenticated;
                GRANT EXECUTE ON FUNCTION public.tla_get_public_event_snapshot(text) TO service_role;
            """)
            db.execute((MIGRATIONS / "20261210105448_public_event_visibility_until_manual_completion.sql").read_text(encoding="utf-8"))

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

    def test_requirement_scope_version_and_evidence(self):
        self.configure()
        self.slot(1,self.a)
        self.slot(2,self.b)
        self.assertFalse(self.rpc("tla_requirement_settings",self.ev)["enabled"])
        for body, audience in [("", [str(self.a)]), ("x"*3001, ["sponsor"]), ("<b>QA</b>",["sponsor"]), ("QA", []), ("QA", [str(uuid4())]), ("QA",["sponsor",str(self.a)])]:
            with self.assertRaises(psycopg.Error):
                self.rpc("tla_save_requirement",self.ev,None,True,body,audience)
        v1=self.rpc("tla_save_requirement",self.ev,None,True,"Primeira versão",[str(self.a)])
        v2=self.rpc("tla_save_requirement",self.ev,v1["id"],True,"Nova versão",[str(self.a)])
        args={"p_event_id":str(self.ev),"p_round_id":str(self.group),"p_sponsor_id":str(self.a),
              "p_category":"sponsor","p_name":"Pessoa QA","p_poppo_id":"90901","p_flagged":False,"p_rules_accepted":True}
        with connect() as user:
            def submit(version,confirmed):
                return user.execute("SELECT tla_submit_requirement(%s,%s,%s)",(Jsonb(args),version,confirmed)).fetchone()[0]
            for version,check in [(v1["id"],True),(v2["id"],False),(uuid4(),True)]:
                with self.assertRaises(psycopg.Error) as err: submit(version,check)
                self.assertEqual(err.exception.sqlstate,"P5501")
            with self.assertRaises(psycopg.Error) as err:
                user.execute("SELECT tla_sponsor_register(%s,%s,'sponsor','Pessoa QA','90901',false,true,%s)",(self.ev,self.group,self.a))
            self.assertEqual(err.exception.sqlstate,"P5501")
            self.assertEqual(self.rpc("tla_admin_list_registrations",self.ev),[])
            self.assertEqual(submit(v2["id"],True)["status"],"pending")
            with self.assertRaises(psycopg.Error): submit(v2["id"],True)
            with self.assertRaises(psycopg.Error):
                user.execute("SELECT tla_requirement_settings(%s)",(self.ev,))
            user.execute("SET ROLE anon")
            with self.assertRaises(psycopg.errors.InsufficientPrivilege): submit(v2["id"],True)
        ops=self.rpc("tla_admin_list_registrations",self.ev)[0]["requirement"]
        self.assertEqual((ops["state"],ops["version_id"]),("participant",v2["id"]))
        self.assertTrue(ops["at"])
        self.assertEqual(self.rpc("tla_requirement_history",self.ev,v1["id"])["body"],"Primeira versão")
        self.rpc("tla_save_requirement",self.ev,v2["id"],False,"Nova versão",[str(self.a)])
        self.assertEqual(self.rpc("tla_admin_list_registrations",self.ev)[0]["requirement"],ops)

    def test_requirement_competing_for_one_slot(self):
        self.configure()
        self.slot(1,self.a)
        v=self.rpc("tla_save_requirement",self.ev,None,True,"Condição atual",["sponsor"])["id"]
        start=Barrier(2)
        def enter(poppo):
            with connect() as db:
                args={"p_name":"Pessoa QA","p_event_id":str(self.ev),"p_round_id":str(self.group),
                      "p_sponsor_id":str(self.a),"p_category":"sponsor","p_poppo_id":poppo,
                      "p_flagged":False,"p_rules_accepted":True}
                start.wait(timeout=4)
                try:
                    db.execute("SELECT tla_submit_requirement(%s,%s,true)",(Jsonb(args),v))
                    return True
                except psycopg.Error as error:
                    self.assertIn("Sem vagas",str(error))
                    return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(enter,["63211","63212"])),[False,True])
        self.assertEqual(self.db.execute("SELECT count(*) FROM tla_requirement.declarations WHERE event_id=%s",(self.ev,)).fetchone()[0],1)

    def test_requirement_queue_and_admin(self):
        self.configure()
        self.slot(1,self.a)
        self.slot(2,self.b)
        v=self.rpc("tla_save_requirement",self.ev,None,True,"Condições da agência",[str(self.a)])["id"]
        args={"p_event_id":str(self.ev),"p_declared_category":"sponsor","p_sponsor_id":str(self.a),
              "p_name":"Fila QA","p_poppo_id":"52133","p_rules_accepted":True,"p_flagged":False,
              "p_whatsapp":"+5511900000000","p_contact_consent":True}
        with connect() as user:
            entry=user.execute("SELECT tla_submit_requirement(%s,%s,true)",(Jsonb(args),v)).fetchone()[0]
            args["p_poppo_id"]="52134"
            user.execute("SELECT tla_sponsor_waitlist_join(%s,'Fila QA','52134',NULL,'sponsor',true,false,%s,NULL,false)",(self.ev,self.b))
        waiting=self.rpc("tla_v471_list_waitlist",self.ev)
        self.assertEqual([w["requirement"]["state"] for w in waiting],["participant","exempt"])
        self.assertEqual(waiting[0]["whatsapp"],"+5511900000000")
        promote={"p_waitlist_id":entry["waitlist_id"],"p_round_id":str(self.group),"p_category":"sponsor",
                 "p_reason":"Atribuição confirmada","p_sponsor_id":str(self.a),"p_change_sponsor":False}
        self.rpc("tla_acknowledge_admin_operation","tla_sponsor_promote_waitlist",Jsonb(promote),None)
        self.assertEqual(self.rpc("tla_admin_list_registrations",self.ev)[0]["requirement"]["at"],waiting[0]["requirement"]["at"])
        updated=self.rpc("tla_save_requirement",self.ev,v,True,"Condições para todos",["sponsor"])["id"]
        args={"p_event_id":str(self.ev),"p_round_id":str(self.group),"p_category":"sponsor","p_name":"Admin QA",
              "p_poppo_id":"54111","p_sponsor_id":str(self.b),"p_request_id":str(uuid4())}
        with self.assertRaises(psycopg.Error) as err:
            self.rpc("tla_sponsor_add_participant",self.ev,self.group,"sponsor","Admin QA","54111",uuid4(),self.b)
        self.assertEqual(err.exception.sqlstate,"P5502")
        self.rpc("tla_acknowledge_admin_operation","tla_sponsor_add_participant",Jsonb(args),updated)
        rows=self.rpc("tla_admin_list_registrations",self.ev)
        self.assertEqual(next(r for r in rows if r["poppo_id"]=="54111")["requirement"]["state"],"admin")

    def test_requirement_draft_and_opening(self):
        day=(clock(self.db)+timedelta(days=5)).date().isoformat()
        args={"p_event_date":day,"p_name":"Evento QA","p_slug":str(uuid4()),"p_timezone_name":"America/Sao_Paulo"}
        result=self.rpc("tla_create_event_with_requirement",Jsonb(args),"single",Jsonb([]),
                        Jsonb({"enabled":True,"audience":["tla"],"body":"Requisito de criação"}))
        eid=result["event_id"]
        self.assertTrue(self.rpc("tla_requirement_settings",eid)["planned"])
        with self.assertRaises(psycopg.Error):
            self.db.execute("UPDATE events SET status='open',registration_enabled=true WHERE id=%s",(eid,))
        group=uuid4()
        self.db.execute("INSERT INTO event_rounds(id,event_id,capacity,status,round_number) VALUES(%s,%s,1,'open',1)",(group,eid))
        self.db.execute("INSERT INTO event_slots(round_id,position,category,status) VALUES(%s,1,'tla','available')",(group,))
        self.db.execute("UPDATE events SET status='open',registration_enabled=true WHERE id=%s",(eid,))
        self.assertFalse(self.rpc("tla_requirement_settings",eid)["planned"])

    def test_create_modes_and_atomic_invalid_creation(self):
        day=(clock(self.db)+timedelta(days=5)).date()
        for mode in ("none","single","multiple"):
            members=[{"id":str(uuid4()),"name":m["name"]} for m in self.members] if mode=="multiple" else []
            event=self.rpc("tla_create_sponsored_event","Evento QA",str(uuid4()),day,"America/Sao_Paulo",None,None,None,None,None,None,None,None,mode,Jsonb(members))
            self.assertEqual(self.rpc("tla_sponsor_config",event["event_id"])["mode"],mode)
        slug=str(uuid4())
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_create_sponsored_event","Evento QA",slug,day,"America/Sao_Paulo",None,None,None,None,None,None,None,None,"multiple",Jsonb([]))
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE slug=%s",(slug,)).fetchone()[0],0)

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
        request=uuid4()
        for _ in range(2):
            self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"release",self.b,None,receipt,request)["affected"],1)
        self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"preview",self.b,None,None),[])
        self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"metrics",None,None,None)[1]["released"],1)

    def test_contact_consent_scope_and_promotion(self):
        self.configure();self.slot(1,self.a);self.slot(2,self.b)
        with self.assertRaises(psycopg.Error): self.join(self.a,phone="+5511999999999")
        entry=self.join(self.a,phone="+5511999999999",consent=True)
        other=self.join(self.b,"8766")
        self.assertEqual(other["position"],entry["position"]+1)
        self.assertEqual(self.rpc("tla_lookup_registration_internal",self.ev,"8766")["queue_rank"],2)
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

    def test_review_transfer_replace_remove_and_foreign_member(self):
        self.configure();self.slot(1,self.a);self.slot(2,self.b)
        self.db.execute("INSERT INTO event_slots(round_id,position,category,status) VALUES(%s,3,'public','available')",(self.group,))
        self.db.execute("UPDATE events SET registration_fee_coins=20000 WHERE id=%s",(self.ev,))
        second=uuid4()
        self.db.execute("INSERT INTO event_rounds(id,event_id,capacity,status,round_number) VALUES(%s,%s,1,'open',2)",(second,self.ev))
        self.db.execute("INSERT INTO event_slots(round_id,position,category,status,sponsor_id) VALUES(%s,1,'sponsor','available',%s)",(second,self.a))
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","30101",False,True,uuid4())
        reg=self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","30101",False,True,self.a)["registration_id"]
        self.assertEqual(self.rpc("tla_review_registration",reg,"approve",None)["status"],"confirmed")
        self.rpc("tla_sponsor_transfer",reg,second,self.a,False,"sponsor")
        with self.assertRaises(psycopg.Error):self.rpc("tla_sponsor_transfer",reg,self.group,self.b,False,"sponsor")
        self.rpc("tla_sponsor_transfer",reg,self.group,None,True,"public")
        self.db.execute("UPDATE registrations SET payment_status='paid' WHERE id=%s",(reg,))
        self.rpc("tla_sponsor_transfer",reg,self.group,self.b,True,"sponsor")
        self.assertEqual(self.db.execute("SELECT sponsor_id,payment_status,public_fee_coins_at_registration FROM registrations WHERE id=%s",(reg,)).fetchone(),(self.b,"paid",20000))
        self.rpc("tla_sponsor_replace",reg,"Nova Pessoa","30102","sponsor",self.a)
        replacement=self.db.execute("SELECT id FROM registrations WHERE event_id=%s AND poppo_id='30102'",(self.ev,)).fetchone()[0]
        self.rpc("tla_v481_admin_remove_registration",replacement)
        nxt=self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","30103",False,True,self.b)["registration_id"]
        self.assertEqual(self.rpc("tla_review_registration",nxt,"reject","Não elegível")["status"],"rejected")

    def test_rebalance_protects_occupants_and_event_boundaries(self):
        self.configure()
        self.slot(1,self.a);self.slot(2,self.b);self.slot(3,self.b)
        self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","40201",False,True,self.b)
        quantities=Jsonb({str(self.a):2,str(self.b):1})
        self.assertEqual(self.rpc("tla_redistribute_sponsor_slots",self.ev,self.group,quantities),1)
        self.assertEqual(self.rpc("tla_redistribute_sponsor_slots",self.ev,None,quantities),0)
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_redistribute_sponsor_slots",self.ev,None,Jsonb({str(self.a):3,str(self.b):0}))
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_redistribute_sponsor_slots",self.ev,uuid4(),quantities)
        foreign=uuid4()
        self.db.execute("INSERT INTO events(id,name,slug,status,registration_enabled) VALUES(%s,'Outro',%s,'draft',false)",(foreign,str(foreign)))
        self.db.execute("INSERT INTO event_permissions VALUES(%s,%s,true)",(foreign,self.actor))
        foreign_members=[{"id":str(uuid4()),"name":"Outro A"},{"id":str(uuid4()),"name":"Outro B"}]
        self.rpc("tla_set_sponsor_config",foreign,"multiple",Jsonb(foreign_members),Jsonb({}))
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_sponsor_register",self.ev,self.group,"sponsor","Pessoa QA","40202",False,True,foreign_members[0]["id"])
        self.members=[self.members[0],{"id":str(uuid4()),"name":"Novo"}]
        with self.assertRaises(psycopg.Error):self.configure()
        self.assertEqual(self.rpc("tla_sponsor_operations",self.ev,"metrics",None,None,None)[1]["pending"],1)

    def test_schedules_templates_and_lifecycle(self):
        self.configure();self.slot(1,self.a);self.slot(2,self.b)
        def command(action,**data):
            return self.rpc("tla_v5_automation_command",self.ev,action,Jsonb(dict(confirmed=True,**data)))
        due=(clock(self.db)+timedelta(minutes=10)).isoformat()
        op=command("create",id=str(uuid4()),kind="close",category="sponsor",sponsor_id=str(self.a),at=due)
        other=command("create",id=str(uuid4()),kind="close",category="sponsor",sponsor_id=str(self.b),at=due)
        self.assertNotEqual(op["id"],other["id"])
        with self.assertRaises(psycopg.Error):
            command("create",id=str(uuid4()),kind="close",category="sponsor",sponsor_id=str(self.a),at=due)
        with self.assertRaises(psycopg.Error):
            command("create",id=str(uuid4()),kind="close",category="sponsor",at=due)
        self.assertEqual(command("now",id=op["id"],revision=op["revision"])["state"],"done")
        self.assertEqual([m["is_open"] for m in self.rpc("tla_sponsor_config",self.ev)["members"]],[False,True])
        self.assertEqual(next(e for e in self.rpc("tla_public_catalog") if e["slug"]==str(self.ev))["open_free"],1)
        self.join(self.a,phone="+351910000000",consent=True)
        self.rpc("tla_save_requirement",self.ev,None,True,"Condições de 777",[str(self.b)])
        req=str(uuid4())
        config={"sponsor_mode":"multiple","members":self.members,"groups":[{"time":"19:00","day":0,"tla":0,"sponsor":2,"public":0,"sponsor_slots":[str(self.a),str(self.b)]}],"automations":[{"kind":"close","category":"sponsor","sponsor_id":str(self.b),"mode":"minutes","offset":-90}]}
        day=str((clock(self.db)+timedelta(days=7)).date())
        preview=self.rpc("tla_v5_copy","prepare",Jsonb({"request":req,"event":str(self.ev),"mode":"event","fields":["groups","automations"],"day":day,"title":"Evento duplicado","settings":config}))
        self.assertEqual(preview["preview"]["groups"][0]["sponsor_slots"],[str(self.a),str(self.b)])
        clone=self.rpc("tla_v5_copy","commit",Jsonb({"request":req,"confirmed":True}))["id"]
        copied=self.rpc("tla_sponsor_config",clone)
        self.assertEqual([m["name"] for m in copied["members"]],["STARK","777"])
        self.assertTrue({str(self.a),str(self.b)}.isdisjoint(m["id"] for m in copied["members"]))
        req_copy=self.rpc("tla_requirement_settings",clone)
        self.assertEqual(req_copy["body"],"Condições de 777")
        self.assertEqual(req_copy["audience"],[copied["members"][1]["id"]])
        self.assertEqual(copied["slots"][1]["sponsor_id"],copied["members"][1]["id"])
        self.assertEqual(str(self.db.execute("SELECT sponsor_id FROM tla_automation.operations WHERE event_id=%s",(clone,)).fetchone()[0]),copied["members"][1]["id"])
        self.assertEqual(self.rpc("tla_v471_list_waitlist",clone),[])
        with self.assertRaises(psycopg.Error):self.rpc("tla_v420_delete_event",self.ev,"SIM")
        self.db.execute("UPDATE admin_users SET role='super_admin' WHERE user_id=%s",(self.actor,))
        self.db.execute("UPDATE events SET status='completed' WHERE id=%s",(self.ev,))
        self.assertEqual(self.rpc("tla_v420_archive_event",self.ev)["metrics"]["sponsors"][0]["waiting"],1)
        with self.assertRaises(psycopg.Error):self.configure()
        self.rpc("tla_v420_delete_event",self.ev,"SIM")
        self.assertEqual(self.db.execute("SELECT count(*) FROM tla_sponsors.members WHERE event_id=%s",(self.ev,)).fetchone()[0],0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM tla_contact.waitlist_numbers WHERE e164='+351910000000'").fetchone()[0],0)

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

