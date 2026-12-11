"use strict";
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { createClient } = require("@supabase/supabase-js");

process.loadEnvFile(path.join(process.env.RUNNER_TEMP, "auth-test.env"));
const api = process.env.API_URL;
assert.equal(api, "http://127.0.0.1:54321", "Disposable stack only");
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(api, process.env.SERVICE_ROLE_KEY, opts);
const client = () => createClient(api, process.env.ANON_KEY, opts);
const doc = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
async function profile(role) {
  const credentials = { email: randomUUID()+"@example.test", password: randomUUID() };
  const created = await service.auth.admin.createUser({ ...credentials, email_confirm: true });
  assert.ifError(created.error);
  assert.ifError((await service.from("admin_users").insert({ user_id: created.data.user.id, role })).error);
  const c = client();
  assert.ifError((await c.auth.signInWithPassword(credentials)).error);
  return { c, credentials, id: created.data.user.id };
}
async function rpc(c, name, args) {
  const { data, error } = await c.rpc("tla_notes_"+name, args);
  assert.ifError(error);
  return data;
}
async function denied(c, name, args, codes=["42501","P0002","PT401"]) {
  const { error } = await c.rpc("tla_notes_"+name, args);
  assert.ok(error, name+" must be denied");
  assert.ok(codes.includes(error.code), JSON.stringify(error));
}
async function main() {
  const a = await profile("organizer"), b = await profile("organizer"), superAdmin = await profile("super_admin");
  const second = client();
  assert.ifError((await second.auth.signInWithPassword(a.credentials)).error);
  assert.equal(await rpc(a.c,"status"), true);
  await denied(client(),"list", {});
  const id = randomUUID();
  const args = { p_id:id, p_title:"private A", p_content:doc("alpha") };
  const first = await rpc(a.c,"create",args);
  assert.equal(first.revision,1);
  assert.equal((await rpc(second,"read",{p_id:id})).title,"private A");
  assert.equal((await rpc(a.c,"create",args)).id,id);
  await denied(a.c,"create",{p_id:randomUUID(),p_title:"",p_content:{type:"doc",content:[]}},["22023"]);
  await denied(a.c,"create",{p_id:randomUUID(),p_title:"invalid",p_content:{type:"doc",content:[{type:"script"}]}},["22023"]);
  for (const other of [b.c,superAdmin.c]) {
    assert.deepEqual(await rpc(other,"list",{}),[]);
    await denied(other,"read",{p_id:id});
    await denied(other,"save",{p_id:id,p_expected:1,p_title:"bad",p_content:doc("bad")});
    await denied(other,"state",{p_id:id,p_expected:1,p_action:"trash"});
    await denied(other,"create",args);
  }
  const writes = await Promise.all([
    rpc(a.c,"save",{p_id:id,p_expected:1,p_title:"A",p_content:doc("one")}),
    rpc(second,"save",{p_id:id,p_expected:1,p_title:"B",p_content:doc("two")})
  ]);
  assert.deepEqual(writes.map(x=>x.status).sort(),["conflict","saved"]);
  const latest = await rpc(a.c,"read",{p_id:id});
  assert.equal(latest.revision,2);
  assert.equal((await rpc(a.c,"state",{p_id:id,p_expected:2,p_action:"archive"})).status,"saved");
  assert.deepEqual(await rpc(a.c,"list",{}),[]);
  assert.equal((await rpc(a.c,"list",{p_view:"archive"})).length,1);
  assert.equal((await rpc(a.c,"save",{p_id:id,p_expected:3,p_title:"bad",p_content:doc("bad")})).status,"inactive");
  assert.equal((await rpc(a.c,"state",{p_id:id,p_expected:3,p_action:"trash"})).status,"saved");
  assert.equal((await rpc(a.c,"list",{p_view:"trash"})).length,1);
  assert.equal((await rpc(a.c,"state",{p_id:id,p_expected:4,p_action:"restore"})).status,"saved");
  assert.equal((await rpc(a.c,"state",{p_id:id,p_expected:5,p_action:"unarchive"})).status,"saved");
  assert.equal((await rpc(a.c,"state",{p_id:id,p_expected:6,p_action:"pin"})).status,"saved");
  assert.equal((await rpc(a.c,"list",{p_view:"pinned"})).length,1);
  assert.equal((await rpc(a.c,"state",{p_id:id,p_expected:7,p_action:"favorite"})).status,"saved");
  assert.equal((await rpc(a.c,"list",{p_view:"favorites"})).length,1);
  // Three-level hierarchy, owner isolation, tag normalization and concurrent moves.
  const root = randomUUID(), section = randomUUID(), sub = randomUUID(), tag = randomUUID();
  const foreign = randomUUID(), foreignTag = randomUUID();
  const folder = (c,p_id,p_name,p_parent=null) => rpc(c,"notebook",{p_action:"create",p_id,p_name,p_parent});
  assert.equal((await folder(a.c,root,"Agência")).status,"saved");
  assert.equal((await folder(a.c,section,"Eventos",root)).status,"saved");
  assert.equal((await folder(a.c,sub,"Dezembro",section)).status,"saved");
  await denied(a.c,"notebook",{p_action:"create",p_id:randomUUID(),p_name:"Fourth",p_parent:sub},["22023"]);
  await denied(a.c,"notebook",{p_action:"update",p_id:root,p_expected:1,p_name:"Cycle",p_parent:sub},["22023"]);
  await folder(b.c,foreign,"Other");
  await denied(a.c,"notebook",{p_action:"create",p_id:randomUUID(),p_name:"Other child",p_parent:foreign});
  await denied(superAdmin.c,"notebook",{p_action:"update",p_id:root,p_expected:1,p_name:"Forbidden"});
  assert.equal((await rpc(a.c,"organization")).notebooks.length,3);
  assert.deepEqual((await rpc(superAdmin.c,"organization")).notebooks,[]);
  assert.equal((await rpc(a.c,"notebook",{p_action:"trash",p_id:root,p_expected:1})).status,"not_empty");
  await denied(a.c,"move",{p_id:id,p_expected:8,p_notebook:foreign});
  const moved = await rpc(a.c,"move",{p_id:id,p_expected:8,p_notebook:sub});
  assert.equal(moved.document.notebook_id,sub);
  assert.equal(moved.document.revision,9);
  assert.equal((await rpc(second,"move",{p_id:id,p_expected:8,p_notebook:null})).status,"conflict");
  assert.equal((await rpc(a.c,"notebook",{p_action:"archive",p_id:sub,p_expected:1})).status,"not_empty");
  assert.equal((await rpc(a.c,"tag",{p_action:"create",p_id:tag,p_name:"Premiação",p_color:"#B59445"})).status,"saved");
  await denied(a.c,"tag",{p_action:"create",p_id:randomUUID(),p_name:"premiacao"},["23505"]);
  await rpc(b.c,"tag",{p_action:"create",p_id:foreignTag,p_name:"Premiação"});
  await denied(a.c,"assign_tag",{p_id:id,p_expected:9,p_tag:foreignTag,p_attach:true});
  await denied(b.c,"assign_tag",{p_id:id,p_expected:9,p_tag:foreignTag,p_attach:true});
  assert.equal((await rpc(a.c,"assign_tag",{p_id:id,p_expected:9,p_tag:tag,p_attach:true})).revision,10);
  assert.deepEqual(await rpc(a.c,"document_tags",{p_id:id}),[tag]);
  await denied(superAdmin.c,"document_tags",{p_id:id});
  assert.equal((await rpc(a.c,"tag",{p_action:"update",p_id:tag,p_expected:1,p_name:"Prêmios"})).status,"saved");
  assert.equal((await rpc(a.c,"tag",{p_action:"delete",p_id:tag,p_expected:2})).status,"deleted");
  assert.deepEqual(await rpc(a.c,"document_tags",{p_id:id}),[]);
  const left=randomUUID(), right=randomUUID();
  await folder(a.c,left,"Left"); await folder(a.c,right,"Right");
  const cycle = await Promise.all([
    a.c.rpc("tla_notes_notebook",{p_action:"update",p_id:left,p_expected:1,p_name:"Left",p_parent:right}),
    second.rpc("tla_notes_notebook",{p_action:"update",p_id:right,p_expected:1,p_name:"Right",p_parent:left})
  ]);
  assert.equal(cycle.filter(x=>!x.error && x.data.status==="saved").length,1);
  assert.equal(cycle.filter(x=>x.error && x.error.code==="22023").length,1);
  console.log("PASS: private hierarchy, cycle/depth prevention, concurrent moves and tag isolation");
  // Search and history operate on the caller's own records only.
  const searchId=randomUUID();
  await rpc(a.c,"create",{p_id:searchId,p_title:"Planejamento",p_content:doc("Premiação especial")});
  assert.equal((await rpc(a.c,"search",{p_query:"premiacao"}))[0].id,searchId);
  assert.deepEqual(await rpc(b.c,"search",{p_query:"premiacao"}),[]);
  assert.deepEqual(await rpc(superAdmin.c,"search",{p_query:"premiacao"}),[]);
  assert.equal((await rpc(a.c,"search",{p_notebook:root}))[0].id,id);
  await denied(a.c,"search",{p_notebook:foreign});
  await denied(a.c,"search",{p_tags:[foreignTag]});
  const t2=randomUUID();
  await rpc(a.c,"tag",{p_action:"create",p_id:t2,p_name:"Urgente"});
  await rpc(a.c,"assign_tag",{p_id:searchId,p_expected:1,p_tag:t2,p_attach:true});
  assert.equal((await rpc(a.c,"search",{p_query:"urgente",p_tags:[t2]}))[0].id,searchId);
  assert.equal((await rpc(a.c,"search",{p_query:"Agencia"}))[0].id,id);
  const versions=await rpc(a.c,"history",{p_id:id});
  assert.equal(versions[0].revision,1);
  assert.equal((await rpc(a.c,"version",{p_id:id,p_revision:1})).title,"private A");
  await denied(superAdmin.c,"history",{p_id:id});
  await denied(b.c,"version",{p_id:id,p_revision:1});
  const before=await rpc(a.c,"read",{p_id:id});
  const restored=await rpc(a.c,"restore_version",{p_id:id,p_expected:before.revision,p_revision:1});
  assert.equal(restored.document.title,"private A");
  assert.equal(restored.document.revision,before.revision+1);
  assert.equal((await rpc(a.c,"version",{p_id:id,p_revision:before.revision})).title,before.title);
  assert.equal((await rpc(second,"restore_version",{p_id:id,p_expected:before.revision,p_revision:1})).status,"conflict");
  await denied(superAdmin.c,"restore_version",{p_id:id,p_expected:restored.document.revision,p_revision:1});
  const duplicateId=randomUUID();
  const duplicated=await rpc(a.c,"duplicate",{p_id:searchId,p_new_id:duplicateId,p_expected:2});
  assert.equal(duplicated.document.title,"Planejamento (cópia)");
  assert.deepEqual(await rpc(a.c,"document_tags",{p_id:duplicateId}),[t2]);
  assert.equal((await rpc(a.c,"duplicate",{p_id:searchId,p_new_id:duplicateId,p_expected:2})).document.id,duplicateId);
  await denied(b.c,"duplicate",{p_id:searchId,p_new_id:randomUUID(),p_expected:2});
  const templateId=randomUUID();
  const template=await rpc(a.c,"template",{p_action:"create",p_id:templateId,p_name:"Reunião",p_content:doc("Pauta")});
  assert.equal(template.template.revision,1);
  assert.equal((await rpc(a.c,"templates"))[0].id,templateId);
  assert.deepEqual(await rpc(b.c,"templates"),[]);
  await denied(superAdmin.c,"template",{p_action:"read",p_id:templateId});
  assert.equal((await rpc(a.c,"template",{p_action:"update",p_id:templateId,p_expected:1,p_name:"Reunião semanal",p_content:doc("Ações")})).template.revision,2);
  assert.equal((await rpc(second,"template",{p_action:"update",p_id:templateId,p_expected:1,p_name:"Conflito",p_content:doc("X")})).status,"conflict");
  assert.equal((await rpc(a.c,"template",{p_action:"delete",p_id:templateId,p_expected:2})).status,"deleted");
  assert.equal((await rpc(a.c,"preferences")).view_mode,"list");
  await rpc(a.c,"preferences",{p_view:"cards",p_sort:"title_asc",p_timezone:"Europe/Lisbon"});
  assert.equal((await rpc(second,"preferences")).view_mode,"cards");
  assert.equal((await rpc(b.c,"preferences")).view_mode,"list");
  console.log("PASS: owner-scoped search, version recovery, duplication, templates and preferences");
  // Rich content grammar, nested search, task IDs and unsafe payload denial.
  const taskId=randomUUID(), richId=randomUUID(), richDoc={type:"doc",content:[
   {type:"heading",attrs:{level:2},content:[{type:"text",text:"Agenda"}]},
   {type:"section",attrs:{title:"Reuniões estratégicas"},content:[{type:"taskList",content:[{type:"taskItem",attrs:{id:taskId,checked:true},content:[{type:"paragraph",content:[{type:"text",text:"Concluído",marks:[{type:"bold"}]}]}]}]}]},
   {type:"table",content:[{type:"tableRow",content:[{type:"tableCell",content:[{type:"paragraph",content:[{type:"text",text:"Link seguro",marks:[{type:"link",attrs:{href:"https://example.test/"}},{type:"color",attrs:{color:"#f0c767"}}]}]}]}]}]}
  ]};
  const rich=await rpc(a.c,"create",{p_id:richId,p_title:"",p_content:richDoc});
  assert.deepEqual(rich.content,richDoc);
  assert.equal((await rpc(second,"search",{p_query:"reunioes estrategicas"}))[0].id,richId);
  assert.equal((await rpc(a.c,"search",{p_query:"concluido"}))[0].id,richId);
  await denied(superAdmin.c,"read",{p_id:richId});
  const invalid=JSON.parse(JSON.stringify(richDoc));invalid.content[2].content[0].content[0].content[0].content[0].marks[0].attrs.href="javascript:alert(1)";
  await denied(a.c,"save",{p_id:richId,p_expected:1,p_title:"",p_content:invalid},["22023"]);
  // Explicit regression: extra and missing mark attributes must produce the intended validation error.
  for(const [index,key] of [[0,"href"],[1,"color"]]){
    const extra=JSON.parse(JSON.stringify(richDoc));
    const mark=extra.content[2].content[0].content[0].content[0].content[0].marks[index];
    mark.attrs.unexpected="denied";
    await denied(a.c,"save",{p_id:richId,p_expected:1,p_title:"",p_content:extra},["22023"]);
    delete mark.attrs.unexpected;delete mark.attrs[key];
    await denied(a.c,"save",{p_id:richId,p_expected:1,p_title:"",p_content:extra},["22023"]);
  }
  const duplicateTasks=JSON.parse(JSON.stringify(richDoc));duplicateTasks.content[1].content[0].content.push(duplicateTasks.content[1].content[0].content[0]);
  await denied(a.c,"save",{p_id:richId,p_expected:1,p_title:"",p_content:duplicateTasks},["22023"]);
  assert.deepEqual((await rpc(a.c,"read",{p_id:richId})).content,richDoc);
  console.log("PASS: structured rich content, nested search and malicious payload denial");
  const {error:blocked} = await service.from("admin_users").update({account_status:"blocked"}).eq("user_id",a.id);
  // The fixture only grants INSERT/SELECT to service_role. Test revocation through the existing authenticated RPC instead.
  if (!blocked) await denied(a.c,"read",{p_id:id});
  else {
    const { error } = await a.c.rpc("tla_security_revoke",{p_operation:"logout",p_target:a.id});
    assert.ifError(error);
    await denied(a.c,"read",{p_id:id});
  }
  console.log("PASS: real Auth/PostgREST notes isolation, concurrency, state transitions and revocation");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
