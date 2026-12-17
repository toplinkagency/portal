"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const root=path.resolve(__dirname,"../.."),manifest=JSON.parse(fs.readFileSync(path.join(root,"kit-manifest.json"),"utf8"));
const expected=["docs/backup-vault/recovery-kit.md","docs/tla-disaster-recovery.md","tools/disaster-recovery/run.cjs","tools/disaster-recovery/archive.cjs","tools/disaster-recovery/crypto.cjs","tools/disaster-recovery/storage.cjs","tools/disaster-recovery/inventory.cjs","tools/disaster-recovery/check-notes-coverage.cjs","tools/disaster-recovery/check-finance-coverage.cjs","tools/disaster-recovery/restore.cjs","tools/disaster-recovery/restore-storage.cjs","tools/disaster-recovery/verify-kit.cjs"];
if(manifest.format!=="TLA-RECOVERY-KIT"||manifest.version!==1||!Array.isArray(manifest.files)||manifest.files.length!==expected.length)throw Error("Invalid kit manifest");
const files=new Map(manifest.files.map(e=>[e.path,e.sha256]));
if(files.size!==expected.length)throw Error("Duplicate kit entry");
for(const name of expected){
 const file=path.join(root,name),st=fs.lstatSync(file),sha=files.get(name);
 if(!st.isFile()||typeof sha!=="string"||!/^[a-f0-9]{64}$/.test(sha)||crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")!==sha)throw Error("Kit integrity failure: "+name);
}
console.log("RECOVERY_KIT_INTEGRITY_OK — verify provenance independently; restore not tested.");
