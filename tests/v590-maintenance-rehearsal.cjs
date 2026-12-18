"use strict";
// Run only in the disposable Auth/PostgREST job, after the other suites.
const assert = require("node:assert/strict");
const path = require("node:path");
const {randomUUID} = require("node:crypto");
const {createClient} = require("@supabase/supabase-js");
const {chromium} = require("playwright");
const mount = require("./v590-maintenance-view.cjs");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api = "http://127.0.0.1:54321";
assert.equal(process.env.API_URL,api);
const options = {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const client = () => createClient(api,process.env.ANON_KEY,options);
const admin = client(), visitor = client();
const credentials = {email:randomUUID()+"@example.test",password:randomUUID()};
async function setup() {
  const local = createClient(api,process.env.SERVICE_ROLE_KEY,options);
  const created = await local.auth.admin.createUser({...credentials,email_confirm:true});
  assert.ifError(created.error);
  const id = created.data.user.id;
  assert.ifError((await local.from("admin_users").insert({user_id:id,role:"super_admin"})).error);
  assert.ifError((await admin.auth.signInWithPassword(credentials)).error);
  return id;
}
async function status(c,name,params) {
  const {data,error} = await c.rpc(name,params);
  assert.ifError(error);
  return data;
}
const publicMode = async () => (await status(visitor,"tla_operational_public_status")).mode;
const read = () => status(admin,"tla_operational_admin_status");
const notes = () => admin.rpc("tla_notes_unread_count");
async function run() {
  const id = await setup();
  const before = await read();
  assert.ok(before.states.every(row=>row.effective==="online"));
  assert.equal(await publicMode(),"online");
  assert.ifError((await notes()).error);
  const browser = await chromium.launch({headless:true});
  const page = await browser.newPage({timezoneId:"Europe/Lisbon",viewport:{width:390,height:844}});
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror",error=>errors.push(error.message));
  let mutations = 0, proofs = 0;
  try {
    await mount(page);
    // Browser transport is limited to the caller's loopback client. No service key reaches the page.
    await page.exposeFunction("localRpc",async (name,args)=>{
      assert.ok(["tla_session_touch","tla_operational_admin_status","tla_operational_change"].includes(name));
      if (name==="tla_operational_change") mutations++;
      const {data,error} = await admin.rpc(name,args);
      return {data,error:error && {code:error.code}};
    });
    await page.exposeFunction("localVerify",async (name,{body})=>{
      assert.equal(name,"tla-security");
      assert.equal(body.operation,"maintenance_change");
      assert.equal(body.target,id);
      const {data,error} = await admin.functions.invoke(name,{body});
      if (error) console.error("Local verification rejected",error.context?.status);
      if (data?.proof) proofs++;
      return {data,error:!!error};
    });
    await page.evaluate(user=>{
      window.TLAChangelog = {start(){},stop(){}};
      const db = {rpc:window.localRpc,functions:{invoke:window.localVerify}};
      window.TLASecurity.start(db,user,true);
      window.TLA_MAINTENANCE.start(db,user,true);
    },id);
    const quick = page.locator("#v590-quick-emergency");
    const global = page.locator("#v590-section-global");
    const events = page.locator("#v590-section-events_public");
    const password = page.locator("#security-dialog input[name=password]");
    const ready = () => page.waitForFunction(()=>!document.querySelector("#v590-quick-emergency").disabled);
    const submit = async (card,reason) => {
      await card.locator('[name="reason"]').fill(reason);
      page.once("dialog",dialog=>dialog.accept());
      await card.locator('[type="submit"]').click();
      await password.waitFor();
    };
    const confirm = async (card,reason) => {
      const expected = mutations+1;
      await submit(card,reason);
      await password.fill(credentials.password);
      await page.locator("#security-dialog [type=submit]").click();
      await password.waitFor({state:"hidden"});
      await ready();
      assert.equal(proofs,expected);
      assert.equal(mutations,expected);
      assert.equal(await card.locator('[name="reason"]').inputValue(),"");
      assert.equal((await read()).history[0].reason,reason);
    };
    await ready();
    await page.locator("#v590-maintenance > summary").click();
    await quick.click();
    await submit(global,"Cancelar antes de aplicar");
    await page.keyboard.press("Escape");
    await ready();
    assert.equal(mutations,0);
    assert.equal(await publicMode(),"online");
    await confirm(global,"Exercício de emergência isolado");
    assert.equal(await publicMode(),"emergency");
    assert.equal((await notes()).error?.code,"PT503");
    assert.equal((await status(admin,"tla_operational_module_status",{p_module:"financeiro"})).mode,"emergency");
    assert.equal((await read()).states.find(row=>row.module==="global").auto_resume,false);
    assert.match(await quick.textContent(),/reposição/);
    await quick.click();
    await confirm(global,"Reposição manual");
    assert.equal(await publicMode(),"online");
    assert.ifError((await notes()).error);
    console.log("PASS isolated browser + Auth + Edge + PostgREST: cancel, emergency, blocked requests, manual recovery, audit");
    await events.locator("summary").click();
    await events.locator("select").selectOption("maintenance");
    await events.getByRole("switch").click();
    await events.locator('[name="ends_at"]').evaluate(input=>{
      const end = new Date(Date.now()+3600000);
      input.value = new Date(end.getTime()-end.getTimezoneOffset()*60000).toISOString().slice(0,16);
      input.dispatchEvent(new Event("input",{bubbles:true}));
    });
    await confirm(events,"Programar reativação");
    assert.equal(await publicMode(),"maintenance");
    const current = async () => (await read()).states.find(row=>row.module==="events_public");
    assert.ok((await current()).auto_resume);
    assert.ok(await events.getByRole("switch").isChecked());
    await events.getByRole("switch").click();
    await confirm(events,"Desligar reativação");
    assert.equal((await current()).auto_resume,false);
    assert.equal(await events.getByRole("switch").isChecked(),false);
    await events.locator("select").selectOption("online");
    await confirm(events,"Terminar manutenção");
    assert.equal(await publicMode(),"online");
    assert.ok((await read()).states.every(row=>row.effective==="online"));
    assert.deepEqual(errors,[]);
    console.log("PASS persisted reactivation on/off, restored online, five single-use proofs for five changes");
  } catch (error) {
    console.error("Isolated rehearsal:",{proofs,mutations,errors,
      status:await page.locator("#v590-feedback").textContent(),
      security:await page.locator("#security-dialog [role=status]").textContent(),
      controls:await page.locator(".v590-notice").allTextContents()});
    throw error;
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
