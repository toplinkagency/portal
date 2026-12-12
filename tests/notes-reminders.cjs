"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),{randomUUID}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {createClient}=require("@supabase/supabase-js");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;assert.equal(api,"http://127.0.0.1:54321");
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const service=createClient(api,process.env.SERVICE_ROLE_KEY,opts),client=()=>createClient(api,process.env.ANON_KEY,opts);
async function profile(role){const credentials={email:randomUUID()+"@example.test",password:randomUUID()};const created=await service.auth.admin.createUser({...credentials,email_confirm:true});assert.ifError(created.error);assert.ifError((await service.from("admin_users").insert({user_id:created.data.user.id,role})).error);const c=client();assert.ifError((await c.auth.signInWithPassword(credentials)).error);return c;}
async function rpc(c,name,args={}){const r=await c.rpc("tla_notes_"+name,args);assert.ifError(r.error);return r.data;}
async function deny(c,name,args){assert.ok((await c.rpc("tla_notes_"+name,args)).error,name);}
function psql(sql){return execFileSync("psql",["postgresql://postgres:postgres@127.0.0.1:54322/postgres","-v","ON_ERROR_STOP=1","-Atc",sql],{encoding:"utf8"}).trim();}
async function main(){
 const a=await profile("organizer"),b=await profile("organizer"),superAdmin=await profile("super_admin");
 const id=randomUUID(),task=randomUUID(),note={type:"doc",content:[{type:"taskList",content:[{type:"taskItem",attrs:{id:task,checked:false},content:[{type:"paragraph",content:[{type:"text",text:"Ação privada"}]}]}]}]};
 await rpc(a,"create",{p_id:id,p_title:"Agenda QA",p_content:note});
 const reminder=randomUUID(),params={p_action:"create",p_id:reminder,p_document:id,p_task:task,p_due:new Date(Date.now()+3600000).toISOString(),p_timezone:"Europe/Lisbon"};
 const created=await rpc(a,"reminder",params);assert.equal(created.reminder.status,"pending");assert.equal((await rpc(a,"reminder",params)).reminder.id,reminder);
 await deny(a,"reminder",{...params,p_id:randomUUID()});await deny(a,"reminder",{...params,p_id:randomUUID(),p_task:randomUUID()});
 await deny(a,"reminder",{...params,p_id:randomUUID(),p_timezone:"Not/A_Zone"});await deny(a,"reminder",{...params,p_id:randomUUID(),p_due:"2000-01-01T00:00:00Z"});
 for(const c of [b,superAdmin,client()]){await deny(c,"reminders",{p_document:id});await deny(c,"reminder",{p_action:"cancel",p_id:reminder,p_expected:1});}
 assert.equal((await rpc(a,"reminders")).unread,0);
 // Force due only inside the disposable database. Private scheduler is not callable by clients.
 psql("update tla_notes.reminders set due_at=now()-interval '1 second' where id='"+reminder+"';");
 const first=Number(psql("select tla_notes.process_reminders(null);")),second=Number(psql("select tla_notes.process_reminders(null);"));
 assert.equal(first,1);assert.equal(second,0);
 let list=await rpc(a,"reminders");assert.equal(list.unread,1);assert.equal(list.items[0].task_label,"Ação privada");assert.equal(list.items[0].revision,2);
 const read=await rpc(a,"reminder",{p_action:"read",p_id:reminder,p_expected:2});assert.equal(read.reminder.revision,3);assert.equal((await rpc(a,"reminders")).unread,0);
 const stale=await rpc(a,"reminder",{p_action:"complete",p_id:reminder,p_expected:2});assert.equal(stale.status,"conflict");
 const snooze=await rpc(a,"reminder",{p_action:"snooze",p_id:reminder,p_expected:3,p_due:new Date(Date.now()+900000).toISOString(),p_timezone:"Europe/Lisbon"});assert.equal(snooze.reminder.status,"pending");
 psql("update tla_notes.reminders set due_at=now()-interval '1 second' where id='"+reminder+"';");
 const checked=JSON.parse(JSON.stringify(note));checked.content[0].content[0].attrs.checked=true;
 assert.equal((await rpc(a,"save",{p_id:id,p_expected:1,p_title:"Agenda QA",p_content:checked})).status,"saved");
 assert.equal(Number(psql("select tla_notes.process_reminders(null);")),0);list=await rpc(a,"reminders");assert.equal(list.items[0].suspended,true);assert.equal(list.unread,0);
 assert.equal((await rpc(a,"save",{p_id:id,p_expected:2,p_title:"Agenda QA",p_content:note})).status,"saved");
 assert.equal(Number(psql("select tla_notes.process_reminders(null);")),1);
 const due=(await rpc(a,"reminders")).items[0];assert.equal(due.status,"due");
 const results=await Promise.all([rpc(a,"reminder",{p_action:"complete",p_id:reminder,p_expected:due.revision}),rpc(a,"reminder",{p_action:"cancel",p_id:reminder,p_expected:due.revision})]);assert.deepEqual(results.map(x=>x.status).sort(),["conflict","saved"]);
 assert.equal((await rpc(a,"reminders")).unread,0);
 console.log("PASS: private reminders, idempotent scheduler, task suspension, timezone, snooze, read and concurrent state");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
