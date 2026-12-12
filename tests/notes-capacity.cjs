"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),{randomUUID}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {createClient}=require("@supabase/supabase-js");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;assert.equal(api,"http://127.0.0.1:54321");
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const service=createClient(api,process.env.SERVICE_ROLE_KEY,opts),client=()=>createClient(api,process.env.ANON_KEY,opts);
async function profile(role){const credentials={email:randomUUID()+"@example.test",password:randomUUID()};const created=await service.auth.admin.createUser({...credentials,email_confirm:true});assert.ifError(created.error);assert.ifError((await service.from("admin_users").insert({user_id:created.data.user.id,role})).error);const c=client();assert.ifError((await c.auth.signInWithPassword(credentials)).error);return {c,id:created.data.user.id,credentials};}
async function rpc(c,name,args={}){const r=await c.rpc("tla_notes_"+name,args);assert.ifError(r.error);return r.data;}
async function deny(c,name,args={}){assert.ok((await c.rpc("tla_notes_"+name,args)).error,name);}
async function proof(a){const r=await a.c.functions.invoke("tla-security",{body:{action:"verify",operation:"notes_capacity",target:a.id,password:a.credentials.password}});assert.ifError(r.error);assert.ok(r.data.proof);return r.data.proof;}
function psql(sql){return execFileSync("psql",["postgresql://postgres:postgres@127.0.0.1:54322/postgres","-v","ON_ERROR_STOP=1","-Atc",sql],{encoding:"utf8"}).trim();}
async function main(){
 const a=await profile("organizer"),s=await profile("super_admin"),id=randomUUID(),att=randomUUID();
 const content={type:"doc",content:[]};
 await rpc(a.c,"create",{p_id:id,p_title:"PRIVATE_CAPACITY_CANARY",p_content:content});
 await rpc(a.c,"attachment_reserve",{p_id:att,p_document:id,p_filename:"private.txt",p_bytes:9*1048576});
 assert.equal((await rpc(a.c,"my_capacity")).used_bytes,9*1048576);assert.equal((await rpc(s.c,"my_capacity")).used_bytes,0);
 await deny(a.c,"capacity");await deny(client(),"capacity");await deny(a.c,"capacity_update",{p_expected:1,p_file_mib:5,p_owner_mib:10,p_enabled:true,p_proof:randomUUID()});
 assert.ok((await a.c.rpc("tla_security_begin",{p_operation:"notes_capacity",p_target:a.id})).error);
 const initial=await rpc(s.c,"capacity");assert.ok(initial.documents>0);assert.ok(initial.database_bytes>0);assert.ok(!JSON.stringify(initial).includes("PRIVATE_CAPACITY_CANARY"));assert.ok(!JSON.stringify(initial).includes(a.id));
 await deny(s.c,"capacity_update",{p_expected:initial.settings.revision,p_file_mib:5,p_owner_mib:10,p_enabled:true,p_proof:randomUUID()});
 const g=await proof(s);const saved=await rpc(s.c,"capacity_update",{p_expected:initial.settings.revision,p_file_mib:5,p_owner_mib:10,p_enabled:true,p_proof:null});assert.equal(saved.status,"saved");
 assert.equal((await rpc(a.c,"my_capacity")).max_bytes,10*1048576);
 const after=await rpc(s.c,"capacity");assert.ok(after.owners_at_90>=1);
 await deny(a.c,"attachment_reserve",{p_id:randomUUID(),p_document:id,p_filename:"limit.txt",p_bytes:2*1048576});
 assert.equal((await rpc(a.c,"attachment_access",{p_id:att})).id,att);
 const stale=await rpc(s.c,"capacity_update",{p_expected:initial.settings.revision,p_file_mib:5,p_owner_mib:10,p_enabled:true,p_proof:g});assert.equal(stale.status,"conflict");
 const g2=await proof(s);const disabled=await rpc(s.c,"capacity_update",{p_expected:saved.settings.revision,p_file_mib:5,p_owner_mib:10,p_enabled:false,p_proof:g2});assert.equal(disabled.status,"saved");assert.equal((await rpc(s.c,"capacity")).settings.enabled,false);
 await deny(a.c,"read",{p_id:id});await deny(a.c,"my_capacity");
 const g3=await proof(s);await deny(s.c,"capacity_update",{p_expected:disabled.settings.revision,p_file_mib:15,p_owner_mib:100,p_enabled:true,p_proof:g3});
 psql("update tla_notes.settings set release_ready=true where singleton;");
 const enabled=await rpc(s.c,"capacity_update",{p_expected:disabled.settings.revision,p_file_mib:15,p_owner_mib:100,p_enabled:true,p_proof:g3});assert.equal(enabled.status,"saved");
 assert.equal((await rpc(a.c,"read",{p_id:id})).id,id);assert.equal(Number(psql("select count(*) from tla_notes.capacity_audit;")),3);
 console.log("PASS: private aggregate capacity, quotas, password proof, release gate and non-destructive disable");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
