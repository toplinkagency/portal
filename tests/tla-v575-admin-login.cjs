"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
const source=fs.readFileSync(path.resolve(__dirname,"../events/admin.html"),"utf8");
const form=source.match(/<form id="login-form">[\s\S]*?<\/form>/)?.[0];
const mode=source.match(/<script id="tla-login-mode">[\s\S]*?<\/script>/)?.[0];
const start=source.indexOf('$("login-form").addEventListener(');
const end=source.indexOf('$("first-password-form").addEventListener(',start);
assert.ok(form&&mode&&start>=0&&end>start,"Real login form and handlers must exist");
const submit=source.slice(start,end);
const mock=String.raw`
const $=id=>document.getElementById(id);
window.calls=[];
const supabase={
 auth:{
  async signInWithPassword(body){calls.push({route:"email",body});return {data:{user:{id:"super-fixture"}},error:null};},
  async setSession(body){calls.push({route:"session"});return {data:{user:{id:"organizer-fixture"}},error:null};}
 },
 functions:{async invoke(name,options){calls.push({route:name,body:options.body});return {data:{success:true,access_token:"fixture",refresh_token:"fixture"},error:null};}}
};
async function verifyAdministrator(user){calls.push({route:"verify",id:user.id});}
function showLogin(message){$("login-message").textContent=message;}
`;
const fixture="<!doctype html><html lang='pt'><body>"+form+mode+"<script>"+mock+submit+"</script></body></html>";
(async()=>{
 for(const [name,engine] of [["chromium",chromium],["firefox",firefox],["webkit",webkit]]){
  const browser=await engine.launch();
  try{
   const page=await browser.newPage();
   await page.route("http://127.0.0.1:8765/__tla_login_fixture",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:fixture}));
   await page.goto("http://127.0.0.1:8765/__tla_login_fixture");
   const state=()=>page.evaluate(()=>({mode:document.getElementById("login-method").value,email:{disabled:document.getElementById("email").disabled,required:document.getElementById("email").required,visible:!document.getElementById("super-email-field").hidden,willValidate:document.getElementById("email").willValidate},username:{disabled:document.getElementById("login-username").disabled,required:document.getElementById("login-username").required,visible:!document.getElementById("organizer-username-field").hidden,willValidate:document.getElementById("login-username").willValidate}}));
   const organizer={mode:"organizer",email:{disabled:true,required:false,visible:false,willValidate:false},username:{disabled:false,required:true,visible:true,willValidate:true}};
   const superMode={mode:"super",email:{disabled:false,required:true,visible:true,willValidate:true},username:{disabled:true,required:false,visible:false,willValidate:false}};
   assert.deepEqual(await state(),organizer);
   // Simulate stale invalid autofill in the inactive email input.
   await page.evaluate(()=>document.getElementById("email").value="qa_bad_email");
   await page.locator("#login-username").fill("QA_USER");
   await page.locator("#password").fill("fixture-password");
   assert.equal(await page.locator("#login-form").evaluate(f=>f.checkValidity()),true);
   await page.locator("#login-button").click();
   await page.waitForFunction(()=>window.calls.some(x=>x.route==="verify"));
   assert.deepEqual(await page.evaluate(()=>window.calls),[{route:"tla-admin-login",body:{username:"qa_user",password:"fixture-password"}},{route:"session"},{route:"verify",id:"organizer-fixture"}]);
   assert.equal(await page.locator("#password").inputValue(),"");
   await page.locator("#login-method").selectOption("super");
   assert.deepEqual(await state(),superMode);
   await page.locator("#password").fill("fixture-password");
   assert.equal(await page.locator("#email").evaluate(i=>i.validity.typeMismatch),true);
   await page.locator("#login-button").click();
   assert.equal(await page.evaluate(()=>window.calls.length),3,"Invalid email must not submit");
   await page.locator("#email").fill("qa@example.test");
   await page.locator("#login-button").click();
   await page.waitForFunction(()=>window.calls.length===5);
   assert.deepEqual(await page.evaluate(()=>window.calls.slice(3)),[{route:"email",body:{email:"qa@example.test",password:"fixture-password"}},{route:"verify",id:"super-fixture"}]);
   await page.evaluate(()=>document.getElementById("login-form").reset());
   await page.waitForFunction(()=>document.getElementById("email").disabled);
   assert.deepEqual(await state(),organizer);
   await page.locator("#login-method").selectOption("super");
   await page.reload();
   assert.deepEqual(await state(),organizer);
   console.log(name+": administrative login default, validation, routes, reset and reload PASS");
  }finally{await browser.close();}
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
