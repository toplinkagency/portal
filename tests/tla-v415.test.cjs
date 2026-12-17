"use strict";
const expectedRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const read=file=>fs.readFileSync(path.resolve(__dirname,"..",file),"utf8");

test("V4.15: backup fails visibly without secrets and runs daily at 04:00 Lisbon with four-day private retention",()=>{
 const workflow=read("docs/backup-vault/tla-private-backup.yml");
 assert.match(workflow,/workflow_dispatch:/);
 assert.match(workflow,/cron:\s*["']0 4 \* \* \*["']/);
 assert.match(workflow,/timezone:\s*["']Europe\/Lisbon["']/);
 assert.match(workflow,/missing=\(\)/);
 assert.match(workflow,/exit 1/);
 assert.match(workflow,/::error title=Backup não configurado/);
 assert.match(workflow,/test -s "\$TLA_BACKUP_OUTPUT_DIR\/backup-report.json"/);
 assert.match(workflow,/Confirm produced artifact before completion/);
 assert.match(workflow,/Upload encrypted offline backup/);
 assert.match(workflow,/if-no-files-found: error/);
 assert.match(workflow,/retention-days:\s*4\b/);
 assert.doesNotMatch(workflow,/retention-days:\s*90\b/);
 assert.match(workflow,/TLA_BACKUP_PASSPHRASE/);
 assert.doesNotMatch(workflow,/ready=false[\s\S]*exit 0/);
});

test("V4.15: Super Admin backup feedback has exact short states and setup help",()=>{
 const html=read("events/admin.html");
 const recovery=read("events/tla-v411-recovery.js");
 assert.doesNotThrow(()=>new vm.Script(recovery));
 for(const state of ["Nenhuma cópia privada válida","Cópia privada disponível","Cópia privada desatualizada","Última execução privada falhou","Estado privado desconhecido"])
   assert.ok(recovery.includes(state),state);
 assert.match(html,/id="v5715-vault-status"/);
 assert.match(html,/Primeira configuração e instruções de backup/);
 assert.match(html,/04:00 de Portugal/);
 assert.match(html,/Criar backup privado/);
 assert.match(html,/settings\/secrets\/actions/);
 assert.ok(html.includes('tla-v415-admin-design.js?v='+expectedRelease+'"'));
 assert.ok(html.includes('tla-v415-admin-design.css?v='+expectedRelease+'"'));
 assert.match(html,/\$\("v411-recovery-panel"\)\.hidden = !isSuperAdmin/);
 assert.doesNotMatch(html,/\bSUPABASE_SERVICE_ROLE_KEY\s*=/);
});

test("V4.15: a single accessible premium SVG system owns the administrative layout",()=>{
 const admin=read("events/admin.html");
 const js=read("events/tla-v415-admin-design.js");
 const css=read("events/tla-v415-admin-design.css");
 assert.doesNotThrow(()=>new vm.Script(js));
 for(const kind of ["bell","calendar-days","users-round","archive","palette","database",
 "shield-check","refresh-cw","circle-user-round","external-link","chevron-down"])
   assert.ok(js.includes('"'+kind+'"'),kind);
 for(const id of ["v496-notifications-panel","events-section","accounts-panel",
 "archive-section","v410-capacity-panel","v411-recovery-panel"])
   assert.ok(js.includes('"'+id+'"'),id);
 assert.ok(js.includes("tla-ds-sections"));
 assert.ok(js.includes('aria-controls'));
 assert.ok(js.includes('aria-expanded'));
 assert.ok(js.includes("new MutationObserver("));
 assert.ok(js.includes("areas") && js.includes("personalization"));
 assert.ok(js.includes("node.parentElement!==dest"));
 assert.ok(js.includes("panel.hidden")||js.includes("e.hidden"));
 assert.ok(css.includes("--tla-ds-gold"));
 assert.ok(css.includes("--tla-ds-radius"));
 assert.ok(css.includes("@media(max-width:350px)"));
 assert.ok(css.includes("@media(max-width:540px)"));
 assert.ok(css.includes("@media(prefers-reduced-motion:reduce)"));
 assert.ok(css.includes("focus-visible"));
 assert.match(admin,/id="admin-tools-popover"/);
 assert.doesNotMatch(js,/tla-ds-mobile-tools/);
 assert.match(admin,/<details id="admin-profile-menu"/);
});

test("V4.15: update watcher remains automatic but hides routine success",()=>{
 const update=read("events/tla-v494-update.js");
 const admin=read("events/admin.html");
 assert.doesNotThrow(()=>new vm.Script(update));
 assert.ok(update.includes('node.hidden=quiet&&Date.now()>manualFeedbackUntil'));
 assert.ok(update.includes('manualFeedbackUntil=Date.now()+6000'));
 assert.ok(update.includes('const INTERVAL_MS=60000'));
 assert.ok(update.includes('void check(true)'));
 assert.match(admin,/TLA Events · Admin/i);
 assert.match(admin,/tla-update-header/);
 assert.match(admin,/admin-profile-menu/);
});

test("V4.15: app keeps operational permissions and native actions",()=>{
 const admin=read("events/admin.html");
 const appearance=read("events/tla-v49-admin.js");
 const sorts=read("events/tla-v414-admin-views.js");
 const notifications=read("events/tla-v496-notifications.js");
 assert.doesNotThrow(()=>new vm.Script(appearance));
 assert.doesNotThrow(()=>new vm.Script(sorts));
 assert.doesNotThrow(()=>new vm.Script(notifications));
 assert.ok(appearance.includes('panel.append(el("summary","Aparência do portal"))'));
 assert.ok(sorts.includes('heading.querySelector(".tla-ds-title")'));
 assert.ok(admin.includes('window.TLA_V415_ADMIN_DESIGN?.counts?.accounts(accounts.length)'));
 assert.ok(admin.includes('window.TLA_V414_ADMIN_VIEWS?.snapshot(events)'));
 assert.ok(admin.includes('window.TLA_V496_NOTIFICATIONS?.show(isSuperAdmin)'));
 assert.ok(admin.includes('window.TLA_V414_ADMIN_VIEWS?.initialize(user)'));
 assert.ok(admin.includes('await supabase.rpc('));
 assert.ok(notifications.includes("tla_v496_notifications"));
 assert.ok(!notifications.includes('"🗃 ":"🏁 "'));
 for(const text of ['id="events-section"','id="accounts-panel"','id="archive-section"',
   'id="v496-notifications-panel"','id="v410-capacity-panel"','id="v411-recovery-panel"']){
   assert.ok(admin.includes(text));
 }
});

test("V4.16.0: legacy V4.9.8 account/event counters preserve the SVG summaries",()=>{
 const legacy=read("events/tla-v498-layout.js");
 assert.doesNotThrow(()=>new vm.Script(legacy));
 assert.ok(legacy.includes('accountSummary?.querySelector(":scope > .tla-ds-title")'));
 assert.ok(legacy.includes('set(accountLabel,"Gestão de administradores")'));
 assert.ok(legacy.includes('TLA_V415_ADMIN_DESIGN?.counts?.accounts(accountTotal)'));
 assert.ok(legacy.includes('set(eventsLabel||eventsSummary,'));
 // Regressão: não atribuir texto ao summary inteiro depois de montado V4.15.
 assert.ok(legacy.includes('if(accountLabel){'));
});

test("V4.16.0: Super Admin can directly download latest existing encrypted ZIP",()=>{
 const html=read("events/admin.html");
 const js=read("events/tla-v411-recovery.js");
 const css=read("events/tla-v411-recovery.css");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.match(html,/id="v5715-vault-download"[^>]+hidden/);
 assert.match(html,/Descarregar backup privado/);
 assert.match(html,/Criar backup privado/);
 assert.ok(js.includes("async function refreshPrivateVault()"));
 assert.ok(js.includes("Number.isSafeInteger(a?.id)"));
 assert.ok(js.includes("Number.isSafeInteger(a?.run_id)"));
 assert.ok(js.includes("Date.parse(a.expires_at)>Date.now()"));
 assert.ok(js.includes("link.hidden=true;link.removeAttribute(\"href\")"));
 assert.ok(js.includes('"https://github.com/toplinkagency/portal-backups/actions/runs/"'));
 assert.ok(js.includes('functions.invoke("tla-github-capacity"'));
 assert.ok(css.includes('.v5715-vault-link[hidden]'));
 assert.doesNotMatch(js,/api\.github\.com\/repos\/toplinkagency\/portal/);
 assert.doesNotMatch(html,/id="(?:v416-download-latest|v411-workflow-link|v5714-external-confirm)"/);
 // Private metadata uses the authenticated backend; no privileged GitHub token in Pages.
 assert.doesNotMatch(js,/Authorization\s*:|Bearer\s+|GITHUB_TOKEN|service_role/i);
});

test("V5.9.1: operational controller is available before administrative authentication",()=>{
 const html=read("events/admin.html");
 const config=JSON.parse(read("events/app-version.json"));
 const tag='<script src="./tla-v590-maintenance.js?v='+config.appVersion+'"></script>';
 const controller=html.indexOf(tag),auth=html.indexOf('<script type="module">');
 assert.ok(controller>0&&auth>controller,"Maintenance controller must load before the authentication module");
 assert.equal((html.match(/<script[^>]+src="\.\/tla-v590-maintenance\.js\?v=[^"]+"/g)||[]).length,1);
 assert.ok(html.includes('window.TLA_MAINTENANCE?.start(supabase,user.id,isSuperAdmin)'));
});
