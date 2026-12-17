"use strict";
// This policy is executed from the private main checkout, never public candidate code.
const fs=require("node:fs"),path=require("node:path");
const REPO="toplinkagency/portal-backups",WORKFLOW=".github/workflows/tla-disaster-backup.yml";
const DAY=86400000,LIMIT=500_000_000,HARD=450_000_000,TARGET=350_000_000,MAX_COPIES=4;
const safeId=n=>Number.isSafeInteger(n)&&n>0;
const time=x=>typeof x==="string"?Date.parse(x):NaN;
const backupName=/^tla-disaster-backup-([1-9][0-9]*)$/;
function inventory(page,now){
 if(!Array.isArray(page?.artifacts)||!Number.isSafeInteger(page.total_count)||page.total_count!==page.artifacts.length||page.total_count>100)throw Error("Incomplete vault inventory");
 const all=page.artifacts;
 if(new Set(all.map(a=>a?.id)).size!==all.length||all.some(a=>!safeId(a?.id)||typeof a.name!=="string"||typeof a.expired!=="boolean"||!Number.isSafeInteger(a.size_in_bytes)||a.size_in_bytes<0||!Number.isFinite(time(a.created_at))||!Number.isFinite(time(a.expires_at))))throw Error("Invalid vault inventory");
 const active=all.filter(a=>!a.expired&&time(a.expires_at)>now);
 const bytes=active.reduce((s,a)=>s+a.size_in_bytes,0);
 if(!Number.isSafeInteger(bytes))throw Error("Invalid vault size");
 return {active,bytes};
}
function verified(a,run,now,current){
 const m=a.name.match(backupName),id=Number(m?.[1]);
 if(!m||!safeId(id)||a.workflow_run?.id!==id||run?.id!==id||run.path!==WORKFLOW||run.head_branch!=="main"||!["schedule","workflow_dispatch"].includes(run.event)||a.size_in_bytes<=0||time(a.created_at)>now||!/^sha256:[a-f0-9]{64}$/i.test(a.digest||""))return false;
 if(current&&id===current.runId)return a.id===current.artifactId&&a.digest.toLowerCase()==="sha256:"+current.digest.toLowerCase()&&run.status==="in_progress";
 return run.status==="completed"&&run.conclusion==="success";
}
function plan(page,runs,{now,current,external}){
 const inv=inventory(page,now);
 if(!external||!current||!safeId(current.runId)||!safeId(current.artifactId)||!/^[a-f0-9]{64}$/i.test(current.digest||""))return {ids:[],reason:"External confirmation or current backup evidence unavailable"};
 const copies=inv.active.filter(a=>verified(a,runs.get(a.workflow_run?.id),now,current)).sort((a,b)=>time(b.created_at)-time(a.created_at)||b.id-a.id);
 if(!copies.some(a=>a.id===current.artifactId)||copies.length<3||new Set(copies.map(a=>a.workflow_run.id)).size!==copies.length)return {ids:[],reason:"Insufficient distinct verified backups"};
 const keep=new Set([current.artifactId,...copies.slice(0,2).map(a=>a.id)]);
 const scheduled=copies.find(a=>runs.get(a.workflow_run.id)?.event==="schedule");if(scheduled)keep.add(scheduled.id);
 // Dispatch inputs are not proven by run metadata. All manual/preflight/pilot archives remain protected until native expiry.
 for(const a of copies)if(runs.get(a.workflow_run.id)?.event==="workflow_dispatch")keep.add(a.id);
 // Preserve at least two fresh copies with expiry margin, independently of the count.
 const resilient=copies.filter(a=>now-time(a.created_at)<3*DAY&&time(a.expires_at)-now>DAY).slice(0,2);
 if(resilient.length!==2)return {ids:[],reason:"Insufficient fresh copies with expiry margin"};
 for(const a of resilient)keep.add(a.id);
 let count=inv.active.filter(a=>backupName.test(a.name)).length,bytes=inv.bytes;
 const ids=[];
 for(const a of [...copies].reverse()){
  if(count<=MAX_COPIES&&bytes<=TARGET)break;
  if(ids.length>=2)break;
  if(keep.has(a.id)||now-time(a.created_at)<DAY)continue;
  ids.push(a.id);count--;bytes-=a.size_in_bytes;
 }
 return {ids,remainingBytes:bytes,remainingCopies:count,reason:count>MAX_COPIES||bytes>TARGET?"Capacity still above target; protected copies retained":"Policy target satisfied"};
}
// Estimate only: final upload always checks actual encrypted bytes plus overhead.
function estimateReservation(page,now){
 const inv=inventory(page,now);
 const sizes=inv.active.filter(a=>backupName.test(a.name)&&a.size_in_bytes>0).map(a=>a.size_in_bytes);
 if(!sizes.length)return null;
 const largest=Math.max(...sizes);
 const estimate=largest+Math.max(1_000_000,Math.ceil(largest/10));
 if(!Number.isSafeInteger(estimate))throw Error("Invalid reservation");
 return estimate;
}
function planBeforeUpload(page,runs,{now,external,reservation}){
 const inv=inventory(page,now);
 const blocked=reason=>({ids:[],reason,remainingBytes:inv.bytes});
 if(!Number.isSafeInteger(reservation)||reservation<=0||reservation>HARD)return blocked("Reservation unavailable or exceeds ceiling");
 if(inv.bytes+reservation<=HARD)return blocked("Reservation fits; no deletion needed");
 if(external!==true)return blocked("Recent external attestation required");
 const copies=inv.active.filter(a=>verified(a,runs.get(a.workflow_run?.id),now,null)).sort((a,b)=>time(b.created_at)-time(a.created_at)||b.id-a.id);
 if(new Set(copies.map(a=>a.workflow_run.id)).size!==copies.length)return blocked("Duplicate run evidence");
 // Do not mistake a pending upload for redundancy. Protect newest two, newest scheduled, all dispatches and ambiguous artifacts.
 const keep=new Set(copies.slice(0,2).map(a=>a.id));
 const scheduled=copies.find(a=>runs.get(a.workflow_run.id)?.event==="schedule");
 if(!scheduled)return blocked("No verified automatic copy");
 keep.add(scheduled.id);
 for(const a of copies)if(runs.get(a.workflow_run.id)?.event!=="schedule")keep.add(a.id);
 const fresh=copies.filter(a=>now-time(a.created_at)<3*DAY&&time(a.expires_at)-now>DAY).slice(0,2);
 if(fresh.length!==2)return blocked("Two fresh surviving copies required");
 for(const a of fresh)keep.add(a.id);
 let remaining=inv.bytes;const ids=[];
 for(const a of [...copies].reverse()){
  if(remaining+reservation<=HARD)break;
  if(ids.length>=2)break;
  if(keep.has(a.id)||now-time(a.created_at)<DAY)continue;
  ids.push(a.id);remaining-=a.size_in_bytes;
 }
 if(remaining+reservation>HARD)return blocked("No complete safe reservation plan; existing copies protected");
 return {ids,remainingBytes:remaining,reason:"Safe bounded pre-upload reservation"};
}
function signature(page,now){
 return JSON.stringify(inventory(page,now).active.map(a=>[a.id,a.name,a.size_in_bytes,a.created_at,a.expires_at,a.digest,a.workflow_run?.id]).sort((a,b)=>a[0]-b[0]));
}
function estimatedUpload(dir){
 const names=fs.readdirSync(dir).filter(n=>n.endsWith(".tla.enc")||n.endsWith(".sha256")||["backup-report.json","preflight-receipt.json"].includes(n));
 if(names.filter(n=>n.endsWith(".tla.enc")).length!==1||names.filter(n=>n.endsWith(".sha256")).length!==1||!names.includes("backup-report.json"))throw Error("Incomplete archive");
 return names.reduce((s,n)=>{const st=fs.lstatSync(path.join(dir,n));if(!st.isFile()||st.size<=0)throw Error("Invalid archive");return s+st.size;},1_000_000);
}
function capacity(page,upload,now){
 const {bytes}=inventory(page,now);
 if(!Number.isSafeInteger(upload)||upload<=0)throw Error("Invalid upload estimate");
 return {bytes,projected:bytes+upload,allowed:bytes+upload<=HARD};
}
async function main(){
 const env=process.env,mode=process.argv[2];
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!=="refs/heads/main"||!env.GH_TOKEN)throw Error("Private main guard");
 async function api(route,method="GET"){
  const r=await fetch("https://api.github.com/repos/"+REPO+route,{method,redirect:"error",signal:AbortSignal.timeout(20000),headers:{Authorization:"Bearer "+env.GH_TOKEN,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"TLA-Vault-Capacity"}});
  if(!r.ok)throw Error("GitHub metadata operation failed ("+r.status+")");
  return method==="DELETE"?null:r.json();
 }
 const dest=await api("");if(dest.full_name!==REPO||dest.private!==true)throw Error("Private repository guard");
 const list=()=>api("/actions/artifacts?per_page=100&page=1");
 const report=s=>{console.log(s);if(env.GITHUB_STEP_SUMMARY)fs.appendFileSync(env.GITHUB_STEP_SUMMARY,s+"\n");};
 if(mode==="estimate"){
  const now=Date.now(),page=await list(),estimate=estimateReservation(page,now);
  const needed=estimate!==null&&!capacity(page,estimate,now).allowed;
  if(!env.GITHUB_OUTPUT)throw Error("Missing workflow output");
  fs.appendFileSync(env.GITHUB_OUTPUT,"needed="+needed+"\n");
  report("Pre-upload reservation estimate: "+(estimate===null?"unknown":estimate+" bytes")+"; maintenance needed: "+needed);
 }else if(mode==="reserve"){
  if(env.TLA_EXTERNAL_CONFIRMED!=="true")throw Error("External attestation unavailable");
  async function evidence(){
   const page=await list(),now=Date.now(),inv=inventory(page,now),runs=new Map();
   for(const a of inv.active.filter(a=>backupName.test(a.name))){
    const id=a.workflow_run?.id;if(safeId(id)&&!runs.has(id))runs.set(id,await api("/actions/runs/"+id));
   }
   return {page,now,runs};
  }
  let e=await evidence(),reservation=estimateReservation(e.page,e.now);
  let decision=planBeforeUpload(e.page,e.runs,{now:e.now,external:true,reservation});
  report("Reservation: "+decision.reason+"; planned deletions: "+decision.ids.length);
  const initial=decision.ids.slice();
  let expected=signature(e.page,e.now);
  for(const id of initial){
   e=await evidence();
   if(signature(e.page,e.now)!==expected)throw Error("Inventory changed; no further deletion");
   decision=planBeforeUpload(e.page,e.runs,{now:e.now,external:true,reservation});
   if(!decision.ids.includes(id))throw Error("Reservation guard changed; no further deletion");
   await api("/actions/artifacts/"+id,"DELETE");
   expected=JSON.stringify(JSON.parse(expected).filter(row=>row[0]!==id));
   report("Reserved capacity by removing superseded scheduled artifact #"+id+".");
  }
  const final=await list();
  report("Vault occupancy after reservation: "+inventory(final,Date.now()).bytes+" bytes; actual upload must pass final guard.");
 }else if(mode==="check"){
  const result=capacity(await list(),estimatedUpload(env.TLA_BACKUP_OUTPUT_DIR),Date.now());
  report("Vault occupancy: "+result.bytes+" bytes; conservative next upload: "+result.projected+" / "+HARD+" bytes.");
  if(!result.allowed)throw Error("Capacity guard: backup not uploaded; existing copies preserved. Review external copy and storage.");
 }else if(mode==="prune"){
  const current={runId:Number(env.GITHUB_RUN_ID),artifactId:Number(env.TLA_ARTIFACT_ID),digest:env.TLA_ARTIFACT_DIGEST};
  const page=await list(),inv=inventory(page,Date.now()),runs=new Map();
  for(const a of inv.active.filter(a=>backupName.test(a.name))){
   const id=a.workflow_run?.id;if(!safeId(id))continue;
   if(!runs.has(id))runs.set(id,await api("/actions/runs/"+id));
  }
  const opts={now:Date.now(),current,external:env.TLA_EXTERNAL_CONFIRMED==="true"};
  const decision=plan(page,runs,opts);
  // Refresh inventory before every deletion; abort on any unexpected change.
  let expected=new Set(inv.active.map(a=>a.id));
  for(const id of decision.ids){
   const fresh=await list(),currentInv=inventory(fresh,Date.now());
   if(currentInv.active.length!==expected.size||currentInv.active.some(a=>!expected.has(a.id)))throw Error("Inventory changed; no further pruning");
   const next=plan(fresh,runs,{...opts,now:Date.now()});
   if(!next.ids.includes(id))throw Error("Retention guard changed; no further pruning");
   await api("/actions/artifacts/"+id,"DELETE");expected.delete(id);report("Pruned superseded encrypted artifact #"+id+" after verified upload and external confirmation.");
  }
  report("Capacity maintenance: "+decision.reason+"; removed "+decision.ids.length+" artifact(s).");
  if((decision.remainingBytes??inv.bytes)>TARGET)console.log("::warning::Vault occupancy above target; no protected artifact was deleted.");
 }else throw Error("Invalid mode");
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={inventory,capacity,plan,estimatedUpload,estimateReservation,planBeforeUpload,signature};
