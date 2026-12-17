/* Server-only GitHub private vault metadata. Never proxy arbitrary URLs or download tokens. */
export const VAULT_REPO="toplinkagency/portal-backups";
const ROOT="https://api.github.com/repos/"+VAULT_REPO;
const PATH=".github/workflows/tla-disaster-backup.yml";
const safeId=n=>Number.isSafeInteger(n)&&n>0;
const time=value=>typeof value==="string"?Date.parse(value):NaN;
const day=86400000;
export async function readVaultStatus(token,{request=fetch,now=Date.now()}={}){
 if(typeof token!=="string"||!token.trim())return {status:"not_configured",repository:VAULT_REPO,artifact:null};
 async function get(suffix){
  const res=await request(ROOT+suffix,{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{Accept:"application/vnd.github+json","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28","User-Agent":"TLA-Private-Vault-Monitor"}});
  if(!res.ok)throw Error("GitHub metadata unavailable");
  return res.json();
 }
 try{
  const repo=await get("");
  if(repo?.full_name!==VAULT_REPO||repo?.private!==true)return {status:"not_private",repository:VAULT_REPO,artifact:null};
  const page=await get("/actions/workflows/tla-disaster-backup.yml/runs?branch=main&per_page=20");
  if(!Array.isArray(page.workflow_runs))throw Error("Invalid workflow list");
  const runs=page.workflow_runs.filter(r=>safeId(r?.id)&&r.head_branch==="main"&&r.path===PATH&&["schedule","workflow_dispatch"].includes(r.event)&&Number.isFinite(time(r.created_at))).sort((a,b)=>time(b.created_at)-time(a.created_at));
  const recent=runs.find(r=>r.status==="completed")||null;
  // Repository occupancy is independent of the bounded readiness scan and billing.
  let storage={status:"unavailable"},listed=null;
  try{
   const inventory=await get("/actions/artifacts?per_page=100&page=1");
   if(Array.isArray(inventory.artifacts)&&Number.isSafeInteger(inventory.total_count)&&inventory.total_count===inventory.artifacts.length&&inventory.artifacts.every(a=>safeId(a?.id)&&typeof a.expired==="boolean"&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>=0&&Number.isFinite(time(a.expires_at)))&&new Set(inventory.artifacts.map(a=>a.id)).size===inventory.artifacts.length){
    listed=inventory.artifacts.filter(a=>!a.expired&&time(a.expires_at)>now);
    const bytes=listed.reduce((sum,a)=>sum+a.size_in_bytes,0);
    if(Number.isSafeInteger(bytes))storage={status:"available",count:listed.length,bytes};
   }
  }catch{ /* A capacity lookup failure must not invalidate an otherwise available backup. */ }
  const history=runs.slice(0,10).map(r=>{
   const a=listed?.find(a=>a.name==="tla-disaster-backup-"+r.id&&(!a.workflow_run||a.workflow_run.id===r.id)&&a.size_in_bytes>0);
   return {id:r.id,event:r.event,created_at:r.created_at,status:String(r.status||"unknown"),conclusion:r.status==="completed"?String(r.conclusion||"unknown"):null,artifact_state:listed===null?"unknown":a?"available":"unavailable",size_in_bytes:a?.size_in_bytes??null,expires_at:a?.expires_at??null};
  });
  const successful=runs.filter(run=>run.status==="completed"&&run.conclusion==="success");
  const copies=[];
  for(const run of successful.slice(0,5)){
   const page=await get("/actions/runs/"+run.id+"/artifacts?per_page=100");
   if(!Array.isArray(page.artifacts))throw Error("Invalid artifacts list");
   const artifact=page.artifacts.find(a=>safeId(a?.id)&&a.name==="tla-disaster-backup-"+run.id&&a.expired===false&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>0&&Number.isFinite(time(a.created_at))&&time(a.created_at)<=now&&Number.isFinite(time(a.expires_at))&&time(a.expires_at)>now&&(!a.workflow_run||a.workflow_run.id===run.id));
   if(!artifact)continue;
   copies.push({id:artifact.id,run_id:run.id,event:run.event,created_at:artifact.created_at,expires_at:artifact.expires_at,size_in_bytes:artifact.size_in_bytes,zip_digest:/^sha256:[a-f0-9]{64}$/i.test(artifact.digest||"")?artifact.digest.toLowerCase():null});
   if(copies.length>=2&&copies.some(a=>a.event==="schedule"))break;
  }
  copies.sort((a,b)=>time(b.created_at)-time(a.created_at));
  const artifact=copies[0];
  const recentCopies=copies.filter(a=>now-time(a.created_at)<72*3600000&&time(a.expires_at)-now>48*3600000);
  const checks={recent_copies:recentCopies.length,scheduled_copy_verified:recentCopies.some(a=>a.event==="schedule"),inspected_copies:copies.length};
  if(artifact){
   const age=now-time(artifact.created_at);
   const expiresSoon=time(artifact.expires_at)-now<day*2;
   return {status:age>30*3600000?"stale":recent&&recent.id!==artifact.run_id&&recent.conclusion!=="success"?"latest_failed":"available",repository:VAULT_REPO,checked_at:new Date(now).toISOString(),history,storage,expires_soon:expiresSoon,checks,artifact};
  }
  return {status:successful.length>5?"unavailable":"no_recent_artifact",repository:VAULT_REPO,checked_at:new Date(now).toISOString(),history,storage,checks,artifact:null};
 }catch{
  return {status:"unavailable",repository:VAULT_REPO,artifact:null};
 }
}
