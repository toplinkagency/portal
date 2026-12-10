"use strict";
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),crypto=require("node:crypto");
const P0=[["windows","chrome",["menu","chromeTools","chromeMenu","confirm","desk"]],["windows","edge",["menu","edgeTools","edgeMenu","confirm","edgeApps"]],["android","chrome",["menu","chromeAndroid","confirm","home"]],["iphone","safari",["safariShare","iosAdd","iosConfirm","home"]]];
// Release-specific documentation exception: never accepts an invalid or foreign photograph.
const FALLBACKS_571=Object.freeze([
  "TLA Events/windows/edge/edgeApps",
  "TLA Admin/android/chrome/home",
  "TLA Events/iphone/safari/safariShare",
  "TLA Admin/iphone/safari/iosConfirm",
  "TLA Admin/iphone/safari/home"
]);
// Explicitly approved public examples, not evidence that Admin was installed.
const ADMIN_EXAMPLES=Object.freeze({
 "TLA Admin/android/chrome/home":"tla-guide-android-home.webp",
 "TLA Admin/iphone/safari/iosConfirm":"tla-guide-iphone-confirm-br.webp",
 "TLA Admin/iphone/safari/home":"tla-guide-iphone-home.webp"
});
function allowedFallbacks(version){return version==="5.7.1"?FALLBACKS_571:[];}
function hasProvenance(record){
 return (Number.isSafeInteger(record.job)&&record.job>0)||(record.origin==="physical"&&typeof record.device==="string"&&record.device.trim().length>0&&/^\d{4}-\d{2}-\d{2}$/.test(record.reviewed));
}
function inspect(guides,dir,approved,{localizedChrome=false}={}){
 const missing=new Set(),invalid=new Set(),hashes=new Map();
 for(const [os,browser,required] of P0)for(const [locale,app] of [["pt-PT","TLA Admin"],["pt-BR","TLA Events"]]){
   const chrome=os==="windows"&&browser==="chrome";
   for(const ui of chrome&&localizedChrome?["en-US","pt-BR","pt-PT"]:["en-US"]){
   const guide=guides.guide(os,browser,locale,app,ui),scope=app+"/"+os+"/"+browser+(chrome&&ui!=="en-US"?"/"+ui:"");
   const ids=new Set(guide.steps.map(s=>s.id));
   for(const id of required)if(!ids.has(id)){missing.add(scope+"/"+id);invalid.add(scope+"/"+id);}
   if(ids.size!==guide.steps.length)invalid.add(scope+"/duplicate-step");
   for(const step of guide.steps){
     if(!step.photo){const key=scope+"/"+step.id;missing.add(key);if(!step.title?.trim()||!step.description?.trim()||!step.cue?.trim()||!step.glyph?.trim())invalid.add(key);}
     for(const photo of [step.photo,step.extraPhoto].filter(Boolean)){
       const name=(photo.src||"").replace(/^\.\//,""),key=scope+"/"+step.id;
       if(!/^tla-guide-[a-z0-9-]+\.webp$/.test(name)||!photo.alt?.[locale]||!photo.label){invalid.add(key);continue;}
       const record=approved[name];
       const sharedUI=app==="TLA Admin"&&os==="iphone"&&browser==="safari"&&step.id==="iosAdd"&&name==="tla-guide-iphone-events-more-pt-br.webp"&&photo.sharedBrowserUI===true&&record?.sharedBrowserUI===true&&record.app==="TLA Events";
       const sharedExample=ADMIN_EXAMPLES[key]===name&&photo.exampleApp==="TLA Events"&&record?.app==="TLA Events"&&photo.label.includes("Exemplo visual")&&photo.label.includes("TLA Admin");
       if(photo.app!==app||!record||(!sharedUI&&!sharedExample&&record.app!==app)||record.platform!==os||!hasProvenance(record)||(chrome&&localizedChrome&&(photo.captureLocale!==ui||record.locale!==ui))){invalid.add(key);continue;}
       if(!hashes.has(name)){
         try{const b=fs.readFileSync(path.join(dir,name));hashes.set(name,b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP"?crypto.createHash("sha256").update(b).digest("hex"):null);}
         catch(e){if(e.code!=="ENOENT")throw e;hashes.set(name,null);}
       }
       if(!hashes.get(name)||hashes.get(name)!==record.sha256)invalid.add(key);
     }
   }
   }
 }
 return {missing:[...missing],invalid:[...invalid]};
}
function status(result,strict,allowed=[]){return result.invalid.length>0||(strict&&result.missing.some(key=>!allowed.includes(key)))?1:0;}
module.exports={inspect,status,allowedFallbacks};
if(require.main===module){
 const root=path.resolve(__dirname,".."),events=path.join(root,"events"),ctx={window:{}};
 vm.runInNewContext(fs.readFileSync(path.join(events,"tla-install-guides.js"),"utf8"),ctx);
 const version=JSON.parse(fs.readFileSync(path.join(events,"app-version.json"),"utf8")).appVersion;
 const r=inspect(ctx.window.TLAInstallGuides,events,JSON.parse(fs.readFileSync(path.join(root,"docs/qa/verified-install-captures.json"),"utf8")),{localizedChrome:version!=="5.7.1"});
 console.log(r.missing.length?"Capturas ainda por verificar: "+r.missing.join(", "):"Todos os passos prioritários têm capturas integradas.");
 if(r.invalid.length)console.error("Capturas inválidas ou sem correspondência com a revisão visual: "+r.invalid.join(", "));
 const allowed=allowedFallbacks(version);
 const deferred=r.missing.filter(key=>allowed.includes(key));
 if(deferred.length)console.log("Passos com instruções textuais autorizadas nesta revisão: "+deferred.join(", "));
 process.exitCode=status(r,process.env.TLA_RELEASE_REVIEW==="true",allowed);
}
