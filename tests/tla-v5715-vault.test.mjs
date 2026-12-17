import test from "node:test";
import assert from "node:assert/strict";
import {readVaultStatus,VAULT_REPO} from "../supabase/functions/tla-github-capacity/vault-metadata.mjs";
const now=Date.parse("2026-12-17T00:00:00Z");
const date=h=>new Date(now+h*3600000).toISOString();
const run={id:123,head_branch:"main",path:".github/workflows/tla-disaster-backup.yml",event:"schedule",status:"completed",conclusion:"success",created_at:date(-2)};
const artifact={id:234,name:"tla-disaster-backup-123",expired:false,size_in_bytes:100,created_at:date(-1),expires_at:date(300),workflow_run:{id:123},digest:"sha256:"+"a".repeat(64)};
function mock({privateRepo=true,runs=[run],artifacts=[artifact],failure=false}={}){
 return async (url,options)=>{
  assert.ok(url.startsWith("https://api.github.com/repos/"+VAULT_REPO));
  assert.equal(options.redirect,"error");
  assert.equal(options.headers.Authorization,"Bearer read-only-test-token");
  if(failure)return {ok:false,status:404};
  const data=url.endsWith(VAULT_REPO)?{full_name:VAULT_REPO,private:privateRepo}:url.includes("/artifacts?")?{artifacts}:{workflow_runs:runs};
  return {ok:true,json:async()=>data};
 };
}
test("private vault status never treats missing token or inaccessible repository as successful",async()=>{
 assert.equal((await readVaultStatus("",{request:()=>{throw Error("network not allowed")},now})).status,"not_configured");
 assert.equal((await readVaultStatus("read-only-test-token",{request:mock({privateRepo:false}),now})).status,"not_private");
 assert.equal((await readVaultStatus("read-only-test-token",{request:mock({failure:true}),now})).status,"unavailable");
});
test("private vault reports actual artifacts only, rejects expired or untrusted runs",async()=>{
 const get=request=>readVaultStatus("read-only-test-token",{request,now});
 const ok=await get(mock());assert.equal(ok.status,"available");assert.equal(ok.artifact.id,234);
 assert.equal((await get(mock({artifacts:[{...artifact,expired:true}]}))).status,"no_recent_artifact");
 assert.equal((await get(mock({runs:[{...run,head_branch:"dev"}]}))).status,"no_recent_artifact");
 assert.equal((await get(mock({artifacts:[{...artifact,created_at:date(-40)}]}))).status,"stale");
 assert.equal((await get(mock({runs:[{...run,id:124,created_at:date(-.5),conclusion:"failure"},run]}))).status,"latest_failed");
});

test("cutover readiness counts distinct recent runs and requires an actual scheduled artifact",async()=>{
 const second={...run,id:124,event:"workflow_dispatch",created_at:date(-5)};
 const secondArtifact={...artifact,id:235,name:"tla-disaster-backup-124",workflow_run:{id:124},created_at:date(-4)};
 const request=async url=>({ok:true,json:async()=>url.endsWith(VAULT_REPO)?{full_name:VAULT_REPO,private:true}:url.includes("/runs/123/artifacts")?{artifacts:[artifact]}:url.includes("/runs/124/artifacts")?{artifacts:[secondArtifact]}:{workflow_runs:[run,second]}});
 const result=await readVaultStatus("read-only-test-token",{request,now});
 assert.equal(result.checks.recent_copies,2);assert.equal(result.checks.scheduled_copy_verified,true);
 const only=await readVaultStatus("read-only-test-token",{request:mock({runs:[{...run,event:"workflow_dispatch"}]}),now});
 assert.equal(only.checks.recent_copies,1);assert.equal(only.checks.scheduled_copy_verified,false);
});

test("V5.7.16 occupancy uses a complete inventory, not monthly billing or readiness sample",async()=>{
 const expired={...artifact,id:235,expired:true,size_in_bytes:400};
 const other={...artifact,id:236,name:"other-artifact",size_in_bytes:20};
 const request=async url=>({ok:true,json:async()=>url.endsWith(VAULT_REPO)?{full_name:VAULT_REPO,private:true}:url.includes("/actions/artifacts?")?{total_count:3,artifacts:[artifact,expired,other]}:url.includes("/runs/123/artifacts")?{artifacts:[artifact]}:{workflow_runs:[run]}});
 const result=await readVaultStatus("test-token",{request,now});
 assert.deepEqual(result.storage,{status:"available",count:2,bytes:120});
 assert.equal(result.history[0].event,"schedule");
 assert.equal(result.history[0].size_in_bytes,100);
 assert.equal(result.history[0].artifact_state,"available");
 const incomplete=async url=>url.includes("/actions/artifacts?")?{ok:true,json:async()=>({total_count:3,artifacts:[artifact]})}:request(url);
 const partial=await readVaultStatus("test-token",{request:incomplete,now});
 assert.equal(partial.storage.status,"unavailable");assert.equal(partial.status,"available");assert.equal(partial.history[0].artifact_state,"unknown");
});
