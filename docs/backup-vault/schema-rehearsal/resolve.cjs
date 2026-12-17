"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process");
const stage=path.join(process.env.RUNNER_TEMP,"tla-schema-rehearsal"),mirror=path.join(stage,"portal.git");
const git=(...args)=>cp.execFileSync("git",["-C",mirror,...args],{stdio:["ignore","pipe","pipe"],maxBuffer:4*1024*1024});
const sha=/^[a-f0-9]{40}$/;
const hash=b=>crypto.createHash("sha256").update(b).digest("hex");
const fail=()=>{throw Error("Invalid or unreviewed migration request");};
const base=git("rev-parse","refs/heads/main").toString().trim();
if(!sha.test(base))fail();
function readBlob(commit,file,blob,pattern){
 if(typeof file!=="string"||!pattern.test(file)||!sha.test(blob||""))fail();
 const entry=git("ls-tree",commit,"--",file).toString().trimEnd();
 if(entry!=="100644 blob "+blob+"\t"+file)fail();
 const data=git("cat-file","blob",blob);
 if(!data.length||data.length>2*1024*1024)fail();
 return data;
}
const sqlPattern=/^(supabase\/migrations|financeiro\/integration|docs\/backup-vault\/reviews)\/[a-zA-Z0-9_-]+\.sql$/;
const mode=process.env.TLA_MODE;
const request={format:1,mode,base_sha:base,reviewed_tooling_sha:"e1b14882802d5f8c40fab47824a2ede63137048b",run_id:process.env.GITHUB_RUN_ID,run_attempt:process.env.GITHUB_RUN_ATTEMPT,requested_utc:new Date().toISOString()};
if(mode==="pilot"){
 if([process.env.TLA_OPERATION,process.env.TLA_CANDIDATE,process.env.TLA_MANIFEST_PATH,process.env.TLA_MANIFEST_BLOB].some(Boolean))fail();
 const file="supabase/migrations/20261217093215_tla_v5715_backup_external_copies.sql",blob="e76f7168f5c2073ed6de456143a974d79e06fabf";
 const data=readBlob(base,file,blob,sqlPattern);
 fs.writeFileSync(path.join(stage,"migration.sql"),data,{mode:0o600});
 request.operation_id="schema-pilot-"+process.env.GITHUB_RUN_ID;request.candidate_sha=base;
 request.migration={path:file,blob_sha:blob,sha256:hash(data)};
}else if(mode==="candidate"){
 const candidate=process.env.TLA_CANDIDATE,operation=process.env.TLA_OPERATION;
 if(!sha.test(candidate||"")||! /^[a-zA-Z0-9][a-zA-Z0-9._-]{5,79}$/.test(operation||"")||git("cat-file","-t",candidate).toString().trim()!=="commit")fail();
 git("merge-base","--is-ancestor",base,candidate);
 if(!git("for-each-ref","--contains",candidate,"--format=%(refname)","refs/heads").toString().trim())fail();
 const manifest=readBlob(candidate,process.env.TLA_MANIFEST_PATH,process.env.TLA_MANIFEST_BLOB,/^docs\/backup-vault\/reviews\/[a-zA-Z0-9_-]+\.json$/);
 const m=JSON.parse(manifest.toString("utf8"));
 if(m.format!==1||m.operation_id!==operation||m.base_sha!==base||Object.keys(m).sort().join(",")!=="base_sha,fingerprint,format,migration,operation_id,post_gate,pre_gate")fail();
 request.operation_id=operation;request.candidate_sha=candidate;request.manifest={path:process.env.TLA_MANIFEST_PATH,blob_sha:process.env.TLA_MANIFEST_BLOB,sha256:hash(manifest)};
 const seen=new Set();
 for(const key of ["migration","pre_gate","post_gate","fingerprint"]){
  const item=m[key];if(!item||Object.keys(item).sort().join(",")!=="blob_sha,path"||seen.has(item.path))fail();
  seen.add(item.path);const data=readBlob(candidate,item.path,item.blob_sha,sqlPattern);
  // Candidate SQL is reviewed by the operator and runs only against the disposable local clone.
  // Reject psql shell/include/connect meta commands; this is defense-in-depth, not a SQL sandbox.
  if(/^\s*\\/m.test(data.toString("utf8")))fail();
  fs.writeFileSync(path.join(stage,key+".sql"),data,{mode:0o600});
  request[key]={...item,sha256:hash(data)};
 }
}else fail();
fs.writeFileSync(path.join(stage,"request.json"),JSON.stringify(request,null,2)+"\n",{mode:0o600});
console.log("Reviewed schema-only request resolved. No production credentials used.");
