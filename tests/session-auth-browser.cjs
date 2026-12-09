"use strict";
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {chromium} = require("playwright");
const {buildSync} = require("esbuild");
const {createClient} = require("@supabase/supabase-js");

process.loadEnvFile(path.join(process.env.RUNNER_TEMP, "auth-test.env"));
const api = process.env.API_URL;
assert.equal(api, "http://127.0.0.1:54321", "This suite only runs on the disposable local stack");
const key = process.env.ANON_KEY;
const service = createClient(api, process.env.SERVICE_ROLE_KEY, {auth:{persistSession:false,autoRefreshToken:false}});
const root = path.join(__dirname, "..");
const asset = name => fs.readFileSync(path.join(root,"events",name),"utf8");
const admin = asset("admin.html");
const fragment = id => admin.match(new RegExp('<details id="'+id+'"[\\s\\S]*?</details>'))[0];
const html = '<!doctype html><html lang="pt-PT"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>Segurança e sessões</title><style>'+asset("tla-theme.css")+asset("tla-security.css")+'</style>'+
  '<main class="panel">'+fragment("security-sessions")+fragment("version-history-panel")+'</main></html>';
const history = JSON.parse(fs.readFileSync(path.join(root,"docs/changelog.json")));
const sdk = buildSync({stdin:{contents:'export {createClient} from "@supabase/supabase-js"',resolveDir:root},
  platform:"browser",format:"iife",globalName:"SupabaseQA",bundle:true,write:false}).outputFiles[0].text;
const out = path.join(root,"test-results");
fs.mkdirSync(out,{recursive:true});

async function profile(role) {
  const credentials={email:randomUUID()+"@example.test",password:randomUUID()};
  const {data,error}=await service.auth.admin.createUser({...credentials,email_confirm:true});
  assert.ifError(error);
  const created=await service.from("admin_users").insert({user_id:data.user.id,role});
  assert.ifError(created.error);
  return credentials;
}

async function openPage(context) {
  const page=await context.newPage();
  await page.route(api+"/session-test",route=>route.fulfill({contentType:"text/html",body:html}));
  await page.goto(api+"/session-test");
  await page.addScriptTag({content:sdk});
  await page.addScriptTag({content:asset("tla-changelog.js")});
  await page.addScriptTag({content:asset("tla-security.js")});
  await page.evaluate(({api,key})=>{window.client=SupabaseQA.createClient(api,key);},{api,key});
  return page;
}

async function login(page,credentials) {
  const result=await page.evaluate(async credentials=>{
    const {data,error}=await client.auth.signInWithPassword(credentials);
    if(error)throw Error(error.message);
    return data.user.id;
  },credentials);
  return result;
}
async function allowed(page) {
  return page.evaluate(async()=>{
    const {data,error}=await client.rpc("tla_session_allowed");
    if(error && !["PT401","42501"].includes(error.code))throw Error(error.message);
    return !error && data===true;
  });
}
async function devices(page) {
  return page.evaluate(async()=>{
    const {data,error}=await client.rpc("tla_security_sessions");
    if(error)throw Error(error.message);
    return data.devices;
  });
}
async function startPanel(page,id,superAdmin) {
  // Only release data is a fixture. The device panel uses the local database directly.
  await page.evaluate(({id,superAdmin,history})=>{
    const release={version:history.releases[0].version,sha:"a".repeat(40),date:null,history};
    window.TLASecurity.start({rpc:(...args)=>client.rpc(...args),
      functions:{invoke:async()=>({data:release})}},id,superAdmin);
  },{id,superAdmin,history});
}
async function main(){
  const organizer=await profile("organizer");
  const supervisor=await profile("super_admin");
  const browser=await chromium.launch();
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"tla-profile-"));
  let persistent=await chromium.launchPersistentContext(directory,{viewport:{width:1440,height:900}});
  try{
    const pages=[await openPage(persistent)];
    for(let i=1;i<5;i++)pages.push(await openPage(await browser.newContext()));
    const ids=await Promise.all(pages.map(page=>login(page,organizer)));
    assert.equal(new Set(ids).size,1);
    assert.equal((await devices(pages[0])).filter(d=>d.status==="active").length,5);
    const extraTab=await openPage(persistent);
    assert.equal(await allowed(extraTab),true);
    assert.equal((await devices(extraTab)).length,5);
    for(const page of pages){
      assert.equal(await page.evaluate(async()=>!(await client.auth.refreshSession()).error),true);
      assert.equal(await allowed(page),true);
    }
    await persistent.close();
    persistent=await chromium.launchPersistentContext(directory,{viewport:{width:1440,height:900}});
    pages[0]=await openPage(persistent);
    assert.equal(await allowed(pages[0]),true);
    const operator=await openPage(await browser.newContext({viewport:{width:390,height:844},isMobile:true}));
    const superId=await login(operator,supervisor);
    await startPanel(pages[0],ids[0],false);
    assert.equal(await pages[0].locator("#version-history-panel").isVisible(),true);
    await pages[0].locator("#security-sessions summary").first().click();
    await pages[0].getByText("5 sessões ativas",{exact:true}).waitFor();
    await pages[0].screenshot({path:path.join(out,"v56-sessions-desktop.png")});
    await startPanel(operator,superId,true);
    const panel=operator.locator("#version-history-panel");
    assert.equal(await panel.evaluate(n=>n.open),false);
    await panel.locator("summary").first().click();
    const search=panel.getByRole("searchbox");
    await search.fill("5.6.0");
    await panel.getByText("1 atualização encontrada",{exact:true}).waitFor();
    await operator.screenshot({path:path.join(out,"v56-history-mobile.png")});
    await search.fill("zz-unknown-zz");
    await panel.getByText("Nenhuma atualização corresponde à pesquisa.").waitFor();
    await operator.setViewportSize({width:320,height:780});
    assert.equal(await operator.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    const target=(await devices(pages[1])).find(d=>d.current).id;
    const verify=await pages[0].evaluate(async()=>{
      // The Edge function allows the deployed site's Origin. Node invokes it below
      // as a server client so that localhost is never added to production CORS.
      const {data}=await client.auth.getSession();
      return {authorization:"Bearer "+data.session.access_token};
    });
    const request=(body)=>fetch(api+"/functions/v1/tla-security",{method:"POST",
      headers:{...verify,apikey:key,"Content-Type":"application/json"},body:JSON.stringify(body)});
    const check=await request({action:"history"});
    assert.equal(check.status,403);
    const simple=await request({action:"organizer-history"});
    assert.equal(simple.status,200);
    const organizerPayload=await simple.json();
    assert.deepEqual(Object.keys(organizerPayload),["releases"]);
    for(const entry of organizerPayload.releases)assert.deepEqual(Object.keys(entry).sort(),["date","summary","version"]);
    const operation={action:"verify",operation:"revoke_one",target};
    assert.equal((await request({...operation,password:"incorrect-fixture"})).status,403);
    const response=await request({...operation,password:organizer.password});
    assert.equal(response.status,200);
    const {proof}=await response.json();
    assert.ok(proof);
    assert.equal((await devices(pages[0])).filter(d=>d.status==="active").length,5);
    const revoked=await pages[0].evaluate(async({target,proof})=>{
      const {data,error}=await client.rpc("tla_security_revoke",{p_operation:"revoke_one",p_target:target,p_proof:proof});
      if(error)throw Error(error.message);
      return data;
    },{target,proof});
    assert.equal(revoked,1);
    assert.equal(await allowed(pages[1]),false);
    assert.equal(await allowed(operator),true);
    await pages[2].evaluate(()=>client.auth.signOut({scope:"local"}).then(r=>{if(r.error)throw Error(r.error.message);}));
    for(const i of [0,3,4])assert.equal(await allowed(pages[i]),true);
    console.log("Five independent profiles, shared tab, independent token renewal, persistent restart, local logout, password confirmation and remote revocation passed.");
  }finally{await persistent.close();await browser.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
