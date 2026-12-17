"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
const {buildKit}=require("../tools/disaster-recovery/build-kit.cjs");
test("offline recovery kit contains allowlisted files and verifies; altered content fails",()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"kit-test-"));
 try{
  const file=path.join(temp,"kit.tar.gz"),dest=path.join(temp,"extract");fs.mkdirSync(dest);buildKit(file);
  assert.equal(spawnSync("tar",["-xzf",file,"-C",dest]).status,0);
  const verify=path.join(dest,"tools/disaster-recovery/verify-kit.cjs");
  const result=spawnSync(process.execPath,[verify],{encoding:"utf8"});assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/RECOVERY_KIT_INTEGRITY_OK/);
  fs.appendFileSync(path.join(dest,"docs/backup-vault/recovery-kit.md"),"tampered");
  assert.notEqual(spawnSync(process.execPath,[verify]).status,0);
  assert.equal(fs.existsSync(path.join(dest,".git")),false);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
});
