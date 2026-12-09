"use strict";
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),crypto=require("node:crypto");
const P0=[["windows","chrome",["menu","chromeTools","chromeMenu","confirm","desk"]],["windows","edge",["menu","edgeTools","edgeMenu","confirm","edgeApps"]],["android","chrome",["menu","chromeAndroid","confirm","home"]],["iphone","safari",["safariShare","iosAdd","iosConfirm","home"]]];
function hasProvenance(record){
 return (Number.isSafeInteger(record.job)&&record.job>0)||(record.origin==="physical"&&typeof record.device==="string"&&record.device.trim().length>0&&/^\d{4}-\d{2}-\d{2}$/.test(record.reviewed));
}
function inspect(guides,dir,approved){
 const missing=new Set(),invalid=new Set(),hashes=new Map();
 for(const [os,browser,required] of P0)for(const [locale,app] of [["pt-PT","TLA Admin"],["pt-BR","TLA Events"]]){
   const guide=guides.guide(os,browser,locale,app),scope=app+"/"+os+"/"+browser;
   const ids=new Set(guide.steps.map(s=>s.id));
   for(const id of required)if(!ids.has(id))missing.add(scope+"/"+id);
   if(ids.size!==guide.steps.length)invalid.add(scope+"/duplicate-step");
   for(const step of guide.steps){
     if(!step.photo)missing.add(scope+"/"+step.id);
     for(const photo of [step.photo,step.extraPhoto].filter(Boolean)){
       const name=(photo.src||"").replace(/^\.\//,""),key=scope+"/"+step.id;
       if(!/^tla-guide-[a-z0-9-]+\.webp$/.test(name)||!photo.alt?.[locale]||!photo.label){invalid.add(key);continue;}
       const record=approved[name];
       if(photo.app!==app||!record||record.app!==app||record.platform!==os||!hasProvenance(record)){invalid.add(key);continue;}
       if(!hashes.has(name)){
         try{const b=fs.readFileSync(path.join(dir,name));hashes.set(name,b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP"?crypto.createHash("sha256").update(b).digest("hex"):null);}
         catch(e){if(e.code!=="ENOENT")throw e;hashes.set(name,null);}
       }
       if(!hashes.get(name)||hashes.get(name)!==record.sha256)invalid.add(key);
     }
   }
 }
 return {missing:[...missing],invalid:[...invalid]};
}
function status(result,strict){return result.invalid.length>0||(strict&&result.missing.length>0)?1:0;}
module.exports={inspect,status};
if(require.main===module){
 const root=path.resolve(__dirname,".."),events=path.join(root,"events"),ctx={window:{}};
 vm.runInNewContext(fs.readFileSync(path.join(events,"tla-install-guides.js"),"utf8"),ctx);
 const r=inspect(ctx.window.TLAInstallGuides,events,JSON.parse(fs.readFileSync(path.join(root,"docs/qa/verified-install-captures.json"),"utf8")));
 console.log(r.missing.length?"Capturas ainda por verificar: "+r.missing.join(", "):"Todos os passos prioritários têm capturas integradas.");
 if(r.invalid.length)console.error("Capturas inválidas ou sem correspondência com a revisão visual: "+r.invalid.join(", "));
 process.exitCode=status(r,process.env.TLA_RELEASE_REVIEW==="true");
}
