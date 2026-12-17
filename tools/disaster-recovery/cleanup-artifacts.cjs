"use strict";
/* Delete only named legacy QA/backup artifacts, never runs, logs, releases,
 * caches, deployment artifacts or unknown names. New uploads expire natively. */
const DAY=86400000;
const BACKUP=/^(?:tla-disaster-backup|tla-v579-preflight-backup)-[0-9]+$/;
const QA=new Map([
 ["tla-v49-browser-screenshots",2],["tla-public-windows",2],
 ["smart-install-demonstrations",2],["tla-admin-header-563",2],
 ["tla-session-layout",2],["finance-calendar-visual-qa",2],
 ["tla-574-native-android",3],["tla-574-native-ios-safari-before",3],
 ["tla-574-native-ios-safari-after",3],["tla-574-native-ios-safari",3],
 ["native-install-ios",3],["native-install-android",3],["native-install-windows",3],
 ["notes-installed-ios",3],["notes-installed-android",3],["notes-installed-windows",3]
]);
const sorted=a=>[...a].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id-a.id);
function plan(artifacts,runs,now=Date.now()){
 const active=sorted(artifacts.filter(a=>a.expired===false&&Number.isSafeInteger(a.id)&&a.id>0&&Number.isFinite(Date.parse(a.created_at))));
 const backups=active.filter(a=>BACKUP.test(a.name));
 // Protect two distinct successful official runs, not merely two artifact names.
 const official=backups.filter(a=>{
  const r=runs.get(a.workflow_run?.id);
  const age=now-Date.parse(a.created_at);
  return a.name==="tla-disaster-backup-"+a.workflow_run?.id&&r?.head_branch==="main"&&r?.status==="completed"&&r?.conclusion==="success"&&r?.path===".github/workflows/tla-disaster-backup.yml"&&age>=0&&a.size_in_bytes>0&&Number.isFinite(Date.parse(a.expires_at))&&Date.parse(a.expires_at)>now;
 });
 const distinct=[...new Map([...official].reverse().map(a=>[a.workflow_run.id,a])).values()].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
 const latestOfficial=distinct[0];
 const canDeleteBackup=Boolean(latestOfficial&&now-Date.parse(latestOfficial.created_at)<30*3600000&&distinct[1]&&now-Date.parse(distinct[1].created_at)<72*3600000&&distinct.slice(0,2).every(a=>Date.parse(a.expires_at)-now>48*3600000));
 const keep=new Set([...backups.slice(0,2),...distinct.slice(0,2)].map(a=>a.id));
 // Limit only backup deletion; unrelated QA cleanup retains its existing policy.
 const deleteBackupIds=new Set(canDeleteBackup?backups.filter(a=>!keep.has(a.id)&&now-Date.parse(a.created_at)>14*DAY).slice(-3).map(a=>a.id):[]);
 const keepMain=new Set();
 const seen=new Set();
 for(const a of active){
  const r=runs.get(a.workflow_run?.id);
  if(QA.has(a.name)&&!seen.has(a.name)&&r?.head_branch==="main"&&r?.conclusion==="success"){
   seen.add(a.name);keepMain.add(a.id);
  }
 }
 return active.flatMap(a=>{
  const age=now-Date.parse(a.created_at);
  if(BACKUP.test(a.name))return deleteBackupIds.has(a.id)?[a]:[];
  if(!QA.has(a.name))return [];
  const run=runs.get(a.workflow_run?.id);
  if(!run||run.status!=="completed")return [];
  const days=keepMain.has(a.id)?14:run.conclusion==="success"?QA.get(a.name):7;
  return age>days*DAY?[a]:[];
 });
}
async function main(){
 if(process.env.GITHUB_REPOSITORY!=="toplinkagency/portal"||process.env.GITHUB_REF!=="refs/heads/main")throw Error("Cleanup is restricted to the official main branch.");
 const token=process.env.GH_TOKEN;
 if(!token)throw Error("Missing GitHub workflow token.");
 const apply=process.env.TLA_CLEANUP_APPLY==="true";
 const base="https://api.github.com/repos/toplinkagency/portal";
 async function api(route,method="GET"){
  const response=await fetch(base+route,{method,headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error("GitHub API "+response.status+" during "+method+"; cleanup stopped.");
  return method==="DELETE"?null:response.json();
 }
 const all=[];
 for(let page=1;page<=100;page++){
  const result=await api("/actions/artifacts?per_page=100&page="+page);
  if(!Array.isArray(result.artifacts))throw Error("Invalid artifact list.");
  all.push(...result.artifacts);
  if(result.artifacts.length<100)break;
  if(page===100)throw Error("Incomplete artifact inventory; no deletion performed.");
 }
 const unique=[...new Map(all.map(a=>[a.id,a])).values()];
 const relevant=unique.filter(a=>a.expired===false&&(BACKUP.test(a.name)||QA.has(a.name)));
 const ids=[...new Set(relevant.map(a=>a.workflow_run?.id).filter(id=>Number.isSafeInteger(id)&&id>0))];
 const runs=new Map();
 for(let i=0;i<ids.length;i+=8){
  await Promise.all(ids.slice(i,i+8).map(async id=>{
   const run=await api("/actions/runs/"+id);
   if(run.id!==id)throw Error("Invalid workflow identity.");
   runs.set(id,run);
  }));
 }
 const candidates=plan(unique,runs);
 const bytes=candidates.reduce((n,a)=>n+(Number(a.size_in_bytes)||0),0);
 console.log(JSON.stringify({mode:apply?"apply":"preview",eligible:candidates.length,bytes}));
 for(const a of candidates){
  console.log((apply?"Delete ":"Would delete ")+a.name+" #"+a.id+" ("+a.size_in_bytes+" bytes)");
  if(apply)await api("/actions/artifacts/"+a.id,"DELETE");
 }
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={plan};
