"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),{randomUUID}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {createClient}=require("@supabase/supabase-js"),{processCleanup}=require("../tools/disaster-recovery/notes-attachment-cleanup.cjs");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;assert.equal(api,"http://127.0.0.1:54321");
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const service=createClient(api,process.env.SERVICE_ROLE_KEY,opts),client=()=>createClient(api,process.env.ANON_KEY,opts);
async function profile(role){const credentials={email:randomUUID()+"@example.test",password:randomUUID()};const created=await service.auth.admin.createUser({...credentials,email_confirm:true});assert.ifError(created.error);assert.ifError((await service.from("admin_users").insert({user_id:created.data.user.id,role})).error);const c=client();assert.ifError((await c.auth.signInWithPassword(credentials)).error);return {c,id:created.data.user.id};}
async function rpc(c,name,args={}){const r=await c.rpc("tla_notes_"+name,args);assert.ifError(r.error);return r.data;}
async function deny(c,name,args){assert.ok((await c.rpc("tla_notes_"+name,args)).error,name);}
function psql(sql){return execFileSync("psql",["postgresql://postgres:postgres@127.0.0.1:54322/postgres","-v","ON_ERROR_STOP=1","-Atc",sql],{encoding:"utf8"}).trim();}
async function invoke(c,id,action,body={}){return c.functions.invoke("tla-notes-attachments",{headers:{"x-tla-attachment-id":id,"x-tla-attachment-action":action},body});}
const content={type:"doc",content:[]};
async function main(){
 const a=await profile("organizer"),b=await profile("organizer"),s=await profile("super_admin"),id=randomUUID(),folder=randomUUID(),att=randomUUID(),copy=randomUUID(),copy2=randomUUID(),text="Private immutable reference",bytes=Buffer.from(text);
 await rpc(a.c,"notebook",{p_action:"create",p_id:folder,p_name:"QA folder",p_icon:"folder"});
 await deny(b.c,"create_in_folder",{p_id:randomUUID(),p_title:"Denied",p_content:content,p_notebook:folder});
 const d=await rpc(a.c,"create_in_folder",{p_id:id,p_title:"Attachment lifecycle",p_content:content,p_notebook:folder});assert.equal(d.notebook_id,folder);
 const reserved=await rpc(a.c,"attachment_reserve",{p_id:att,p_document:id,p_filename:"life.txt",p_bytes:bytes.length});
 assert.ifError((await invoke(a.c,att,"upload",new Blob([bytes]))).error);
 let latest=await rpc(a.c,"read",{p_id:id});assert.equal(latest.revision,d.revision+1);
 const duplicated=await rpc(a.c,"duplicate",{p_id:id,p_new_id:copy,p_expected:latest.revision});assert.equal(duplicated.status,"saved");
 const alias=(await rpc(a.c,"attachments",{p_document:copy})).items[0];assert.equal(alias.source_attachment_id,att);assert.notEqual(alias.id,att);assert.equal((await rpc(a.c,"attachment_access",{p_id:alias.id})).object_path,reserved.object_path);
 assert.equal((await rpc(a.c,"my_capacity")).used_bytes,bytes.length*2);
 for(const c of [b.c,s.c,client()]){await deny(c,"attachment_access",{p_id:alias.id});await deny(c,"cleanup_claim",{});assert.ok((await invoke(c,alias.id,"download")).error);}
 const fetched=await invoke(a.c,alias.id,"download");assert.ifError(fetched.error);assert.deepEqual(Buffer.from(await fetched.data.arrayBuffer()),bytes);
 await rpc(a.c,"attachment_state",{p_id:att,p_action:"remove"});
 latest=await rpc(a.c,"read",{p_id:id});
 assert.ok((await invoke(a.c,att,"download")).error);assert.ifError((await invoke(a.c,alias.id,"download")).error);
 const snapshot=(await rpc(a.c,"version",{p_id:id,p_revision:latest.revision-1}));assert.deepEqual(snapshot.attachment_ids,[att]);
 const restored=await rpc(a.c,"restore_version",{p_id:id,p_expected:latest.revision,p_revision:latest.revision-1});assert.equal(restored.status,"saved");assert.ifError((await invoke(a.c,att,"download")).error);
 const second=await rpc(a.c,"duplicate",{p_id:copy,p_new_id:copy2,p_expected:duplicated.document.revision});assert.equal(second.status,"saved");
 const alias2=(await rpc(a.c,"attachments",{p_document:copy2})).items[0];assert.equal(alias2.source_attachment_id,att,"No reference chains");
 const reminder=randomUUID();await rpc(a.c,"reminder",{p_action:"create",p_id:reminder,p_document:id,p_due:new Date(Date.now()+3600000).toISOString(),p_timezone:"Europe/Lisbon"});
 psql("update tla_notes.reminders set due_at=now()-interval '1 second' where id='"+reminder+"';");
 assert.equal(await rpc(a.c,"unread_count"),1);assert.equal(await rpc(b.c,"unread_count"),0);assert.equal(await rpc(s.c,"unread_count"),0);await deny(client(),"unread_count",{});
 // Cleanup is disabled by default; only the isolated test runner authorizes and backdates fixtures.
 assert.equal((await rpc(service,"cleanup_claim")).status,"retention_paused");
 await rpc(a.c,"attachment_state",{p_id:att,p_action:"remove"});
 psql("update tla_notes.attachments set removed_at=now()-interval '31 days',updated_at=now()-interval '31 days' where id='"+att+"';update tla_notes.settings set retention_enabled=true,backup_verified_at=now(),release_ready=true where singleton;");
 const worker={rpc:(name,args)=>rpc(service,name,args),remove:async key=>{const r=await service.storage.from("tla-notes-private").remove([key]);assert.ifError(r.error);}};
 try{
  await processCleanup(worker,100);assert.equal(psql("select count(*) from tla_notes.attachments where id='"+att+"';"),"1","References and version snapshots protect the root");
  await rpc(a.c,"attachment_state",{p_id:alias.id,p_action:"remove"});await rpc(a.c,"attachment_state",{p_id:alias2.id,p_action:"remove"});
  psql("update tla_notes.attachments set removed_at=now()-interval '31 days',updated_at=now()-interval '31 days' where id in ('"+alias.id+"','"+alias2.id+"');update tla_notes.settings set backup_verified_at=now() where singleton;");
  await processCleanup(worker,100);assert.equal(psql("select count(*) from tla_notes.attachments where id in ('"+att+"','"+alias.id+"','"+alias2.id+"');"),"3","Historical references are protected");
  psql("update tla_notes.versions set created_at=now()-interval '91 days' where owner_id='"+a.id+"';select tla_notes.process_retention(500);");
  const totals=await processCleanup(worker,100);assert.ok(totals.references>=2);assert.ok(totals.purged>=1);
  assert.equal(psql("select count(*) from tla_notes.attachments where id in ('"+att+"','"+alias.id+"','"+alias2.id+"');"),"0");
  assert.ok((await service.storage.from("tla-notes-private").download(reserved.object_path)).error);
  assert.equal((await rpc(a.c,"my_capacity")).used_bytes,0);
 }finally{psql("update tla_notes.settings set retention_enabled=false,backup_verified_at=null where singleton;");}
 // Leave a fresh root/reference pair for the actual encrypted restore test.
 const surviving=await rpc(a.c,"create_in_folder",{p_id:randomUUID(),p_title:"Restore reference QA",p_content:content,p_notebook:folder});
 const survivingAttachment=randomUUID();await rpc(a.c,"attachment_reserve",{p_id:survivingAttachment,p_document:surviving.id,p_filename:"restore-reference.txt",p_bytes:bytes.length});
 assert.ifError((await invoke(a.c,survivingAttachment,"upload",new Blob([bytes]))).error);
 const current=await rpc(a.c,"read",{p_id:surviving.id});
 const clone=await rpc(a.c,"duplicate",{p_id:surviving.id,p_new_id:randomUUID(),p_expected:current.revision});
 assert.equal((await rpc(a.c,"attachments",{p_document:clone.document.id})).items[0].source_attachment_id,survivingAttachment);
 console.log("PASS: atomic folder creation, shared immutable attachment references, history restoration, owner-only unread counts and actual guarded Storage cleanup");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
