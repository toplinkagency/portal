"use strict";
const fs=require("node:fs");
const assert=require("node:assert/strict");
const read=x=>fs.readFileSync(x,"utf8");
const page=read("events/index.html");
const admin=read("events/admin.html");
const editor=read("events/tla-v4-admin.js");
const ci=read(".github/workflows/tla-quality.yml");

function extract(name,nextName){
  const begin=page.indexOf("function "+name+"(");
  const end=page.indexOf("function "+nextName+"(",begin);
  assert(begin>=0&&end>begin,"missing function "+name);
  return page.slice(begin,end);
}
const formatGroupTime=new Function(extract("formatGroupTime","formatDateTime")+
  "\nreturn formatGroupTime;")();
assert.equal(formatGroupTime("2026-12-11T22:00:00.000Z","America/Sao_Paulo"),
  "19:00 BRT","dropdown contains group time, not the event date");
assert.match(page,/formatGroupTime\(round\.start_time,event\.timezone\)/);
assert.match(page,/const total = Number\(slots\?\.total\) \|\| 0;/);
assert.match(page,/available \+ "\/" \+ total \+ " vaga\(s\) livres"/);

const feeNoticeText=new Function(extract("feeNoticeText","updatePublicFeeNotice")+
  "\nreturn feeNoticeText;")();
assert.equal(feeNoticeText({registration_fee_coins:null}),"",
  "fee-free events must not show warnings");
assert.equal(feeNoticeText({}),"");
assert.equal(feeNoticeText({registration_fee_coins:20000}),
  "Taxa de inscrição Público: 20k moedas Poppo. O pagamento é combinado com o organizador; este portal NÃO processa nem confirma pagamentos.");
assert.match(page,/category==="public" && roundId && message/,
  "the fee appears only for public users after a selected group");
assert.match(page,/inline\.hidden=!visible/);
assert.match(page,/final\.hidden=!visible/);

assert.match(admin,/<option value="">Desativada — sem taxa de inscrição<\/option>/);
assert.match(admin,/const feeK = selectedFee === ""\s*\?\s*null/);
assert.match(admin,/p_registration_fee_coins: feeK === null \? null : feeK \* 1000/);
assert.match(editor,/Desativada — sem taxa de inscrição/);
assert.match(editor,/let feeCoins=null/);
assert.match(ci,/actions\/checkout@v6/);
assert.match(ci,/actions\/setup-node@v6/);
assert.doesNotMatch(ci,/actions\/(?:checkout|setup-node)@v4/);
console.log("TLA V4.5.1: optional fee, concise group time/count, exact public notice and Node24 CI: PASS");
