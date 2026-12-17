"use strict";
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../..");
const files=["docs/backup-vault/recovery-kit.md","docs/tla-disaster-recovery.md","tools/disaster-recovery/run.cjs","tools/disaster-recovery/archive.cjs","tools/disaster-recovery/crypto.cjs","tools/disaster-recovery/storage.cjs","tools/disaster-recovery/inventory.cjs","tools/disaster-recovery/check-notes-coverage.cjs","tools/disaster-recovery/check-finance-coverage.cjs","tools/disaster-recovery/restore.cjs","tools/disaster-recovery/restore-storage.cjs","tools/disaster-recovery/verify-kit.cjs"];
function buildKit(output){
 const stage=fs.mkdtempSync(path.join(os.tmpdir(),"tla-recovery-kit-"));
 try{
  const entries=files.map(name=>{
   const src=path.join(root,name),dest=path.join(stage,name);
   if(!fs.lstatSync(src).isFile())throw Error("Invalid kit source: "+name);
   fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(src,dest);
   return {path:name,sha256:crypto.createHash("sha256").update(fs.readFileSync(dest)).digest("hex")};
  });
  fs.writeFileSync(path.join(stage,"kit-manifest.json"),JSON.stringify({format:"TLA-RECOVERY-KIT",version:1,files:entries},null,2)+"\n");
  fs.mkdirSync(path.dirname(output),{recursive:true});
  const result=spawnSync("tar",["-czf",path.resolve(output),"-C",stage,"kit-manifest.json","docs","tools"],{stdio:"inherit"});
  if(result.error||result.status!==0)throw Error("Recovery Kit packaging failed");
 }finally{fs.rmSync(stage,{recursive:true,force:true});}
}
if(require.main===module)buildKit(path.resolve(process.argv[2]||"tla-recovery-kit.tar.gz"));
module.exports={buildKit};
