"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name),"utf8");

test("V4.9.6: numeric vacancy values are centered as a single atomic label",()=>{
 const html=read("events/index.html");
 const css=read("events/tla-v49.css");
 const responsive=read("events/tla-v494-responsive.css");
 assert.match(html,/const count = element\("div", "category-count", available\+"\/"\+total\)/);
 assert.doesNotMatch(html,/element\("span", "", " \/ " \+ total\)/);
 assert.match(css,/#content \.v45-group \.v49-ring \.category-count\{\s*position:absolute;[\s\S]*?inset:0;[\s\S]*?width:100%;[\s\S]*?height:100%;[\s\S]*?display:grid;[\s\S]*?place-items:center;[\s\S]*?text-align:center;/);
 assert.match(responsive,/category-count\{font-size:clamp\(16px,4\.6vw,19px\)\}/);
});
test("V4.9.6: permanent all/group category release requires the same explicit modal",()=>{
 const admin=read("events/admin.html");
 const css=read("events/tla-v496-admin.css");
 assert.match(admin,/function confirmReleaseV496\(eventName,scope,count\)/);
 assert.match(admin,/⚠️ Tem certeza de que deseja liberar todas as vagas\? Esta ação é permanente e não poderá ser desfeita\./);
 assert.match(admin,/await confirmReleaseV496\(event\.event_name,"Todos os grupos",availableTotal\)/);
 assert.match(admin,/await confirmReleaseV496\(event\.event_name,"Grupo "\+group\.round_number,count\)/);
 assert.match(admin,/modal\.showModal\(\)/);
 assert.match(admin,/modal\.addEventListener\("cancel"/);
 assert.match(admin,/cancel\.focus\(\)/);
 assert.match(css,/\.v496-release-dialog::backdrop/);
});
test("V4.9.6: archived event cards are absent from management and super-only Archive is separate",()=>{
 const admin=read("events/admin.html");
 const sql=read("supabase/migrations/20261206083000_tla_v496_super_archive_notifications.sql");
 assert.match(admin,/id="archive-section"/);
 assert.match(admin,/id="archive-events"/);
 assert.match(admin,/id="reload-archive"/);
 assert.match(admin,/const pendingReview=event=>!event\.archived&&event\.event_status==="completed"/);
 assert.match(admin,/const activeEvents=events\.filter\(event=>!event\.archived&&\(!isSuperAdmin\|\|!pendingReview\(event\)\)\)/);
 assert.match(admin,/const archivedEvents=isSuperAdmin\?events\.filter\(event=>event\.archived\|\|pendingReview\(event\)\):\[\]/);
 assert.match(admin,/if\(event\.archived&&!isSuperAdmin\)continue/);
 assert.match(admin,/\(isSuperAdmin&&\(event\.archived\|\|pendingReview\(event\)\)\?archiveList:list\)\.append\(card\)/);
 assert.match(admin,/\$\("archive-section"\)\.hidden = !isSuperAdmin/);
 assert.match(sql,/e\.archived_at IS NULL\s+AND EXISTS/);
 assert.match(sql,/v_role = 'super_admin'/);
});
test("V4.9.6: audit-triggered durable notifications are only for authenticated Super Administrators",()=>{
 const migration=read("supabase/migrations/20261206083000_tla_v496_super_archive_notifications.sql");
 assert.match(migration,/CREATE TABLE IF NOT EXISTS public\.tla_event_notifications/);
 assert.match(migration,/ALTER TABLE public\.tla_event_notifications ENABLE ROW LEVEL SECURITY/);
 assert.match(migration,/REVOKE ALL ON TABLE public\.tla_event_notifications FROM PUBLIC, anon,authenticated/);
 assert.match(migration,/NEW\.action='event_archived'/);
 assert.match(migration,/NEW\.action='event_status_changed'/);
 assert.match(migration,/NEW\.details->>'new_status'='completed'/);
 assert.match(migration,/v_actor_role IS DISTINCT FROM 'organizer'/);
 assert.match(migration,/a\.role='super_admin' AND a\.is_active=true/);
 assert.match(migration,/UNIQUE\(recipient_user_id,audit_log_id\)/);
 assert.match(migration,/v_user uuid:=auth\.uid\(\)/);
 assert.match(migration,/GRANT EXECUTE ON FUNCTION public\.tla_v496_notifications\(integer\) TO authenticated/);
 assert.match(migration,/GRANT EXECUTE ON FUNCTION public\.tla_v496_mark_notifications_read\(uuid\) TO authenticated/);
});
test("V4.9.6: notification UI is persistent, accessible, anti-XSS, and above account management",()=>{
 const html=read("events/admin.html");
 const js=read("events/tla-v496-notifications.js");
 const css=read("events/tla-v496-admin.css");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.ok(html.indexOf('id="v496-notifications-panel"')<html.indexOf('id="accounts-panel"'));
 assert.match(html,/id="v496-notifications-badge"/);
 assert.match(html,/id="v496-mark-all-read"/);
 assert.match(js,/tla_v496_notifications/);
 assert.match(js,/tla_v496_mark_notifications_read/);
 assert.match(js,/window\.setInterval\(\(\)=>/);
 assert.match(js,/window\.TLA_V496_NOTIFICATIONS=Object\.freeze/);
 assert.match(js,/document\.createElement\(tag\)/);
 assert.doesNotMatch(js,/innerHTML/);
 assert.match(css,/\.v496-has-unread/);
 assert.match(css,/\.v496-unread/);
});
test("V4.9.6: all admin resources are linked and functional version is bumped",()=>{
 const html=read("events/admin.html");
 for(const asset of ["tla-v496-notifications.js","tla-v496-admin.css"]){
   assert.ok(html.includes("./"+asset),"Missing resource "+asset);
 }
 const version=JSON.parse(read("events/app-version.json"));
 assert.match(version.appVersion,/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/);
});
