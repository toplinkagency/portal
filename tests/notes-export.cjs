"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs"),{randomUUID}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {createClient}=require("@supabase/supabase-js");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;assert.equal(api,"http://127.0.0.1:54321");
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const service=createClient(api,process.env.SERVICE_ROLE_KEY,opts),client=()=>createClient(api,process.env.ANON_KEY,opts);
async function profile(role){const credentials={email:randomUUID()+"@example.test",password:randomUUID()};const created=await service.auth.admin.createUser({...credentials,email_confirm:true});assert.ifError(created.error);assert.ifError((await service.from("admin_users").insert({user_id:created.data.user.id,role})).error);const c=client();assert.ifError((await c.auth.signInWithPassword(credentials)).error);return {c,id:created.data.user.id,credentials};}
async function rpc(c,name,args={}){const r=await c.rpc("tla_notes_"+name,args);assert.ifError(r.error);return r.data;}
async function deny(c,name,args){assert.ok((await c.rpc("tla_notes_"+name,args)).error,name);}
async function proof(a){const r=await a.c.functions.invoke("tla-security",{body:{action:"verify",operation:"notes_export",target:a.id,password:a.credentials.password}});assert.ifError(r.error);assert.ok(r.data.proof);return r.data.proof;}
async function main(){
 const source=fs.readFileSync(path.join(__dirname,"../events/tla-notes-export.js"),"utf8");const mod=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
 const a=await profile("organizer"),b=await profile("organizer"),s=await profile("super_admin");
 const docId=randomUUID(),other=randomUUID(),attachment=randomUUID(),text="Exportação privada ✓",bytes=Buffer.from(text),doc={type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"<script>alert(1)</script>",marks:[{type:"bold"}]}]}]};
 await rpc(a.c,"create",{p_id:docId,p_title:"Export QA",p_content:doc});await rpc(b.c,"create",{p_id:other,p_title:"OTHER OWNER",p_content:doc});
 await rpc(a.c,"attachment_reserve",{p_id:attachment,p_document:docId,p_filename:"teste.txt",p_bytes:bytes.length});
 const invoke=(c,action,body={},ticket)=>c.functions.invoke("tla-notes-attachments",{headers:{"x-tla-attachment-id":attachment,"x-tla-attachment-action":action,...(ticket?{"x-tla-export-ticket":ticket}:{})},body});
 assert.ifError((await invoke(a.c,"upload",new Blob([bytes]))).error);await rpc(a.c,"attachment_state",{p_id:attachment,p_action:"remove"});
 await deny(a.c,"export",{p_proof:randomUUID()});
 const wrong=await b.c.rpc("tla_security_begin",{p_operation:"notes_export",p_target:a.id});assert.ok(wrong.error);
 const grant=await proof(a);await deny(b.c,"export",{p_proof:grant});await deny(s.c,"export",{p_proof:grant});
 const second=client();assert.ifError((await second.auth.signInWithPassword(a.credentials)).error);await deny(second,"export",{p_proof:grant});
 const out=await rpc(a.c,"export",{p_proof:null});assert.equal(out.manifest.documents.length,1);assert.equal(out.manifest.documents[0].id,docId);assert.equal(out.manifest.attachments[0].id,attachment);assert.ok(out.manifest.attachments[0].removed_at);
 assert.ok(!JSON.stringify(out).includes("OTHER OWNER"));await deny(a.c,"export",{p_proof:randomUUID()});
 for(const c of [b.c,s.c,second,client()]){await deny(c,"export_attachment",{p_ticket:out.ticket,p_id:attachment});assert.ok((await invoke(c,"export-download",{},out.ticket)).error);}
 assert.ok((await invoke(a.c,"download")).error);const result=await invoke(a.c,"export-download",{},out.ticket);assert.ifError(result.error);assert.deepEqual(Buffer.from(await result.data.arrayBuffer()),bytes);
 await rpc(a.c,"export_close",{p_ticket:out.ticket});await deny(a.c,"export_attachment",{p_ticket:out.ticket,p_id:attachment});
 const rendered=mod.serializeNote(out.manifest.documents[0],"html");assert.ok(rendered.includes("&lt;script&gt;"));assert.ok(!rendered.includes("<script>"));assert.match(mod.serializeNote(out.manifest.documents[0],"md"),/\*\*/);
 const imageDoc={title:"Image QA",content:{type:"doc",content:[{type:"image",attrs:{attachmentId:attachment,alt:"<script>pixel</script>"}}]}};assert.ok(mod.serializeNote(imageDoc,"html").includes("&lt;script&gt;"));assert.match(mod.serializeNote(imageDoc,"md",new Map([[attachment,"anexos/pixel.png"]])),/!\[/);assert.match(mod.serializeNote(imageDoc,"txt"),/Imagem:/);
 const fixture=new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGO8ty6CgRTARJLqUQ2jGoaUBgD7WQIE+gq2uAAAAABJRU5ErkJggg==","base64")],{type:"image/png"});let reads=0;const imageMap=await mod.collectExportImages(imageDoc,async id=>{assert.equal(id,attachment);reads++;return fixture;});assert.equal(reads,1);const embedded=mod.serializeNote(imageDoc,"html",imageMap);assert.match(embedded,/src="data:image\/png;base64,iVBORw0KGgo/);assert.ok(embedded.includes("&lt;script&gt;"));assert.ok(!embedded.includes("<script>"));assert.ok(!mod.serializeNote(imageDoc,"html",new Map([[attachment,"https://invalid.example/image.png"]])).includes("invalid.example"));await assert.rejects(mod.collectExportImages(imageDoc,async()=>new Blob(["bad"],{type:"image/svg+xml"})),{code:"NOTES_EXPORT_IMAGE"});await assert.rejects(mod.collectExportImages(imageDoc,async()=>fixture,()=>false),{code:"NOTES_EXPORT_CANCELLED"});
 assert.equal(mod.crc32(Buffer.from("123456789")),0xcbf43926);assert.throws(()=>mod.createZip([{name:"../escape.txt",data:"bad"}]));assert.throws(()=>mod.createZip([{name:"same",data:"a"},{name:"same",data:"b"}]));
 const zip=mod.createZip([{name:"manifest.json",data:JSON.stringify(out.manifest)},{name:"cadernos/ação.txt",data:bytes}]);const file=path.join(process.env.RUNNER_TEMP,"notes-export-qa.zip");fs.writeFileSync(file,Buffer.from(await zip.arrayBuffer()));
 execFileSync("python3",["-c","import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; assert 'cadernos/ação.txt' in z.namelist(); assert z.read('cadernos/ação.txt').decode() == 'Exportação privada ✓'",file]);fs.unlinkSync(file);
 console.log("PASS: real password proof, session-bound export, removed attachment bytes, isolation, sanitized HTML and ZIP integrity");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
