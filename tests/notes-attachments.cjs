"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),{randomUUID}=require("node:crypto");
const {createClient}=require("@supabase/supabase-js");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;assert.equal(api,"http://127.0.0.1:54321");
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const service=createClient(api,process.env.SERVICE_ROLE_KEY,opts),client=()=>createClient(api,process.env.ANON_KEY,opts);
async function profile(role){const credentials={email:randomUUID()+"@example.test",password:randomUUID()};const created=await service.auth.admin.createUser({...credentials,email_confirm:true});assert.ifError(created.error);assert.ifError((await service.from("admin_users").insert({user_id:created.data.user.id,role})).error);const c=client();assert.ifError((await c.auth.signInWithPassword(credentials)).error);return c;}
async function rpc(c,name,args={}){const r=await c.rpc("tla_notes_"+name,args);assert.ifError(r.error);return r.data;}
async function deny(c,name,args){assert.ok((await c.rpc("tla_notes_"+name,args)).error,name);}
async function invoke(c,id,action,body={}){return c.functions.invoke("tla-notes-attachments",{headers:{"x-tla-attachment-id":id,"x-tla-attachment-action":action},body});}
async function main(){
 const a=await profile("organizer"),b=await profile("organizer"),superAdmin=await profile("super_admin");
 const docId=randomUUID(),id=randomUUID(),bytes=Buffer.from("Documento privado QA\n","utf8");
 await rpc(a,"create",{p_id:docId,p_title:"Attachment QA",p_content:{type:"doc",content:[]}});
 const params={p_id:id,p_document:docId,p_filename:"Premiação.txt",p_bytes:bytes.length};
 const row=await rpc(a,"attachment_reserve",params);
 assert.equal(row.status,"pending");assert.equal((await rpc(a,"attachment_reserve",params)).id,id);
 await deny(b,"attachment_reserve",{...params,p_id:randomUUID()});
 await deny(superAdmin,"attachments",{p_document:docId});
 await deny(a,"attachment_reserve",{...params,p_id:randomUUID(),p_filename:"danger.svg"});
 await deny(a,"attachment_reserve",{...params,p_id:randomUUID(),p_bytes:15728641});
 await deny(a,"attachment_claim",{p_owner:row.owner_id,p_id:id,p_action:"upload",p_token:randomUUID()});
 const bucket=a.storage.from("tla-notes-private");
 assert.ok((await bucket.upload(row.object_path,bytes,{contentType:"application/octet-stream"})).error,"Direct Storage write denied");
 assert.ok((await invoke(b,id,"upload",new Blob([bytes]))).error,"Other admin denied");
 const valid=await invoke(a,id,"upload",new Blob([bytes],{type:"application/octet-stream"}));assert.ifError(valid.error);assert.equal(valid.data.status,"ready");
 assert.equal((await rpc(a,"attachments",{p_document:docId})).items[0].status,"ready");
 for(const c of [b,superAdmin,client()]){await deny(c,"attachment_access",{p_id:id});assert.ok((await invoke(c,id,"download")).error);}
 assert.ok((await bucket.download(row.object_path)).error,"Direct Storage read denied");
 assert.ok((await bucket.createSignedUrl(row.object_path,3600)).error,"Signed URL denied");
 assert.ok((await bucket.remove([row.object_path])).error||(await service.storage.from("tla-notes-private").download(row.object_path)).data,"Direct delete denied");
 const download=await invoke(a,id,"download");assert.ifError(download.error);assert.deepEqual(Buffer.from(await download.data.arrayBuffer()),bytes);
 assert.equal((await rpc(a,"search",{p_query:"premiacao.txt"}))[0].id,docId);
 await rpc(a,"attachment_state",{p_id:id,p_action:"remove"});assert.ok((await invoke(a,id,"download")).error);
 assert.deepEqual(await rpc(a,"search",{p_query:"premiacao.txt"}),[]);
 await rpc(a,"attachment_state",{p_id:id,p_action:"restore"});assert.ifError((await invoke(a,id,"download")).error);
 const fakeId=randomUUID(),fake=Buffer.from("<html>not an image</html>");
 await rpc(a,"attachment_reserve",{p_id:fakeId,p_document:docId,p_filename:"fake.png",p_bytes:fake.length});
 assert.ok((await invoke(a,fakeId,"upload",new Blob([fake]))).error);
 assert.ok((await invoke(a,fakeId,"download")).error);
 assert.ifError((await invoke(a,fakeId,"discard")).error);
 // Concurrent reservations never exceed the configured account quota.
 const reservations=await Promise.all(Array.from({length:8},()=>a.rpc("tla_notes_attachment_reserve",{p_id:randomUUID(),p_document:docId,p_filename:"quota.txt",p_bytes:15728640})));
 assert.equal(reservations.filter(r=>!r.error).length,6);
 assert.ok((await rpc(a,"attachments",{p_document:docId})).used_bytes<=104857600);
 console.log("PASS: real private Storage/Edge authorization, byte validation, quota races, search and recovery");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
