// Real local GoTrue-issued JWTs + PostgREST RPC, using the checked-in production session policy.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const cfg=JSON.parse(readFileSync(process.argv[2],'utf8'));
const api=cfg.API_URL,anon=cfg.ANON_KEY??cfg.PUBLISHABLE_KEY,service=cfg.SERVICE_ROLE_KEY??cfg.SECRET_KEY,db=cfg.DB_URL;
assert.ok(api&&anon&&service&&db,'Missing local stack config');
for(const u of [api,db])assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(u).hostname),'Only loopback targets allowed');
function sql(s){
 const r=spawnSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1',db],{input:s,encoding:'utf8',timeout:45000});
 if(r.status!==0)throw Error('Local schema/test SQL failed: '+(r.stderr??'').slice(0,2000));
 return r.stdout.trim();
}
sql("create table public.admin_users(user_id uuid primary key,role text not null,is_active boolean not null,account_status text not null,must_change_password boolean not null);create table public.events(id uuid primary key,name text not null,event_date date not null);");
const policy=readFileSync('supabase/migrations/20261208235229_admin_session_policy.sql','utf8');
const end=policy.indexOf('create function public.tla_security_history(');assert.ok(end>0);
sql(policy.slice(0,end));
sql(readFileSync('supabase/migrations/20261209010514_isolate_admin_session_pre_request.sql','utf8'));
sql("revoke all on function public.tla_session_touch(boolean,text,text) from public,anon;grant execute on function public.tla_session_touch(boolean,text,text) to authenticated;alter role authenticator set pgrst.db_pre_request='public.tla_session_pre_request';notify pgrst,'reload config';");
for(const file of ['schema-draft.sql','gateway-draft.sql','expenses-draft.sql','planning-draft.sql','events-draft.sql','payment-profiles-draft.sql','reminders-draft.sql','event-extensions-draft.sql'])sql(readFileSync('financeiro/integration/'+file,'utf8'));
sql("notify pgrst,'reload schema';");
async function call(path,token,body,key=anon){
 const r=await fetch(api+path,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 let j;try{j=await r.json()}catch{j=null}return {status:r.status,data:j}
}
const password='Only-local-fixture-passphrase-2026!';
async function account(email,role,active=true){
 const create=await call('/auth/v1/admin/users',service,{email,password,email_confirm:true},service);
 assert.ok(create.status>=200&&create.status<300,'Local Auth user creation failed: '+create.status);
 const id=create.data.id;assert.match(id,/^[a-f0-9-]{36}$/);
 sql("insert into public.admin_users values('"+id+"','"+role+"',"+active+",'"+(active?'active':'blocked')+"',false);");
 const login=await call('/auth/v1/token?grant_type=password',anon,{email,password});assert.equal(login.status,200,'Local Auth login');
 return {id,token:login.data.access_token,session:JSON.parse(Buffer.from(login.data.access_token.split('.')[1],'base64url')).session_id};
}
const a=await account('super@example.invalid','super_admin'),o=await account('organizer@example.invalid','organizer'),blocked=await account('blocked@example.invalid','super_admin',false);
let read=token=>call('/rest/v1/rpc/tla_finance_catalog',token,{p_action:'read'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let ready;
for(let i=0;i<20;i++){ready=await read(a.token);if(ready.status===200)break;await sleep(1000)}
assert.equal(ready.status,200,'Finance RPC via real Auth and REST');assert.equal(ready.data.methods.length,7);
for(const token of [anon,o.token,blocked.token])assert.ok((await read(token)).status>=400,'Denied user could read finance');
const m=ready.data.methods.find(x=>x.name==='PIX'),c=ready.data.categories[0];
const add=await call('/rest/v1/rpc/tla_finance_catalog',a.token,{p_action:'add',p_kind:'beneficiaries',p_values:{name:'Auth Demo',categoryId:c.id,methodId:m.id,poppo:'0000123'}});
assert.equal(add.status,200,'Authorized mutation failed');
const b=add.data.beneficiaries[0];
const save=await call('/rest/v1/rpc/tla_finance_profile',a.token,{p_action:'save',p_beneficiary:b.id,p_method:m.id,p_expected:null,p_values:{identifierType:'Email',identifier:'demo@example.invalid',holder:'Demo'}});
assert.equal(save.status,200);assert.ok(!JSON.stringify(save.data).includes('demo@example.invalid'));
const denied=await call('/rest/v1/rpc/tla_finance_profile',o.token,{p_action:'read',p_beneficiary:b.id,p_method:m.id});
assert.ok(denied.status>=400);
// Apply the new security gate after legacy contracts; use real Auth to verify credentials.
sql(readFileSync('financeiro/integration/critical-confirmation-draft.sql','utf8'));sql(readFileSync('financeiro/integration/pagination-draft.sql','utf8'));sql(readFileSync('financeiro/integration/revision-draft.sql','utf8'));sql(readFileSync('financeiro/integration/scoped-workbench-draft.sql','utf8'));sql("notify pgrst,'reload schema';");
read=token=>call('/rest/v1/rpc/tla_finance_view',token,{p_scope:'workbench',p_month:null});
let scoped;for(let i=0;i<20;i++){scoped=await read(a.token);if(scoped.status===200)break;await sleep(1000)}assert.equal(scoped.status,200,'Scoped workbench available');
assert.ok((await call('/rest/v1/rpc/tla_finance_catalog',a.token,{p_action:'read'})).status>=400,'Legacy full snapshot exposed');
const profileRead=await call('/rest/v1/rpc/tla_finance_profile_read',a.token,{p_beneficiary:b.id,p_method:m.id});assert.equal(profileRead.status,200);assert.equal(profileRead.data.profile.identifier,'demo@example.invalid');
assert.ok((await call('/rest/v1/rpc/tla_finance_profile_read',o.token,{p_beneficiary:b.id,p_method:m.id})).status>=400);
sql(readFileSync('financeiro/integration/v110-draft.sql','utf8'));sql("notify pgrst,'reload schema';");await sleep(1000);
if(['--preview','--acceptance'].includes(process.argv[3])){
 sql(readFileSync('financeiro/integration/v112-session-authorization.sql','utf8'));sql(readFileSync('financeiro/integration/v116-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v117-advance-reminders-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v117-income-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v119-payment-list-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v1110-commercial-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v1111-sales-fx-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v1113-sales-management-draft.sql','utf8'));
 if(process.argv[3]==='--preview'&&process.env.GITHUB_ACTIONS==='true')throw Error('Interactive mode forbidden in CI');
 const {buildLocal}=await import('./homologation-build.cjs');
 const today=scoped.data.today;
 for(const [purpose,offset,planned] of [['Apresentação fictícia',-10,'50'],['Marketing fictício',-1,'30'],['Ocorrência futura',5,'40']]){
  const date=new Date(today+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+offset);
  const x=await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,{p_domain:'expense',p_action:'create',p_request:crypto.randomUUID(),p_values:{beneficiaryId:b.id,categoryId:c.id,methodId:m.id,purpose,currency:'USD',planned,activityDate:date.toISOString().slice(0,10)}});
  assert.equal(x.status,200,'Preview seed');
  if(offset===-10){const e=x.data.expenses.find(v=>v.purpose===purpose);const y=await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,{p_domain:'expense',p_action:'evaluate',p_request:crypto.randomUUID(),p_id:e.id,p_expected:e.version,p_values:{workState:'fulfilled'}});assert.equal(y.status,200,'Preview evaluated seed')}
 }
 buildLocal(process.argv[4],api,anon);
 console.log('Isolated synthetic Financeiro preview prepared. No production connection.');
 process.exit(0);
}
const body={p_domain:'profile',p_action:'save',p_id:b.id,p_method:m.id,p_expected:'1',p_values:{identifierType:'Email',identifier:'second@example.invalid',holder:'Demo'}};
let missing;
for(let i=0;i<20;i++){missing=await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,body);if(missing.data?.code==='P0001')break;await sleep(1000)}
assert.equal(missing.data?.code,'P0001','Profile mutation must require confirmation');
const request={p_operation:'profile:save',p_target:b.id,p_values:{values:body.p_values,method:m.id,expected:'1'}};
const edgePath='/functions/v1/tla-finance-security';
const edgeBody={operation:request.p_operation,target:request.p_target,values:request.p_values};
async function edge(token,payload,origin='https://toplinkagency.github.io'){
 const res=await fetch(api+edgePath,{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin},body:JSON.stringify(payload)});
 let data;try{data=await res.json()}catch{data=null}return {status:res.status,data,cache:res.headers.get('cache-control')};
}
// First request may cold-start the actual runtime; never retry a financial mutation.
let probe;
for(let i=0;i<20;i++){probe=await edge(a.token,{...edgeBody,password:'fixture'},'https://invalid.example');if(probe.status===403)break;await sleep(1000)}
assert.equal(probe.status,403,'Edge origin restriction');
const wrong=await edge(a.token,{...edgeBody,password:'incorrect-fixture-password'});assert.equal(wrong.status,403,'Wrong password');
assert.equal((await edge(o.token,{...edgeBody,password})).status,403,'Organizer edge access');
const verified=await edge(a.token,{...edgeBody,password});assert.equal(verified.status,200,'Actual Edge confirmation: '+verified.status);assert.match(verified.cache??'',/no-store/);
assert.match(verified.data.proof,/^[a-f0-9-]{36}$/);
body.p_values._proof=verified.data.proof;
const modified={...body,p_values:{...body.p_values,identifier:'changed@example.invalid'}};
assert.equal((await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,modified)).data?.code,'P0001');
assert.equal((await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,body)).status,200);
assert.equal((await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,body)).data?.code,'P0001');
const nextBody={...body,p_expected:'2',p_values:{identifierType:'Email',identifier:'third@example.invalid',holder:'Demo'}};
const nextContext={operation:'profile:save',target:b.id,values:{values:nextBody.p_values,method:m.id,expected:'2'}};
const expiring=await edge(a.token,{...nextContext,password});assert.equal(expiring.status,200,'Second actual confirmation');assert.match(expiring.data.proof,/^[a-f0-9-]{36}$/);
sql("update tla_finance.confirmations set expires_at=now()-interval '1 second' where id='"+expiring.data.proof+"';");
nextBody.p_values._proof=expiring.data.proof;
assert.equal((await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,nextBody)).data?.code,'P0001','Expired proof');
const issue={p_attempt:expiring.data.proof,p_actor:a.id};
assert.ok((await call('/rest/v1/rpc/tla_finance_confirmation_issue',a.token,issue)).status>=400,'Client cannot issue proof');
for(let i=0;i<5;i++){const attempt=await call('/rest/v1/rpc/tla_finance_confirmation_begin',a.token,request);assert.equal(attempt.status,200);assert.ok(attempt.data.attempt)}
assert.equal((await edge(a.token,{...edgeBody,password})).status,429,'Rate limit');
sql("delete from tla_finance.confirmation_attempts where actor='"+a.id+"';");
console.log('Actual local Edge runtime: origin, password, organizer, payload binding, replay, expiry, rate limit and private issuance verified.');
sql(readFileSync('financeiro/integration/v112-session-authorization.sql','utf8'));sql(readFileSync('financeiro/integration/v116-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v117-advance-reminders-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v117-income-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v119-payment-list-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v1110-commercial-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v1111-sales-fx-draft.sql','utf8'));sql(readFileSync('financeiro/integration/v1113-sales-management-draft.sql','utf8'));
for(const token of [anon,o.token,blocked.token])for(const action of ['sale_replace','sale_void'])assert.ok((await call('/rest/v1/rpc/tla_finance_commercial',token,{p_action:action,p_values:{id:crypto.randomUUID(),revision:1,reason:'Denied fixture'}})).status>=400,'Unauthorized commercial mutation');
const noProof={...nextBody,p_values:{identifierType:'Email',identifier:'session-only@example.invalid',holder:'Demo'}};
for(const token of [anon,o.token,blocked.token])assert.ok((await call('/rest/v1/rpc/tla_finance_workbench_mutation',token,noProof)).status>=400,'No-proof unauthorized write');
assert.equal((await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,noProof)).status,200,'Authorized receiving detail edit without password');
const updatedProfile=await call('/rest/v1/rpc/tla_finance_profile_read',a.token,{p_beneficiary:b.id,p_method:m.id});assert.equal(updatedProfile.data.profile.identifier,'session-only@example.invalid');
assert.ok((await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,{...noProof,p_expected:'2'})).status>=400,'Stale version accepted');
console.log('Session-only receiving profile write and stale/unauthorized denial verified.');
// No browser or reminder RPC runs during this test. Use the actual pg_cron worker.
const today=ready.data.today;
const day=new Date(today+'T00:00:00Z');day.setUTCDate(day.getUTCDate()-10);
const created=await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,{p_domain:'expense',p_action:'create',p_request:crypto.randomUUID(),p_values:{beneficiaryId:b.id,categoryId:c.id,methodId:m.id,purpose:'Scheduler Demo',currency:'USD',planned:'10',activityDate:day.toISOString().slice(0,10)}});
assert.equal(created.status,200,'Scheduler fixture');const eid=created.data.expenses.find(x=>x.purpose==='Scheduler Demo').id;assert.match(eid,/^[a-f0-9-]{36}$/);
assert.equal(sql("select count(*) from tla_finance.reminders where expense_id='"+eid+"';"),'0');
sql("create extension if not exists pg_cron;");
const schedule=readFileSync('financeiro/integration/reminder-schedule-review.sql','utf8');
assert.ok(schedule.includes("'*/15 * * * *'"));
sql(schedule.replace("'*/15 * * * *'","'* * * * *'"));
try{
 let count='0';for(let i=0;i<100;i++){count=sql("select count(*) from tla_finance.reminders where expense_id='"+eid+"' and kind='assessment';");if(count==='1')break;await sleep(1000)}
 assert.equal(count,'1','Actual scheduler creates reminder without open portal');
 assert.equal(sql("select count(*) from tla_finance.confirmations where expires_at<=clock_timestamp();"),'0','Expired confirmations cleaned');
 console.log('Actual pg_cron worker generated persistent reminder without portal or RPC.');
}finally{sql("select cron.unschedule('tla-finance-reminders');")}
const touch=await call('/rest/v1/rpc/tla_session_touch',a.token,{p_activity:true});assert.equal(touch.status,200);assert.equal(touch.data,true);
assert.match(a.session,/^[a-f0-9-]{36}$/);
sql("update tla_security.devices set revoked_at=now(),reason='fixture' where id='"+a.session+"';");
assert.equal((await edge(a.token,{...edgeBody,password})).status,403,'Revoked session cannot obtain proof');
assert.ok((await call('/rest/v1/rpc/tla_finance_workbench_mutation',a.token,{...noProof,p_expected:'3'})).status>=400,'Revoked session could mutate receiving data');
const revoked=await read(a.token);assert.equal(revoked.status,401);assert.equal(revoked.data.code,'PT401');
console.log('Real local Supabase Auth + REST: Super Admin, organizer, blocked, anonymous, profile privacy, activity and revoked JWT verified.');
