"use strict";
const {spawnSync}=require("node:child_process"),path=require("node:path");
let failed=false;
for(const name of ["firefox","webkit"]){const result=spawnSync(process.execPath,[path.join(__dirname,"notes-workspace-browser.cjs")],{env:{...process.env,TLA_NOTES_BROWSER:name},stdio:"inherit",timeout:180000});if(result.error||result.status!==0){console.error("Notes browser matrix failed: "+name+" ("+(result.error?.code||result.status||result.signal||"unknown")+")");failed=true;}}
if(failed)process.exitCode=1;
