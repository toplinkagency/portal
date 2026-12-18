"use strict";
const assert = require("node:assert/strict");
const { chromium, firefox, webkit } = require("playwright");
const mount = require("./v590-maintenance-view.cjs");
const modules = ["global","events_public","events_admin","financeiro","notes","automation","admin_access"];

async function run(engine) {
  const browser = await engine.launch({headless:true});
  const page = await browser.newPage({viewport:{width:1366,height:850}});
  const errors = [];
  page.on("pageerror",error=>errors.push(error.message));
  page.setDefaultTimeout(7500);
  try {
    await mount(page);
    await page.evaluate(scopes => {
      const now = Date.now;
      window.offset = 0;
      Date.now = () => now()+window.offset;
      window.calls = window.writes = 0;
      window.response = "ok";
      window.snapshot = {states:scopes.map(module=>({module,mode:"online",effective:"online",revision:1,
        title:"Aviso",message:"Mensagem",auto_resume:false})),history:[]};
      window.api = {rpc:async name=>{
        if (name !== "tla_operational_admin_status") { window.writes++; throw Error("Unexpected write"); }
        window.calls++;
        if (window.response === "failure") return {error:{code:"503"}};
        if (window.response === "pending") return new Promise(resolve=>{
          window.finish=()=>{delete window.finish;resolve({data:structuredClone(window.snapshot)});};
        });
        return {data:structuredClone(window.snapshot)};
      }};
      window.TLA_MAINTENANCE.start(window.api,"synthetic",true);
    },modules);
    const panel = page.locator("#v590-maintenance");
    const quick = page.locator("#v590-quick-emergency");
    const refresh = page.locator("#v590-refresh");
    const global = page.locator("#v590-section-global");
    const events = page.locator("#v590-section-events_public");
    const reason = global.locator('[name="reason"]');
    const toggle = events.getByRole("switch");
    const state = page.locator("#v590-quick-state");
    const ready = () => page.waitForFunction(()=>document.querySelector("#v590-quick-state").dataset.level==="normal" &&
      !document.querySelector("#v590-refresh").disabled);
    const finish = async () => {
      await page.waitForFunction(()=>typeof window.finish==="function");
      await page.evaluate(()=>window.finish());
      await ready();
    };
    const fits = async width => {
      await page.setViewportSize({width,height:850});
      assert.ok(await panel.evaluate(n=>[n,...n.querySelectorAll("form,input,button,summary,textarea,select")].every(e=>{
        const r=e.getBoundingClientRect();
        return r.width===0 || (r.left>=-1 && r.right<=innerWidth+1);
      })),engine.name()+" at "+width+"px");
    };
    await ready();
    assert.equal(await panel.evaluate(e=>e.open),false);
    assert.match(await page.locator("#v590-last-check").textContent(),/ \(Portugal\)$/);
    await panel.locator(":scope > summary").click();
    assert.equal(await panel.locator(".v590-section").count(),7);
    assert.equal(await panel.locator(".v590-section[open]").count(),0);
    assert.equal(await panel.locator("form:visible").count(),0);
    await page.evaluate(()=>{window.response="pending";});
    await refresh.click();
    await page.waitForFunction(()=>typeof window.finish==="function");
    await page.evaluate(()=>document.querySelector("#v590-refresh").onclick());
    assert.equal(await page.evaluate(()=>window.calls),2);
    assert.ok(await quick.isDisabled());
    assert.ok(await page.locator("#v590-cards").evaluate(n=>n.inert));
    await finish();
    await quick.click();
    assert.equal(await global.locator("select").inputValue(),"emergency");
    assert.ok(await reason.evaluate(n=>n===document.activeElement));
    assert.equal(await global.locator('[name="auto_resume"]').isVisible(),false);
    assert.match(await global.locator(".v590-hint").textContent(),/manual/);
    await reason.fill("Rascunho preservado");
    await events.locator("summary").focus();
    await page.keyboard.press("Enter");
    assert.equal(await events.locator('[name="auto_resume"]').isVisible(),false);
    for (const mode of ["notice","read_only","maintenance"]) {
      await events.locator("select").selectOption(mode);
      await toggle.click();
      assert.ok(await toggle.isChecked());
      assert.ok(await events.locator('[name="ends_at"]').evaluate(n=>n.required));
      await toggle.press("Space");
      assert.equal(await toggle.isChecked(),false);
      assert.equal(await events.locator('[name="ends_at"]').evaluate(n=>n.required),false);
    }
    await events.locator(".v590-switch span").click();
    assert.ok(await toggle.isChecked());
    for (const width of [1440,768,390,320]) await fits(width);
    const box = await toggle.boundingBox();
    assert.ok(box.width<=48 && box.height<=30);
    await events.locator("select").selectOption("emergency");
    assert.equal(await events.locator('[name="auto_resume"]').isVisible(),false);
    assert.equal(await events.locator('[name="auto_resume"]').isChecked(),false);
    await page.evaluate(()=>{window.response="failure";});
    await refresh.click();
    await page.waitForFunction(()=>document.querySelector("#v590-quick-state").textContent==="Não confirmado");
    assert.equal(await reason.inputValue(),"Rascunho preservado");
    assert.ok(await global.locator('[type="submit"]').isDisabled());
    assert.equal(await page.locator("#v590-cards").evaluate(n=>n.inert),false);
    await page.evaluate(()=>{window.response="ok";});
    await refresh.click();
    await ready();
    assert.equal(await reason.inputValue(),"Rascunho preservado");
    assert.equal(await page.evaluate(()=>window.calls),4);
    await panel.locator(":scope > summary").click();
    await page.evaluate(()=>{window.offset=301000;document.dispatchEvent(new Event("visibilitychange"));});
    assert.equal(await state.textContent(),"Informação desatualizada");
    assert.equal(await quick.isDisabled(),true);
    await page.evaluate(()=>{window.response="pending";});
    await panel.locator(":scope > summary").click();
    await page.waitForFunction(()=>typeof window.finish==="function");
    assert.equal(await page.evaluate(()=>window.calls),5);
    assert.equal(await page.locator("#v590-cards").evaluate(n=>n.inert),false);
    await reason.fill("Escrito durante a atualização");
    await finish();
    assert.equal(await reason.inputValue(),"Escrito durante a atualização");
    assert.ok(await quick.isEnabled());
    await page.evaluate(()=>{window.offset+=301000;window.snapshot.states[0].revision++;document.dispatchEvent(new Event("visibilitychange"));});
    await finish();
    assert.ok(await global.locator(".v590-conflict").isVisible());
    assert.equal(await reason.inputValue(),"Escrito durante a atualização");
    assert.ok(await global.locator('[type="submit"]').isDisabled());
    page.once("dialog",d=>d.dismiss());
    await global.locator(".v590-conflict button").click();
    assert.equal(await reason.inputValue(),"Escrito durante a atualização");
    page.once("dialog",d=>d.accept());
    await global.locator(".v590-conflict button").click();
    assert.equal(await reason.inputValue(),"");
    assert.ok(await quick.isEnabled());
    assert.equal(await events.locator("select").inputValue(),"emergency");
    await refresh.click();
    await page.waitForFunction(()=>typeof window.finish==="function");
    await page.evaluate(()=>{window.TLA_MAINTENANCE.start(window.api,"other",false);window.finish();});
    assert.equal(await panel.isVisible(),false);
    assert.equal(await panel.locator("form").count(),0);
    assert.equal(await page.evaluate(()=>window.writes),0);
    assert.deepEqual(errors,[]);
    console.log("PASS",engine.name(),"layout, switches, expiry, drafts, conflicts, session isolation");
  } catch (error) {
    console.error(engine.name(),errors,await page.locator("#v590-feedback").textContent());
    throw error;
  } finally { await browser.close(); }
}
(async()=>{for(const engine of [chromium,firefox,webkit]) await run(engine);})().catch(error=>{console.error(error);process.exitCode=1;});
