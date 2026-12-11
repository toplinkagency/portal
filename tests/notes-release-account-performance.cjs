"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),{randomUUID}=require("node:crypto"),{execFileSync}=require("node:child_process"),{performance}=require("node:perf_hooks");
const {createClient}=require("@supabase/supabase-js");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;assert.equal(api,"http://127.0.0.1:54321");assert.equal(process.env.GITHUB_ACTIONS,"true");
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const service=createClient(api,process.env.SERVICE_ROLE_KEY,opts);
const client=()=>createClient(api,process.env.ANON_KEY,opts);
async function profile(role,login=true){const credentials={email:randomUUID()+"@example.test",password:randomUUID()};const created=await service.auth.admin.createUser({...credentials,email_confirm:true});assert.ifError(created.error);const id=created.data.user.id;assert.ifError((await service.from("admin_users").insert({user_id:id,role})).error);const c=client();if(login)assert.ifError((await c.auth.signInWithPassword(credentials)).error);return {id,c,credentials};}
async function rpc(c,name,args={}){const r=await c.rpc("tla_notes_"+name,args);assert.ifError(r.error);return r.data;}
function sql(s){return execFileSync("psql",["postgresql://postgres:postgres@127.0.0.1:54322/postgres","-v","ON_ERROR_STOP=1","-Atc",s],{encoding:"utf8"}).trim();}
const content={type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Synthetic QA content"}]}]};
async function main(){
 const a=await profile("organizer"),superAdmin=await profile("super_admin"),empty=await profile("organizer",false),id=randomUUID();
 const d=await rpc(a.c,"create",{p_id:id,p_title:"Private retention guard",p_content:content});
 const rejected=await service.auth.admin.deleteUser(a.id);assert.ok(rejected.error,"An account with private notes must not be deleted through Auth cascade");
 assert.ifError((await service.auth.admin.getUserById(a.id)).error);
 assert.equal((await rpc(a.c,"read",{p_id:id})).title,"Private retention guard");
 assert.ok((await superAdmin.c.rpc("tla_notes_read",{p_id:id})).error);
 assert.ifError((await service.auth.admin.deleteUser(empty.id)).error);
 assert.equal(sql("select count(*) from public.admin_users where user_id='"+empty.id+"'"),"0");
 console.log("PASS: existing restrictive FKs block account deletion without data loss; unused accounts retain normal Auth cascade");
 // Synthetic volume is inserted only in the throwaway SQL database; all timing is real owner-scoped RPC.
 sql("insert into tla_notes.documents(id,owner_id,title,content) select gen_random_uuid(),'"+a.id+"','Performance fixture '||n,'"+JSON.stringify(content).replaceAll("'","''")+"'::jsonb from generate_series(1,1000) n;analyze tla_notes.documents;");
 const samples=[];
 for(let i=0;i<30;i++){const start=performance.now();const result=await rpc(a.c,"search",{p_query:i%2?"Performance fixture":"Synthetic QA",p_limit:50,p_offset:i%3*50});assert.equal(result.length,50);samples.push(performance.now()-start);}
 samples.sort((x,y)=>x-y);const p95=samples[Math.ceil(samples.length*.95)-1];assert.ok(p95<500,"Search p95 exceeds 500 ms: "+p95.toFixed(1));
 let revision=d.revision;const save=[];
 for(let i=0;i<10;i++){const start=performance.now();const result=await rpc(a.c,"save",{p_id:id,p_expected:revision,p_title:"Private retention guard "+i,p_content:content});assert.equal(result.status,"saved");revision=result.revision;save.push(performance.now()-start);}
 const max=Math.max(...save);assert.ok(max<=2000,"Backend save acknowledgement exceeds 2 seconds: "+max.toFixed(1));
 console.log("PASS: 1000-note owner search p95 "+p95.toFixed(1)+" ms; backend save max "+max.toFixed(1)+" ms. Local runner, not production network or Web Vitals.");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
