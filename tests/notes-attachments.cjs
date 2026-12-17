"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),{randomUUID}=require("node:crypto");
const {createClient}=require("@supabase/supabase-js"),{execFileSync}=require("node:child_process");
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
 // Exercise the real deployed Origin contract independently of the browser fixture.
 const {data:sessionData,error:sessionError}=await a.auth.getSession();assert.ifError(sessionError);
 const uploadHeaders={apikey:process.env.ANON_KEY,authorization:"Bearer "+sessionData.session.access_token,"content-type":"application/octet-stream","x-tla-attachment-id":id,"x-tla-attachment-action":"upload"};
 for(const origin of [api,"https://untrusted.example"]){
  const rejected=await fetch(api+"/functions/v1/tla-notes-attachments",{method:"POST",headers:{...uploadHeaders,origin},body:bytes});
  assert.equal(rejected.status,403,"Untrusted browser origin must be rejected");
  assert.equal((await rejected.json()).error,"Origem inválida.");
 }
 assert.equal((await rpc(a,"attachments",{p_document:docId})).items[0].status,"pending");
 // Exercise the new gate on the REAL authenticated Edge path and database RPC.
 const localSql=sql=>execFileSync("psql",["postgresql://postgres:postgres@127.0.0.1:54322/postgres","-X","-v","ON_ERROR_STOP=1","-c",sql],{stdio:"pipe"});
 const send=()=>fetch(api+"/functions/v1/tla-notes-attachments",{method:"POST",headers:{...uploadHeaders,origin:"https://toplinkagency.github.io"},body:bytes});
 const moduleStatus=async(module)=>a.rpc("tla_operational_module_status",{p_module:module});
 assert.equal((await moduleStatus("notes")).data?.mode,"online");
 assert.ok((await moduleStatus("financeiro")).error,"Organizer cannot inspect Financeiro status");
 try{
  for(const [scope,mode] of [["notes","read_only"],["notes","maintenance"],["admin_access","read_only"],["global","emergency"]]){
   localSql("update tla_operations.module_state set mode='"+mode+"' where module='"+scope+"';");
   const denied=await send();assert.equal(denied.status,503,scope+" "+mode+" must block the real upload");
   assert.equal((await denied.json()).code,"TLA_MAINTENANCE");
   localSql("update tla_operations.module_state set mode='online' where module='"+scope+"';");
   assert.equal((await rpc(a,"attachments",{p_document:docId})).items[0].status,"pending","Denied upload cannot change attachment reservation");
   assert.ok((await service.storage.from("tla-notes-private").download(row.object_path)).error,"Denied upload cannot create object");
  }
 }finally{localSql("update tla_operations.module_state set mode='online' where module in ('notes','admin_access','global');");}
 const accepted=await send();
 assert.equal(accepted.status,200);assert.equal((await accepted.json()).status,"ready");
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
 // Inline images: positional JSON references, ownership, schema v2, alias duplication and history.
 const imageOwner=await profile("organizer"),imageOther=await profile("organizer"),source=randomUUID(),otherDoc=randomUUID(),foreignDoc=randomUUID(),imageId=randomUUID();
 const empty={type:"doc",content:[]};
 await rpc(imageOwner,"create",{p_id:source,p_title:"Inline QA",p_content:empty});
 await rpc(imageOwner,"create",{p_id:otherDoc,p_title:"Other note",p_content:empty});
 await rpc(imageOther,"create",{p_id:foreignDoc,p_title:"Foreign note",p_content:empty});
 const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGO8ty6CgRTARJLqUQ2jGoaUBgD7WQIE+gq2uAAAAABJRU5ErkJggg==","base64");
 await rpc(imageOwner,"attachment_reserve",{p_id:imageId,p_document:source,p_filename:"pixel.png",p_bytes:png.length});
 const uploaded=await invoke(imageOwner,imageId,"upload",new Blob([png],{type:"application/octet-stream"}));assert.ifError(uploaded.error);assert.equal(uploaded.data.status,"ready");
 const imageDoc={type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Before"}]},{type:"image",attrs:{attachmentId:imageId,alt:"QA pixel"}},{type:"paragraph",content:[{type:"text",text:"After"}]}]};
 const malformed=JSON.parse(JSON.stringify(imageDoc));malformed.content[1].attrs.src="https://invalid.example/image.png";
 const before=await rpc(imageOwner,"read",{p_id:source});
 await deny(imageOwner,"save",{p_id:source,p_expected:before.revision,p_title:"Inline QA",p_content:malformed});
 const crossDocument=await imageOwner.rpc("tla_notes_save",{p_id:otherDoc,p_expected:1,p_title:"Other note",p_content:imageDoc});assert.equal(crossDocument.error?.code,"22023");assert.match(crossDocument.error.message,/TLA_NOTES_IMAGE_UNAVAILABLE/);assert.equal((await rpc(imageOwner,"read",{p_id:otherDoc})).revision,1);
 const crossOwner=await imageOther.rpc("tla_notes_save",{p_id:foreignDoc,p_expected:1,p_title:"Foreign note",p_content:imageDoc});assert.equal(crossOwner.error?.code,"22023");assert.match(crossOwner.error.message,/TLA_NOTES_IMAGE_UNAVAILABLE/);assert.equal((await rpc(imageOther,"read",{p_id:foreignDoc})).revision,1);
 await deny(imageOwner,"template",{p_action:"create",p_id:randomUUID(),p_name:"Image template",p_content:imageDoc});
 const saved=await rpc(imageOwner,"save",{p_id:source,p_expected:before.revision,p_title:"Inline QA",p_content:imageDoc});assert.equal(saved.status,"saved");
 const current=await rpc(imageOwner,"read",{p_id:source});assert.equal(current.content_schema_version,2);assert.deepEqual(current.content,imageDoc);
 const copyId=randomUUID();const copy=await rpc(imageOwner,"duplicate",{p_id:source,p_new_id:copyId,p_expected:current.revision});assert.equal(copy.status,"saved");assert.deepEqual(copy.document.content,imageDoc);
 const copiedAttachments=(await rpc(imageOwner,"attachments",{p_document:copyId})).items;assert.equal(copiedAttachments.length,1);assert.equal(copiedAttachments[0].source_attachment_id,imageId);assert.ifError((await invoke(imageOwner,copiedAttachments[0].id,"download")).error);
 const recoveryId=randomUUID();const recovered=await rpc(imageOwner,"recover_image_copy",{p_source_id:source,p_new_id:recoveryId,p_title:"Recovered QA",p_content:imageDoc});assert.equal(recovered.status,"saved");assert.deepEqual(recovered.document.content,imageDoc);
 assert.equal((await rpc(imageOther,"recover_image_copy",{p_source_id:source,p_new_id:randomUUID(),p_title:"Foreign",p_content:imageDoc})).status,"images_unavailable");
 assert.equal((await rpc(imageOwner,"read",{p_id:source})).revision,current.revision,"Recovery never changes original");
 await rpc(imageOwner,"attachment_state",{p_id:imageId,p_action:"remove"});
 const removed=await rpc(imageOwner,"read",{p_id:source});assert.equal(removed.content.content[1].type,"paragraph");assert.match(removed.content.content[1].content[0].text,/Imagem removida/);
 const restored=await rpc(imageOwner,"restore_version",{p_id:source,p_expected:removed.revision,p_revision:current.revision});assert.equal(restored.status,"saved");assert.deepEqual(restored.document.content,imageDoc);
 assert.ifError((await invoke(imageOwner,imageId,"download")).error);
 console.log("PASS: real private Storage/Edge authorization, byte validation, quota races, search and recovery; inline image ownership, aliases, history and recovery copy");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
