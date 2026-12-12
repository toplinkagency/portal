"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),{randomUUID}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {createClient}=require("@supabase/supabase-js");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;assert.equal(api,"http://127.0.0.1:54321");
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const service=createClient(api,process.env.SERVICE_ROLE_KEY,opts),client=()=>createClient(api,process.env.ANON_KEY,opts);
async function profile(role){const credentials={email:randomUUID()+"@example.test",password:randomUUID()};const created=await service.auth.admin.createUser({...credentials,email_confirm:true});assert.ifError(created.error);assert.ifError((await service.from("admin_users").insert({user_id:created.data.user.id,role})).error);const c=client();assert.ifError((await c.auth.signInWithPassword(credentials)).error);return {c,id:created.data.user.id,credentials};}
async function rpc(c,name,args={}){const r=await c.rpc("tla_notes_"+name,args);assert.ifError(r.error);return r.data;}
async function deny(c,name,args){assert.ok((await c.rpc("tla_notes_"+name,args)).error,name);}
async function proof(a,id){const r=await a.c.functions.invoke("tla-security",{body:{action:"verify",operation:"notes_purge",target:id,password:a.credentials.password}});assert.ifError(r.error);assert.ok(r.data.proof);return r.data.proof;}
function psql(sql){return execFileSync("psql",["postgresql://postgres:postgres@127.0.0.1:54322/postgres","-v","ON_ERROR_STOP=1","-Atc",sql],{encoding:"utf8"}).trim();}
const content={type:"doc",content:[]};
async function note(c,title,trash=false){const id=randomUUID();const d=await rpc(c,"create",{p_id:id,p_title:title,p_content:content});if(!trash)return d;return (await rpc(c,"state",{p_id:id,p_expected:d.revision,p_action:"trash"})).document;}
async function main(){
 const a=await profile("organizer"),b=await profile("organizer"),s=await profile("super_admin");
 const manual=await note(a.c,"Manual purge fixture",true),other=await note(a.c,"Other target",true),old=await note(a.c,"Expired text-only trash",true),recent=await note(a.c,"Recent trash",true),protectedNote=await note(a.c,"Protected attachment note"),active=await note(a.c,"Version history fixture");
 await rpc(a.c,"attachment_reserve",{p_id:randomUUID(),p_document:protectedNote.id,p_filename:"pending.txt",p_bytes:10});
 await rpc(a.c,"state",{p_id:protectedNote.id,p_expected:protectedNote.revision,p_action:"trash"});
 await rpc(a.c,"save",{p_id:active.id,p_expected:active.revision,p_title:"Updated history fixture",p_content:content});
 psql("update tla_notes.documents set deleted_at=now()-interval '31 days' where id in ('"+old.id+"','"+protectedNote.id+"');update tla_notes.versions set created_at=now()-interval '91 days' where document_id='"+active.id+"';");
 assert.equal(JSON.parse(psql("select tla_notes.process_retention(10);")).status,"retention_paused");
 assert.equal((await rpc(a.c,"purge_preview",{p_id:manual.id})).status,"retention_paused");
 psql("update tla_notes.settings set retention_enabled=true,backup_verified_at=now()-interval '8 days' where singleton;");
 assert.equal(JSON.parse(psql("select tla_notes.process_retention(10);")).status,"retention_paused");
 psql("update tla_notes.settings set release_ready=true,backup_verified_at=now() where singleton;");
 try{
  for(const c of [b.c,s.c,client()]){await deny(c,"purge_preview",{p_id:manual.id});await deny(c,"purge",{p_id:manual.id,p_expected:manual.revision,p_proof:randomUUID()});}
  assert.ok((await s.c.rpc("tla_security_begin",{p_operation:"notes_purge",p_target:manual.id})).error);
  assert.ok((await a.c.rpc("tla_security_begin",{p_operation:"notes_purge",p_target:active.id})).error);
  assert.equal((await rpc(a.c,"purge_preview",{p_id:protectedNote.id})).status,"attachments_protected");
  const g=await proof(a,manual.id);
  await deny(a.c,"purge",{p_id:other.id,p_expected:other.revision,p_proof:g});
  assert.equal((await rpc(a.c,"purge",{p_id:manual.id,p_expected:manual.revision+1,p_proof:g})).status,"conflict");
  assert.equal((await rpc(a.c,"purge",{p_id:manual.id,p_expected:manual.revision,p_proof:null})).status,"purged");
  await deny(a.c,"read",{p_id:manual.id});await deny(a.c,"purge",{p_id:manual.id,p_expected:manual.revision,p_proof:g});
  const result=JSON.parse(psql("select tla_notes.process_retention(10);"));assert.equal(result.status,"processed");assert.equal(result.versions,1);assert.equal(result.documents,1);
  await deny(a.c,"read",{p_id:old.id});
  for(const d of [recent,protectedNote,active,other])assert.equal((await rpc(a.c,"read",{p_id:d.id})).id,d.id);
  assert.equal((await rpc(a.c,"history",{p_id:active.id})).length,0);
  assert.equal(psql("select count(*) from tla_notes.retention_audit where action='manual_document_purge' and document_id='"+manual.id+"';"),"1");
  assert.equal(psql("select count(*) from tla_notes.retention_audit where action='expired_document_purge' and document_id='"+old.id+"';"),"1");
  const repeat=JSON.parse(psql("select tla_notes.process_retention(10);"));assert.equal(repeat.documents,0);assert.equal(repeat.versions,0);
  psql("update tla_notes.settings set enabled=false where singleton;");
  assert.equal(JSON.parse(psql("select tla_notes.process_retention(10);")).status,"retention_paused");
 }finally{psql("update tla_notes.settings set enabled=true,retention_enabled=false,backup_verified_at=null where singleton;");}
 console.log("PASS: gated retention, password-bound text-only purge, cross-owner denial, audit and preservation of attachments");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
