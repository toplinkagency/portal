"use strict";
const fs=require("node:fs");
const vm=require("node:vm");
const assert=require("node:assert/strict");
const read=p=>fs.readFileSync(p,"utf8");
const page=read("events/index.html");
const admin=read("events/admin.html");
const edit=read("events/tla-v4-admin.js");
const workflow=read(".github/workflows/tla-quality.yml");
function extract(start,end) {
  const a=page.indexOf(start),b=page.indexOf(end,a);
  assert.ok(a>=0&&b>a, "Missing function source: "+start);
  return page.slice(a,b);
}
const feeFn=extract("function feeNoticeText(event) {","function updatePublicFeeNotice()");
const timeFn=extract("function formatGroupTime(stamp,timeZone) {","function formatDateTime(");
const feeNoticeText=vm.runInNewContext(feeFn+"\nfeeNoticeText");
const formatGroupTime=vm.runInNewContext(timeFn+"\nformatGroupTime");
assert.equal(feeNoticeText({registration_fee_coins:20000}),
  "Taxa de inscrição 20k! O pagamento é combinado com o organizador!");
assert.equal(feeNoticeText({registration_fee_coins:null}),"");
assert.equal(feeNoticeText({}),"");
assert.equal(feeNoticeText({registration_fee_coins:15000}),
  "Taxa de inscrição 15k! O pagamento é combinado com o organizador!");
assert.equal(formatGroupTime("2026-12-09T22:00:00.000Z","America/Sao_Paulo"),"19:00 BRT");
assert.match(page,/const visible=Boolean\(currentEvent && category==="public" && roundId &&\s*feeNoticeText\(currentEvent\)\)/);
assert.match(page,/const total = Number\(slots\?\.total\) \|\| 0;/);
assert.match(page,/available \+ "\/" \+ total \+ " vaga\(s\)"/);
assert.match(admin,/<option value="">Desativada \(sem taxa\)<\/option>/);
assert.match(edit,/const fees=\[\["","Desativada \(sem taxa\)"\]/);
assert.match(admin,/const feeK = selectedFee === ""\s*\?\s*null/);
assert.match(admin,/p_registration_fee_coins: feeK === null \? null : feeK \* 1000/);
assert.match(workflow,/uses: actions\/checkout@v5/);
assert.match(workflow,/uses: actions\/setup-node@v5/);
assert.doesNotMatch(workflow,/actions\/(checkout|setup-node)@v4/);
console.log("V4.6 fee optional, exact message, time-only dropdown and GitHub Node 24 actions: PASS");
