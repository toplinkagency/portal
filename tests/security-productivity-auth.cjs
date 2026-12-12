"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),{randomUUID}=require("node:crypto");
const {createClient}=require("@supabase/supabase-js");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;assert.equal(api,"http://127.0.0.1:54321");
const opts={auth:{persistSession:false,autoRefreshToken:false}},service=createClient(api,process.env.SERVICE_ROLE_KEY,opts),client=()=>createClient(api,process.env.ANON_KEY,opts);
async function profile(role){const credentials={email:randomUUID()+"@example.test",password:randomUUID()};const created=await service.auth.admin.createUser({...credentials,email_confirm:true});assert.ifError(created.error);assert.ifError((await service.from("admin_users").insert({user_id:created.data.user.id,role})).error);const c=client();assert.ifError((await c.auth.signInWithPassword(credentials)).error);return {c,id:created.data.user.id,credentials};}
const gate=(c,operation,target,proof=null)=>c.rpc("tla_security_consume",{p_operation:operation,p_target:target,p_proof:proof});
(async()=>{
 const a=await profile("organizer"),b=await profile("organizer"),s=await profile("super_admin");
 for(const op of ["delete_event","reset_password","status_active","status_suspended","status_blocked","revoke_all","grant_event_access:"+b.id,"revoke_event_access:"+b.id]){
  assert.ok((await gate(a.c,op,b.id)).error,op+" organizer");assert.ifError((await gate(s.c,op,b.id)).error);
 }
 assert.ok((await gate(s.c,"delete_account",b.id)).error,"delete_account requires proof");assert.ok((await gate(s.c,"unknown_operation",b.id)).error);
 assert.ok((await gate(s.c,"reset_password",b.id,randomUUID())).error,"forged proof");assert.ok((await gate(client(),"reset_password",b.id)).error);
 assert.ok((await gate(a.c,"notes_export",b.id)).error);assert.ifError((await gate(a.c,"notes_export",a.id)).error);
 assert.ok((await gate(a.c,"notes_capacity",a.id)).error);
 assert.ok((await gate(a.c,"revoke_others",b.id)).error);
 const second=client();assert.ifError((await second.auth.signInWithPassword(a.credentials)).error);
 const secondSession=(await second.auth.getSession()).data.session.access_token.split(".")[1];const target=JSON.parse(Buffer.from(secondSession,"base64url")).session_id;
 assert.ok((await gate(b.c,"revoke_one",target)).error);
 const revoked=await a.c.rpc("tla_security_revoke",{p_operation:"revoke_one",p_target:target,p_proof:null});assert.ifError(revoked.error);assert.equal(revoked.data,1);
 assert.ok((await gate(second,"notes_export",a.id)).error,"revoked session denied");
 const proof=await s.c.functions.invoke("tla-security",{body:{action:"verify",operation:"delete_account",target:b.id,password:s.credentials.password}});assert.ifError(proof.error);assert.ok(proof.data.proof);
 assert.ifError((await gate(s.c,"delete_account",b.id,proof.data.proof)).error);
 assert.ok((await gate(s.c,"delete_account",b.id,proof.data.proof)).error,"delete account proof replay");
 console.log("PASS: authorized session allowlist, role/owner/session boundaries, account deletion password and proof replay.");
})().catch(e=>{console.error(e);process.exitCode=1;});
