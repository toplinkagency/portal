"use strict";
// Explicit operational invocation only. No credentials in browser, no scheduled production activation.
const assert=require("node:assert/strict");
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function processCleanup({rpc,remove},limit=50){
 if(!Number.isInteger(limit)||limit<1||limit>100)throw Error("Cleanup batch limit");
 const totals={purged:0,references:0,reservations:0,status:"bounded"};
 for(let i=0;i<limit;i++){
  const row=await rpc("cleanup_claim",{});
  if(row.status==="empty"||row.status==="retention_paused"){totals.status=row.status;return totals;}
  if(row.status==="reference_pruned"){totals.references++;continue;}
  if(row.status==="reservation_pruned"){totals.reservations++;continue;}
  if(row.status!=="claimed"||!uuid.test(row.id)||!uuid.test(row.token)||typeof row.object_path!=="string"||row.object_path.split("/").length!==3||!row.object_path.split("/").every(x=>uuid.test(x))||row.object_path.split("/").at(-1)!==row.id)throw Error("Invalid cleanup claim");
  await remove(row.object_path);
  const result=await rpc("cleanup_finish",{p_id:row.id,p_token:row.token});
  if(result.status!=="purged")throw Error("Cleanup finalization failed");
  totals.purged++;
 }return totals;
}
async function main(){
 assert.equal(process.env.TLA_NOTES_CLEANUP_APPROVED,"yes","Explicit operational approval required");
 const base=new URL(process.env.TLA_BACKUP_SUPABASE_URL||"");
 if(base.protocol!=="https:"||!base.hostname.endsWith(".supabase.co"))throw Error("Expected Supabase HTTPS endpoint");
 const secret=process.env.TLA_BACKUP_SERVICE_ROLE_KEY;
 if(!secret||secret.length<20)throw Error("Service credential unavailable");
 const request=async(uri,method,body)=>{const response=await fetch(base.origin+uri,{method,headers:{apikey:secret,Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error("Cleanup API HTTP "+response.status);return response.json();};
 const result=await processCleanup({rpc:(name,args)=>request("/rest/v1/rpc/tla_notes_"+name,"POST",args),remove:key=>request("/storage/v1/object/tla-notes-private","DELETE",{prefixes:[key]})});
 console.log("NOTES_CLEANUP "+JSON.stringify(result));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={processCleanup};
