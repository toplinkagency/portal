"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name),"utf8");

test("V4.9.2: admin event cards start closed after hard reload",()=>{
  const admin=read("events/admin.html");
  assert.match(admin,/card\.dataset\.v481Collapsed="true"/);
  assert.match(admin,/expand\.textContent="Gerir evento"/);
  assert.match(admin,/expand\.setAttribute\("aria-expanded","false"\)/);
  assert.match(admin,/expand\.textContent=next\?"Gerir evento":"Recolher evento"/);
  assert.doesNotMatch(admin,/card\.dataset\.v481Collapsed="false";/);
  const css=read("events/tla-v49.css");
  assert.match(css, /\.event-card\[data-v481-collapsed="true"\] > :not\(h3\):not\(\.v481-event-toolbar\)/);
});

test("V4.9.2: reusable design > mascot settings reports live published inventory",()=>{
  const source=read("events/tla-v49-admin.js");
  assert.doesNotThrow(()=>new vm.Script(source));
  assert.match(source,/el\("summary","Atualizar design"\)/);
  assert.match(source,/el\("summary",undefined,"v492-mascot-header"\)/);
  assert.match(source,/el\("span","Mascote"\)/);
  assert.match(source,/\.list\("",\{limit:100,offset,sortBy:/);
  assert.match(source,/function normalizePoseName\(original\)/);
  assert.match(source,/state\.textContent=count\+" pose"/);
  assert.match(source,/action\.textContent=count\?"Adicionar \/ atualizar poses"/);
  assert.match(source,/await refreshPoses\(\)/);
});

test("V4.9.2: banner is optional and its published state persists",()=>{
  const source=read("events/tla-v49-admin.js");
  const css=read("events/tla-v49.css");
  assert.match(source,/Upload banner evento/);
  assert.match(source,/Por publicar · Opcional/);
  assert.match(source,/Publicado/);
  assert.match(source,/setBadge\(Boolean\(remotePath\)\)/);
  assert.match(source,/setBadge\(true\)/);
  assert.match(source,/setBadge\(false\)/);
  assert.match(css,/\.v492-banner-state\[data-status="published"\]/);
  assert.match(css,/\.v492-banner-state\[data-status="optional"\]/);
});

test("V4.9.2: mobile catalog has two readable columns, one on narrow devices",()=>{
  const css=read("events/tla-v49.css");
  const page=read("events/index.html");
  assert.match(css,/@media\(min-width:360px\) and \(max-width:780px\)/);
  assert.match(css,/#catalog \.catalog-grid\{\s*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css,/@media\(max-width:359px\)/);
  assert.match(css,/#catalog \.catalog-grid\{grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css,/-webkit-line-clamp:3/);
  assert.match(page,/description\.className = "catalog-description"/);
  assert.match(page,/title\.title = event\.name/);
  // V4.9.8: the accessible name belongs to the single full-card link.
  assert.match(page,/card\.setAttribute\("aria-label","Abrir evento: "/);
  assert.match(page,/const link = document\.createElement\("span"\)/);
});

test("V4.9.2: event overview and prize typography retain centered hierarchy",()=>{
  const css=read("events/tla-v49.css");
  assert.match(css,/#content > \.card:first-child\{/);
  assert.match(css,/#content \.event-title\{\s*text-align:center/);
  assert.match(css,/#content \.event-description\{\s*text-align:center/);
  assert.match(css,/#content \.meta-cell\{[\s\S]*?text-align:center/);
  assert.match(css,/#content #event-prizes:not\(\[hidden\]\)/);
  assert.match(css,/#content #event-prizes \.detail-content\{[\s\S]*?text-align:center/);
  assert.match(css,/\.hero:has\(\.tla-v49-mascot\)/);
});
