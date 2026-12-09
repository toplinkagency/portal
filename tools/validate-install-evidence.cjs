"use strict";
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.resolve(__dirname,".."),events=path.join(root,"events"),source=path.join(events,"tla-install-guides.js");
if(fs.existsSync(source)){
 const ctx={window:{}};vm.runInNewContext(fs.readFileSync(source,"utf8"),ctx);
 const missing=[];
 for(const [os,browser] of [["windows","chrome"],["windows","edge"],["android","chrome"],["iphone","safari"]]){
   const guide=ctx.window.TLAInstallGuides.guide(os,browser,"pt-PT","TLA Admin");
   for(const step of guide.steps){
     if(!step.photo?.src||!fs.existsSync(path.join(events,step.photo.src)))missing.push(os+"/"+browser+"/"+step.id);
   }
 }
 console.log(missing.length?"Capturas ainda por verificar: "+missing.join(", "):"Todos os passos prioritários têm capturas integradas.");
 if(missing.length&&process.env.TLA_RELEASE_REVIEW==="true")process.exitCode=1;
}
