"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const read=p=>fs.readFileSync(p,"utf8");
const adm=read("events/admin.html");
const publicJS=read("events/tla-v42-public.js");
const quick=read("events/tla-v42-admin.js");
const css=read("events/tla-v471.css");
const sql=read("supabase/v4/007_events_v472_group_time.sql");
const exp=require("../events/tla-v471-export.js");

// Do not show the contradictory no-registration message when the independent
// waitlist is enabled for an open event. No list means a highly visible notice.
assert.match(publicJS,/const queueAvailable = event.status==="open" && event.waitlist_enabled===true/);
assert.match(publicJS,/notice.hidden = allowed \|\| queueAvailable/);
assert.match(css,/#content aside\.notice:not\(\[hidden\]\)/);
assert.match(css,/border:2px solid #e6b961!important/);
assert.match(css,/#content aside\.notice\[hidden\]\{display:none!important\}/);

// Waitlist toggle must be added after group controls and immediately before
// the delete action; only the Super Admin sees deletion.
const move=quick.indexOf("if (queueToggle) buttons.append(queueToggle);");
const deleteAction=quick.indexOf('legacy draft-only delete action was retired');
const categories=quick.lastIndexOf("buttons.append(toggle);",move);
assert.ok(categories>=0&&move>categories&&deleteAction>move,
  "Waitlist toggle belongs at the end of bulk controls, beside deletion");
assert.match(quick,/const isSuperAdmin/);

// Admin authorized-only data returns the real group start time.
assert.match(sql,/'round_start_time', r\.start_time/);
assert.match(sql,/tla_admin_list_registrations/);
assert.match(sql,/auth\.uid\(\)/);
assert.match(adm,/Filtrar por grupo e horário/);
assert.match(adm,/groupFilter\.value === "all"/);
assert.match(adm,/groupFilter\.addEventListener\("change", applyFilters\)/);
assert.match(adm,/registration\.round_start_time/);
assert.match(adm,/TLA_V471_EXPORT\.formatTime\(registration\.round_start_time\)/);
assert.match(adm,/formatter\.participantsCsv\(visibleRows\)/);

// Compact payment occupies the old status grid slot and never requires a
// new extra row/fee caption. Payment writes still go through audited RPC.
assert.match(adm,/status\.after\(payment\)/);
assert.match(adm,/v472-payment-control/);
assert.doesNotMatch(adm,/caption\.textContent="Pagamento/);
assert.match(adm,/tla_v47_update_payment/);
assert.match(css,/#admin-panel \.v45-participant \.v472-payment-control select\[data-payment="paid"\]/);

const base={round_number:1,round_start_time:"2026-12-09T22:20:00Z",category:"public",
 status:"confirmed",current_public_fee_coins:20000};
const rows=[
 {...base,participant_name:"Top Link",poppo_id:"4348907",position:7,payment_status:"paid"},
 {...base,participant_name:"Vou ocupar sua vaga",poppo_id:"123456",position:8,payment_status:"pending"},
 {...base,participant_name:"Sem taxa",poppo_id:"101010",position:9,current_public_fee_coins:null},
 {...base,participant_name:"Cancelada",poppo_id:"999999",position:10,status:"cancelled"},
 {...base,participant_name:"Aguardando",poppo_id:"222222",position:11,status:"pending"},
 {...base,participant_name:"=HYPERLINK(1)",poppo_id:"333333",category:"tla",
   current_public_fee_coins:null,position:12}
];
const message=exp.formatParticipants(rows,"09.12 CHAIR CHALLENGE");
assert.match(message,/\*GRUPO 1 · 19:20 BRT\*/);
assert.match(message,/07\. 🟢 Top Link \| ID 4348907 \(Público\)/);
assert.match(message,/08\. 🔴 Vou ocupar sua vaga \| ID 123456 \(Público\)/);
assert.match(message,/09\. Sem taxa \| ID 101010 \(Público\)/);
assert.doesNotMatch(message,/Cancelada|Aguardando/);
assert.doesNotMatch(message,/PAGO|PENDENTE/);
const csv=exp.participantsCsv(rows);
assert.match(csv,/Horário BRT/);
assert.match(csv,/"🟢 Top Link"/);
assert.match(csv,/"🔴 Vou ocupar sua vaga"/);
assert.match(csv,/"19:20 BRT"/);
assert.match(csv,/"PAGO"/);
assert.match(csv,/"PENDENTE"/);
assert.match(csv,/"'=HYPERLINK\(1\)"/);
assert.doesNotMatch(csv,/🔴 Cancelada/);
assert.equal(exp.formatTime("2026-12-09T22:20:00Z"),"19:20 BRT");
console.log("TLA V4.7.2: queue priority, highlighted warnings, BRT filtering and compact payment exports PASS");
