"use strict";
const expectedRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");

test("V4.19: only confirmed participants have transfer/replace/remove UI",()=>{
 const source=read("events/tla-v471-participant-actions.js");
 assert.match(source,/if \(registration\.status!=="confirmed"\) return;/);
 assert.match(source,/const remove = el\("button", "Remover participante"/);
 assert.match(source,/const replace = el\("button", "Substituir participante"/);
 assert.match(source,/const transfer = el\("button", "Transferir participante"/);
 assert.match(read("events/admin.html"),/statusLabels/);
 assert.doesNotThrow(()=>new vm.Script(source));
});
test("V4.19: completed events go to Super Admin review, not automatic archive",()=>{
 const source=read("events/admin.html");
 assert.match(source,/const pendingReview=event=>!event\.archived&&event\.event_status==="completed"/);
 assert.match(source,/const archivedEvents=isSuperAdmin\?events\.filter\(event=>event\.archived\|\|pendingReview\(event\)\):\[\]/);
 assert.match(source,/\(isSuperAdmin&&\(event\.archived\|\|pendingReview\(event\)\)\?archiveList:list\)\.append\(card\)/);
 assert.match(source,/if\(event\.archived&&!isSuperAdmin\)continue/);
 assert.match(source,/Validar e arquivar/);
 assert.match(source,/v419-review-tag/);
 assert.match(source,/lifecycle\.archive\(event\)/);
 assert.doesNotMatch(source,/event\.archived\s*=\s*pendingReview\(event\)/);
});
test("V4.19: read notifications leave inbox while history is kept and explicitly clearable",()=>{
 const source=read("events/tla-v496-notifications.js");
 const html=read("events/admin.html");
 assert.doesNotThrow(()=>new vm.Script(source));
 assert.match(source,/lastData\.items\.filter\(n=>n\.kind==="pending_review"\|\|n\.kind==="withdrawal_requested"\|\|!n\.read_at\)/);
 assert.match(source,/historyOpen\?history:\[\]/);
 assert.match(source,/tla_v419_clear_read_notifications/);
 assert.match(source,/historyButton\?\.addEventListener\("click"/);
 assert.match(html,/id="v419-notifications-history"/);
 assert.match(html,/id="v419-notifications-clear"/);
 assert.match(source,/const section=card\.closest\("#archive-section,#events-section"\)/);
 assert.match(source,/if\(section\)section\.open=true/);
 assert.doesNotMatch(source,/innerHTML/);
});
test("V4.19: cleanup RPC is per-recipient, Super Admin-only and does not delete audit logs",()=>{
 const sql=read("supabase/migrations/20261207014000_tla_v419_read_notifications_cleanup.sql");
 assert.match(sql,/CREATE OR REPLACE FUNCTION public\.tla_v419_clear_read_notifications\(\)/);
 assert.match(sql,/LANGUAGE plpgsql SECURITY DEFINER SET search_path=''/);
 assert.match(sql,/a\.role='super_admin' AND a\.is_active=true/);
 assert.match(sql,/recipient_user_id=v_user AND read_at IS NOT NULL/g);
 assert.match(sql,/DELETE FROM public\.tla_event_notifications/);
 assert.match(sql,/DELETE FROM public\.tla_github_capacity_notifications/);
 assert.doesNotMatch(sql,/DELETE FROM public\.(?:audit_logs|events|registrations)/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.tla_v419_clear_read_notifications\(\)/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.tla_v419_clear_read_notifications\(\)\s+TO authenticated/);
});
test("V4.19: release summary removes repetitive action labels but retains all group categories",()=>{
 const html=read("events/admin.html");
 const css=read("events/tla-v419-admin.css");
 assert.match(html,/label\.textContent="Grupo "\+group\.round_number/);
 assert.match(html,/"TLA "\+group\.tla_free\+" · Sponsor "\+group\.sponsor_free/);
 assert.match(html,/" · Público livre "\+group\.public_free/);
 assert.match(html,/releaseAll\.textContent="Liberar todas \("\+availableTotal\+"\)"/);
 assert.match(html,/\?"Liberar "\+count\+" "\+\(count===1\?"vaga":"vagas"\)/);
 assert.match(css,/#admin-panel \.v45-release-row/);
 assert.match(css,/@media\(max-width:760px\)/);
});
test("V4.19: fee uses existing accessible picker, never a second custom library",()=>{
 const select=read("events/tla-v495-select.js");
 const html=read("events/admin.html");
 assert.match(select,/COMPLEX_IDS=new Set\(\["registration-round","v47-waitlist-group","ev-fee-select"\]\)/);
 assert.match(select,/instance\.select\.id==="ev-fee-select"/);
 assert.match(select,/dialog\.showModal\(\)/);
 assert.match(select,/select\.dispatchEvent\(new Event\("change"/);
 assert.match(html,/id="ev-fee-select"/);
 assert.doesNotThrow(()=>new vm.Script(select));
});
test("V4.19 release: assets and manifests match",()=>{
 const html=read("events/admin.html");
 const version=JSON.parse(read("events/app-version.json")).appVersion;
 const current=JSON.parse(read("events/version.json"));
 assert.equal(version,expectedRelease);
 assert.equal(current.appVersion,version);
 assert.ok(html.includes('tla-v419-admin.css?v='+expectedRelease+'"'));
 assert.ok(html.lastIndexOf("tla-v419-admin.css")>html.lastIndexOf("tla-v418-mobile.css"));
});
