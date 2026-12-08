"use strict";
const fs=require("node:fs");
const assert=require("node:assert/strict");
const read=p=>fs.readFileSync(p,"utf8");
const admin=read("events/admin.html");
const publicPage=read("events/index.html");
const publicLayout=read("events/tla-v42-public.js");
const waiting=read("events/tla-v47-waitlist.js");
const adminWaiting=read("events/tla-v47-admin.js");
const quick=read("events/tla-v42-admin.js");
const css=read("events/tla-v471.css");
const sql=read("supabase/v4/006_events_v471.sql");
const exp=require("../events/tla-v471-export.js");

// Header & collapsed panels: overriding legacy min-height:290px and
// padding-right:320px must be explicit, not inferred from default HTML.
assert.match(css,/#admin-panel > details\.v47-top-section:first-child/);
assert.match(css,/min-height:0!important/);
assert.match(css,/padding-right:15px!important/);
assert.match(css,/@media\(max-width:760px\)/);
assert.match(css,/body > header\{[\s\S]*?display:grid!important/);
assert.match(css,/grid-template-columns:minmax\(0,1fr\)/);
assert.match(css,/\.v47-profile-dropdown\{[\s\S]*?left:0!important/);
assert.match(css,/background-image:linear-gradient/);
assert.match(admin,/href="\.\/tla-v471\.css(?:\?v=[0-9.]+(?:-(?:alpha|beta|rc)\.\d+)?)?"/);
assert.match(admin,/(?:href|src)="\.\/tla-v471-export\.js(?:\?v=[0-9.]+(?:-(?:alpha|beta|rc)\.\d+)?)?"/);
assert.match(admin,/<details id="accounts-panel" class="panel v47-top-section" hidden>/);
assert.match(admin,/<details id="events-section" class="panel v47-top-section">/);
assert.match(admin,/id="admin-profile-menu"/);
assert.match(admin,/Alterar nome ou palavra-passe/);

// Public prizes render above groups, even after dynamic page reordering.
const prizePos=publicPage.indexOf('<section id="event-prizes"');
const groupPos=publicPage.indexOf("<h2>Grupos e disponibilidade</h2>");
assert.ok(prizePos>0&&prizePos<groupPos);
assert.match(publicPage,/summary\.append\(element\("span","prize-preview",first\.trim\(\)\)\)/);
assert.match(publicLayout,/const prizeSection=\$\("event-prizes"\)/);
assert.match(publicLayout,/placeAfter\(notice,prizeSection\)/);
assert.match(publicLayout,/placeAfter\(prizeSection\|\|notice,groupsSection\)/);

// Waitlist: one prominent CTA and a clear full status, avoiding repetitive copy.
assert.match(css,/border:2px solid #e6b961!important/);
assert.match(waiting,/Quero entrar na fila/);
assert.match(waiting,/VAGAS ESGOTADAS/);
assert.match(waiting,/v471-waitlist-badge/);
assert.match(waiting,/A lista de espera respeita a ordem de inscrição/);
const togglePos=quick.indexOf('if (queueToggle) buttons.append(queueToggle);');
const deletePos=quick.indexOf('legacy draft-only delete action was retired');
assert.ok(togglePos>=0 && deletePos>togglePos, "Waiting-list toggle immediately precedes deletion");

// Legacy payment uses event fee only as a CURRENT administrative reference.
assert.match(admin,/registration\.current_public_fee_coins/);
assert.match(admin,/valor histórico não registado/);
assert.match(sql,/'current_public_fee_coins'/);
assert.match(sql,/coalesce\(v_fee,v_current_fee\)/);
assert.match(sql,/'current_event_setting_historical_fee_not_recorded'/);
assert.doesNotMatch(sql,/UPDATE public\.registrations SET public_fee_coins_at_registration/);

// Native WhatsApp bold, sort by group/position, no pending participant in
// public text, and private CSV protected from spreadsheet-formula injection.
const participants=[
 {participant_name:"João",poppo_id:"1002",category:"public",
   round_number:2,position:2,status:"confirmed",current_public_fee_coins:20000,
   round_start_time:"2026-12-09T22:20:00.000Z",payment_status:"pending"},
 {participant_name:"Pendência",poppo_id:"987",category:"tla",
   round_number:1,position:1,status:"pending"},
 {participant_name:"Maria",poppo_id:"1001",category:"tla",
   round_number:1,position:3,status:"confirmed",
   round_start_time:"2026-12-09T22:00:00.000Z"},
 {participant_name:"=HYPERLINK(1)",poppo_id:"1010",category:"tla",
   round_number:1,position:4,status:"confirmed",
   round_start_time:"2026-12-09T22:00:00.000Z"}
];
const whatsapp=exp.formatParticipants(participants,"CHAIR CHALLENGE");
assert.match(whatsapp,/📋 \*PARTICIPANTES — CHAIR CHALLENGE\*/);
assert.match(whatsapp,/\*GRUPO 1 · 19:00 BRT\*/);
assert.ok(whatsapp.indexOf("*GRUPO 1")<whatsapp.indexOf("*GRUPO 2"));
assert.doesNotMatch(whatsapp,/Pendência/);
assert.match(whatsapp,/Total confirmado: 3/);
assert.doesNotMatch(whatsapp,/Pagamento|PENDENTE|PAGO/);
const csv=exp.participantsCsv(participants);
assert.match(csv,/"'=HYPERLINK\(1\)"/);
assert.match(csv,/Taxa atual do evento/);
assert.match(csv,/Horário BRT/);
assert.match(whatsapp,/🔴 João \| ID 1002 \(Público\)/);
const waitingRows=[
 {position:7,name:"Rita",poppo_id:"77",preferred_group:3,
  preferred_time:"2026-12-09T22:00:00.000Z",created_at:"2026-12-03T00:00:00Z"},
 {position:2,name:"Ana",poppo_id:"22",preferred_group:1}
];
const queueText=exp.formatWaitlist(waitingRows,"CHAIR CHALLENGE");
assert.ok(queueText.indexOf("02. Ana")<queueText.indexOf("07. Rita"));
assert.match(queueText,/Grupo 3 \(19:00 BRT\)/);
assert.match(exp.waitlistCsv(waitingRows),/Horário BRT/);
assert.match(admin,/Copiar participantes para WhatsApp/);
assert.match(admin,/formatter\.copyText\(message\)/);
assert.match(adminWaiting,/Exportar lista de espera CSV/);
assert.match(adminWaiting,/formatWaitlist\(filteredRows\(\),titleText\)/);
assert.match(adminWaiting,/waitlistCsv\(filteredRows\(\)\)/);
console.log("TLA V4.7.1: responsive layout, paid/pending, prize priority, queue UX and exports PASS");
