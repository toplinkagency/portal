"""Integrated Pilar 02 checks. The workflow supplies runner-local PostgreSQL 17."""
from datetime import timedelta
from pathlib import Path
import unittest
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from scheduled_release import connect, clock

ROOT = Path(__file__).resolve().parents[1]


class Automation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with connect() as db:
            db.execute("""
             ALTER TABLE events ADD name text NOT NULL DEFAULT 'Teste', ADD slug text UNIQUE,
              ADD description text,ADD timezone_name text DEFAULT 'America/Sao_Paulo',
              ADD created_by uuid, ADD prize_description text, ADD waitlist_enabled bool DEFAULT false,
              ADD event_banner_path text, ADD updated_at timestamptz DEFAULT now();
             ALTER TABLE event_rounds ADD round_number integer;
             ALTER TABLE event_rounds ALTER COLUMN id SET DEFAULT gen_random_uuid();
             ALTER TABLE round_category_access ADD updated_at timestamptz DEFAULT now();
             ALTER TABLE audit_logs ADD id uuid DEFAULT gen_random_uuid(), ADD created_at timestamptz DEFAULT now();
             CREATE SCHEMA storage;
             CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb);
             ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
            """)
            cfg=(ROOT/"supabase/migrations/20261205234300_tla_v494_uniform_capacity_banner_15mb.sql").read_text()
            db.execute(cfg[cfg.index("CREATE OR REPLACE FUNCTION"):cfg.index("$function$;")+len("$function$;")])
            for name in ("20261207160000_tla_v5_automation_engine.sql","20261207160100_tla_v5_templates_and_copies.sql"):
                db.execute((ROOT/"supabase/migrations"/name).read_text(encoding="utf-8"))

    def setUp(self):
        self.db=connect()
        self.addCleanup(self.db.close)
        self.actor,self.event,self.group=(uuid4() for _ in range(3))
        self.db.execute("INSERT INTO admin_users VALUES(%s,'organizer',true,'active',false)",(self.actor,))
        self.db.execute("INSERT INTO events(id,name,status,registration_enabled) VALUES(%s,'Evento QA','open',true)",(self.event,))
        self.db.execute("INSERT INTO event_permissions VALUES(%s,%s,true)",(self.event,self.actor))
        self.db.execute("INSERT INTO event_rounds(id,event_id,capacity,status,round_number) VALUES(%s,%s,2,'open',1)",(self.group,self.event))
        for pos,cat in enumerate(("tla","sponsor"),1):
            self.db.execute("INSERT INTO event_slots(round_id,position,category,status) VALUES(%s,%s,%s,'available')",(self.group,pos,cat))
            self.db.execute("INSERT INTO round_category_access(round_id,category,is_open) VALUES(%s,%s,false)",(self.group,cat))
        self.db.execute("SELECT set_config('request.jwt.claim.sub',%s,false)",(str(self.actor),))

    def rpc(self,name,*args):
        return self.db.execute("SELECT public."+name+"("+",".join(["%s"]*len(args))+")",args).fetchone()[0]

    def command(self,action,**kw):
        return self.rpc("tla_v5_automation_command",self.event,action,Jsonb(dict(confirmed=True,**kw)))

    def schedule(self,kind,category,minutes=1):
        return self.command("create",id=str(uuid4()),kind=kind,category=category,
                            at=(clock(self.db)+timedelta(minutes=minutes)).isoformat())

    def test_schedule_edit_execute_and_history(self):
        op=self.schedule("open","tla")
        with self.assertRaises(psycopg.Error):
            self.schedule("open","tla")
        edited=self.command("edit",id=op["id"],revision=op["revision"],kind="open",category="tla",
                            at=(clock(self.db)+timedelta(minutes=2)).isoformat())
        with self.assertRaises(psycopg.Error):
            self.command("now",id=op["id"],revision=op["revision"])
        done=self.command("now",id=op["id"],revision=edited["revision"])
        self.assertEqual(done["state"],"done")
        d=self.rpc("tla_v5_automation_view",self.event,Jsonb({"history":op["id"]}))
        self.assertTrue(d["history"])
        self.assertEqual(d["done7"],1)
        self.assertFalse(self.db.execute("SELECT is_open FROM round_category_access WHERE round_id=%s AND category='sponsor'",(self.group,)).fetchone()[0])

    def test_pause_resume_expiry_and_failed_visibility(self):
        op=self.schedule("release","sponsor")
        self.command("pause")
        self.db.execute("UPDATE tla_automation.operations SET due_at=now()-interval '16 minutes' WHERE id=%s",(op["id"],))
        self.command("resume")
        d=self.rpc("tla_v5_automation_view",self.event,Jsonb({"from":"2090-01-01"}))
        self.assertEqual((d["items"],d["failed"]),([],1))
        self.assertEqual(self.db.execute("SELECT category FROM event_slots WHERE round_id=%s AND position=2",(self.group,)).fetchone()[0],"sponsor")
        notes=self.rpc("tla_v5_automation_notices",None)
        self.assertEqual(notes[0]["kind"],"failure")
        self.rpc("tla_v5_automation_notices",notes[0]["id"])
        self.assertEqual(self.rpc("tla_v5_automation_view",self.event,Jsonb({}))["failed"],1)
        with self.assertRaises(psycopg.Error):
            self.command("retry",id=op["id"],revision=op["revision"])
        self.command("cancel",id=op["id"],revision=op["revision"])

    def test_publication_order_and_tick_offline(self):
        self.db.execute("UPDATE events SET status='draft' WHERE id=%s",(self.event,))
        with self.assertRaises(psycopg.Error):
            self.schedule("open","all")
        p=self.schedule("publish","all"); self.schedule("open","all",2)
        self.db.execute("UPDATE tla_automation.operations SET due_at=clock_timestamp()-interval '1 second' WHERE id=%s",(p["id"],))
        self.db.execute("UPDATE tla_automation.engine SET enabled=true")
        self.db.execute("SELECT set_config('request.jwt.claim.sub','',false)")
        self.db.execute("SELECT tla_automation.tick()")
        self.assertEqual(self.db.execute("SELECT status,registration_enabled FROM events WHERE id=%s",(self.event,)).fetchone(),("open",False))

    def test_full_transition_and_permission_revocation(self):
        ids=self.db.execute("SELECT id,category FROM event_slots WHERE round_id=%s ORDER BY position",(self.group,)).fetchall()
        for i,(slot,cat) in enumerate(ids):
            self.db.execute("INSERT INTO registrations(event_id,round_id,slot_id,poppo_id,participant_name,category,status,flagged_for_review) "
                            "VALUES(%s,%s,%s,%s,'QA',%s,'pending',false)",(self.event,self.group,slot,str(i),cat))
        self.db.execute("UPDATE registrations SET status='confirmed' WHERE event_id=%s",(self.event,))
        self.assertEqual(len(self.rpc("tla_v5_automation_notices",None)),1)
        self.db.execute("UPDATE registrations SET status='cancelled' WHERE slot_id=%s",(ids[0][0],))
        self.db.execute("UPDATE registrations SET status='confirmed' WHERE slot_id=%s",(ids[0][0],))
        self.assertEqual(len(self.rpc("tla_v5_automation_notices",None)),2)
        self.db.execute("UPDATE event_permissions SET can_manage=false WHERE event_id=%s",(self.event,))
        self.assertEqual(self.rpc("tla_v5_automation_notices",None),[])
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_v5_automation_view",self.event,Jsonb({}))

    def test_closed_group_provenance(self):
        for index,force_closed in enumerate((True,False),2):
            gid=uuid4()
            self.db.execute("INSERT INTO event_rounds(id,event_id,capacity,status,round_number) VALUES(%s,%s,1,'closed',%s)",(gid,self.event,index))
            self.db.execute("INSERT INTO event_slots(round_id,position,category,status) VALUES(%s,1,'tla','available')",(gid,))
            self.db.execute("INSERT INTO round_category_access(round_id,category,is_open) VALUES(%s,'tla',false)",(gid,))
            if force_closed:
                self.rpc("tla_admin_set_round_status",gid,"closed")
        op=self.schedule("open","tla")
        self.command("now",id=op["id"],revision=op["revision"])
        actual=self.db.execute("SELECT status FROM event_rounds WHERE event_id=%s ORDER BY round_number",(self.event,)).fetchall()
        self.assertEqual(actual,[("open",),("closed",),("open",)])

    def test_archived_source_and_banner_confirmation(self):
        self.db.execute("UPDATE events SET archived_at=now() WHERE id=%s",(self.event,))
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_v5_library","source",Jsonb({"event":str(self.event)}))
        self.db.execute("UPDATE admin_users SET role='super_admin' WHERE user_id=%s",(self.actor,))
        self.assertTrue(self.rpc("tla_v5_library","source",Jsonb({"event":str(self.event)})))
        asset=str(self.event)+"/"+str(uuid4())+".webp"
        self.db.execute("UPDATE events SET archived_at=NULL,event_banner_path=%s WHERE id=%s",(asset,self.event))
        req=str(uuid4())
        d=self.rpc("tla_v5_copy","prepare",Jsonb({"request":req,"event":str(self.event),"mode":"event","fields":["banner"],
                                                   "day":str(clock(self.db).date()),"title":"Cópia com imagem"}))
        self.assertNotEqual(d["to"],asset)
        self.assertTrue(self.rpc("tla_v5_copy_destination",d["to"]))
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_v5_copy","commit",Jsonb({"request":req,"confirmed":True}))
        self.db.execute("INSERT INTO storage.objects VALUES('tla-event-banners',%s,%s)",(d["to"],Jsonb({"mimetype":"image/webp","size":800})))
        self.rpc("tla_v5_copy","commit",Jsonb({"request":req,"confirmed":True}))
        self.assertEqual(self.db.execute("SELECT event_banner_path FROM events WHERE id=%s",(d["id"],)).fetchone()[0],d["to"])
        self.assertFalse(self.rpc("tla_v5_copy_destination",d["to"]))

    def test_template_image_replacement_and_independent_copy(self):
        self.db.execute("UPDATE admin_users SET role='super_admin' WHERE user_id=%s",(self.actor,))
        def copy(action,data): return self.rpc("tla_v5_copy",action,Jsonb(data))
        args={"day":str(clock(self.db).date()),"title":"Template com banner","fields":["banner"],"mode":"template"}
        req=str(uuid4()); stage=copy("prepare",dict(args,request=req,upload="webp"))
        self.db.execute("INSERT INTO storage.objects VALUES('tla-event-banners',%s,%s)",(stage["to"],Jsonb({"mimetype":"image/webp","size":800})))
        tid=copy("commit",{"request":req,"confirmed":True})["id"]
        version=self.rpc("tla_v5_library","source",Jsonb({"template":tid}))["version"]
        req=str(uuid4()); duplicate=copy("prepare",dict(args,template=tid,request=req,mode="event"))
        self.assertTrue(self.rpc("tla_v5_copy_source",stage["to"]))
        self.db.execute("INSERT INTO storage.objects VALUES('tla-event-banners',%s,%s)",(duplicate["to"],Jsonb({"mimetype":"image/webp","size":800})))
        event=copy("commit",{"request":req,"confirmed":True})["id"]
        req=str(uuid4()); edit=copy("prepare",dict(args,template=tid,editing=tid,version=version,request=req,fields=[]))
        self.assertIsNone(edit["to"])
        self.assertEqual(copy("commit",{"request":req,"confirmed":True})["id"],tid)
        self.assertIn(stage["to"],self.rpc("tla_v5_asset_cleanup"))
        self.assertFalse(self.rpc("tla_v5_retired_banner",duplicate["to"]))
        self.assertEqual(self.db.execute("SELECT event_banner_path FROM events WHERE id=%s",(event,)).fetchone()[0],duplicate["to"])

    def test_templates_copy_midnight_and_idempotency(self):
        self.db.execute("UPDATE admin_users SET role='super_admin' WHERE user_id=%s",(self.actor,))
        config={"groups":[{"time":"23:50","day":0,"tla":1,"sponsor":1,"public":0},
                          {"time":"00:10","day":1,"tla":2,"sponsor":0,"public":0}],
                "automations":[{"kind":"publish","category":"all","mode":"day","offset":-2,"time":"15:00"},
                               {"kind":"open","category":"all","mode":"minutes","offset":-60}]}
        day=(clock(self.db)+timedelta(days=10)).date()
        common={"day":str(day),"title":"Ensaio de grupos","fields":["groups","automations"]}
        req=str(uuid4())
        def copy(action,data): return self.rpc("tla_v5_copy",action,Jsonb(data))
        t=copy("prepare",dict(common,mode="template",request=req,settings=config))
        self.assertEqual(len(t["preview"]["groups"]),2)
        tid=copy("commit",{"request":req,"confirmed":True})["id"]
        self.db.execute("UPDATE admin_users SET role='organizer' WHERE user_id=%s",(self.actor,))
        req=str(uuid4()); target=copy("prepare",dict(common,mode="event",request=req,template=tid))
        self.assertEqual(target["preview"]["groups"][1]["local_start"][:10],str(day+timedelta(days=1)))
        ev=copy("commit",{"request":req,"confirmed":True})["id"]
        self.assertEqual(copy("commit",{"request":req,"confirmed":True})["id"],ev)
        self.assertEqual(self.db.execute("SELECT status,registration_enabled FROM events WHERE id=%s",(ev,)).fetchone(),("draft",False))
        self.assertEqual(self.db.execute("SELECT count(*) FROM tla_automation.operations WHERE event_id=%s AND state='draft'",(ev,)).fetchone()[0],2)
        with self.assertRaises(psycopg.Error):
            self.rpc("tla_v5_library","delete",Jsonb({"template":tid,"confirmed":True}))
        clone=str(uuid4())
        copy("prepare",dict(common,mode="event",request=clone,event=ev))
        self.assertTrue(copy("commit",{"request":clone,"confirmed":True})["complete"])


if __name__=="__main__":
    unittest.main(verbosity=2)
