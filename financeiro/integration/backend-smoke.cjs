// Production read-only checks: anonymous rejection and actual Edge CORS. No tokens or response bodies logged.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {adminConfig}=require('./production-build.cjs');
async function smokeBackend(){
 const {url,key}=adminConfig(fs.readFileSync(path.resolve(__dirname,'../../events/admin.html'),'utf8'));
 const origin='https://toplinkagency.github.io';
 const rpc=async(name,body)=>{
  const r=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  assert.ok([401,403].includes(r.status),name+' anonymous call must be denied, got '+r.status);
 };
 await rpc('tla_finance_view',{p_scope:'workbench',p_month:null});
 await rpc('tla_finance_confirmation_issue',{p_attempt:'00000000-0000-0000-0000-000000000000',p_actor:'00000000-0000-0000-0000-000000000000'});
 const edge=url+'/functions/v1/tla-finance-security';
 const pre=await fetch(edge,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,apikey,content-type,x-client-info'},signal:AbortSignal.timeout(20000)});
 assert.ok(pre.status===204||pre.status===200,'Finance Edge preflight failed: '+pre.status);assert.equal(pre.headers.get('access-control-allow-origin'),origin);
 const r=await fetch(edge,{method:'POST',headers:{Origin:origin,apikey:key,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(20000)});
 assert.ok([401,403].includes(r.status),'Anonymous Edge access must be denied: '+r.status);
 console.log('Production backend: anonymous Finance RPC and Edge denied; official browser origin allowed.');
}
module.exports={smokeBackend};
if(require.main===module)smokeBackend().catch(e=>{console.error(e.message);process.exitCode=1});
