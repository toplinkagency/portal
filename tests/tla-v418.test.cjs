"use strict";
const expectedRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");

test("V4.18 Android: focus only follows user intent in public forms",()=>{
  const registration=read("events/tla-v411-registration.js");
  const lookup=read("events/tla-v413-lookup.js");
  const waitlist=read("events/tla-v47-waitlist.js");
  assert.doesNotMatch(registration,/form\.querySelector\("#registration-name"\)[\s\S]{0,100}\.focus\(/);
  assert.doesNotMatch(lookup,/if\(details\.open\)\{void initWidget\(\);input\.focus/);
  assert.doesNotMatch(lookup,/setResultMode\(false\);[\s\S]{0,130}input\.focus\(\{preventScroll:true\}\)/);
  assert.match(waitlist,/form\.addEventListener\("focusin",event=>/);
  assert.match(waitlist,/if\(!details\.open\)\{/);
  assert.doesNotMatch(waitlist,/if\(details\.open\)initCaptcha\(\)/);
  assert.match(waitlist,/captchaStarting=false/);
});
test("V4.18 Android: existing backend, confirmation and anti-bot rules stay unchanged",()=>{
  const waitlist=read("events/tla-v47-waitlist.js");
  const registration=read("events/tla-v411-registration.js");
  const lookup=read("events/tla-v413-lookup.js");
  assert.match(waitlist,/window\.turnstile/);
  assert.match(waitlist,/verifiedAt>240000/);
  assert.match(waitlist,/token\|\|Date\.now\(\)-verifiedAt>240000/);
  assert.match(registration,/window\.TLA_V411_REGISTRATION=Object\.freeze/);
  assert.match(lookup,/window\.TLA_V413_LOOKUP=Object\.freeze/);
  assert.match(lookup,/ENDPOINT="https:\/\/zuhozwndujsnnxkrcopk\.supabase\.co\/functions\/v1\/tla-lookup-registration"/);
});
test("V4.18 Android: mobile CSS is last, with scoped breakpoint and no global reset",()=>{
  const html=read("events/admin.html");
  const css=read("events/tla-v418-mobile.css");
  assert.ok(html.includes('tla-v418-mobile.css?v='+expectedRelease+'"'));
  assert.ok(html.lastIndexOf('tla-v418-mobile.css')>html.lastIndexOf('tla-v417-notifications.css'));
  assert.match(css,/@media \(max-width: 760px\)/);
  assert.match(css,/@media \(max-width: 365px\)/);
  assert.match(read("events/tla-admin-header.css"),/min-height:44px/);
  assert.match(css,/#admin-panel \.v49-advanced-groups \.v498-group-item/);
  assert.match(css,/#admin-panel \.v497-toolbar-actions/);
  assert.match(css,/#admin-panel #v496-notifications-panel/);
  assert.match(css,/focus-visible/);
  assert.match(css,/#admin-panel \.v49-advanced-groups/);
});
test("V4.18 Android: button refresh icon appears exactly once",()=>{
  const html=read("events/admin.html");
  const notice=read("events/tla-v496-notifications.js");
  const css=read("events/tla-v418-mobile.css");
  assert.match(html,/refresh\.textContent = "Atualizar"/);
  assert.doesNotMatch(html,/refresh\.textContent = "↻ Atualizar"/);
  assert.match(notice,/button\.prepend\(svg\)/);
  assert.match(css,/button::before/);
});
