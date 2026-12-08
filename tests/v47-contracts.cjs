"use strict";
const fs=require("node:fs");
const assert=require("node:assert/strict");
const read=x=>fs.readFileSync(x,"utf8");
const admin=read("events/admin.html");
const page=read("events/index.html");
const ctl=read("events/tla-v42-admin.js");
const config=read("events/tla-v4-admin.js");
const manager=read("events/tla-v47-admin.js");
const publicWaitlist=read("events/tla-v47-waitlist.js");
const api=read("supabase/functions/super-task/index.ts");
const accounts=read("supabase/functions/tla-admin-manage-accounts/index.ts");
const sql=read("supabase/v4/005_events_v47.sql");

for(const [path,src] of [
 ["events/tla-v47-admin.js",manager],
 ["events/tla-v47-waitlist.js",publicWaitlist],
 ["events/tla-v42-admin.js",ctl],
 ["events/tla-v4-admin.js",config]
]) {
 assert.doesNotThrow(()=>new Function(src),path+" parses");
}
assert.match(admin,/id="admin-profile-menu"/);
assert.match(admin,/id="admin-profile-trigger"/);
assert.match(admin,/Alterar nome ou palavra-passe/);
assert.match(admin,/id="v47-account-tools"/);
assert.match(admin,/id="logout-button"/);
assert.match(admin,/id="admin-email"/);
assert.match(admin,/id="admin-role"/);
assert.match(admin,/<details id="accounts-panel" class="panel v47-top-section" hidden>/);
assert.match(admin,/<details id="events-section" class="panel v47-top-section">/);
assert.doesNotMatch(admin,/Acesso administrativo autorizado/);
assert.match(admin,/delete_account/);
assert.match(admin,/confirmation_username:typed/);
assert.match(admin,/tla_v47_update_payment/);
assert.match(admin,/registration\.category==="public"/);
assert.match(admin,/registration\.public_fee_coins_at_registration \?\?/);
assert.match(admin,/registration\.current_public_fee_coins/);
assert.match(admin,/status\.after\(payment\)/);
assert.match(config,/Configuração · Auditoria avançada/);
assert.match(ctl,/Definições avançadas · Todos os grupos/);
assert.doesNotMatch(ctl,/Gestão rápida · Todos os grupos/);
assert.match(ctl,/tla_v47_set_waitlist_enabled/);
assert.match(manager,/tla_v471_list_waitlist/);
assert.match(manager,/tla_v47_remove_waitlist/);
assert.match(page,/id="v47-waitlist-section"/);
assert.match(page,/TLA_V47_WAITLIST\.update\(event\)/);
assert.match(page,/tla-v47-waitlist\.js/);
assert.match(page,/available===1 \? " vaga livre" : " vagas livres"/);
assert.match(page,/LOTADO/);
assert.match(page,/Lista de espera disponível/);
assert.match(publicWaitlist,/A lista de espera respeita a ordem de inscrição/);
assert.match(publicWaitlist,/category:category\.selectedOptions\[0\]\.dataset\.category/);
assert.match(publicWaitlist,/preferred_round_id:group\.value\|\|null/);
assert.match(fs.readFileSync("events/tla-result.js","utf8"),/Sua posição: #/);
assert.match(publicWaitlist,/turnstile_token:token/);
assert.match(api,/tla_waitlist_join_contact/);
assert.match(api,/isWaitlist \? "tla_waitlist_join_contact" : "tla_v42_register_with_consent"/);
assert.match(api,/\["tla", "sponsor", "public"\]\.includes\(category\)/);
assert.match(api,/siteverify/);
assert.match(api,/tla_check_registration_rate_limit/);
assert.match(accounts,/actor\.role !== "super_admin"/);
assert.match(accounts,/target\.role !== "organizer"/);
assert.match(accounts,/payload\.confirmation_username !== target\.username/);
assert.match(accounts,/auth\.admin\.deleteUser\(target\.user_id\)/);
assert.match(accounts,/admin_account_deletion_requested/);
assert.match(sql,/CREATE TABLE IF NOT EXISTS public\.event_waitlist/);
assert.match(sql,/ALTER TABLE public\.event_waitlist ENABLE ROW LEVEL SECURITY/);
assert.match(sql,/idx_waitlist_active_poppo/);
assert.match(sql,/position bigint NOT NULL CHECK\(position>=1\)/);
assert.match(sql,/SELECT status,archived_at,waitlist_enabled/);
assert.match(sql,/FOR UPDATE/);
assert.match(sql,/p_confirm_external IS DISTINCT FROM true/);
assert.match(sql,/tla_v47_update_payment/);
assert.match(sql,/payment_status='pending'/);
assert.match(sql,/r\.status IN/);
assert.match(sql,/Evento com histórico da lista de espera/);
assert.match(sql,/REVOKE ALL ON FUNCTION public\.tla_v47_waitlist_join/);
assert.match(sql,/tla_v47_waitlist_settings/);
assert.match(sql,/'waitlist_count'/);
assert.match(sql,/'payment_status'/);
console.log("TLA V4.7: protected waitlist, payment and admin controls source contracts PASS");
