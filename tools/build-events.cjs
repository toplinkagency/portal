"use strict";
/* TLA Events static publish build. Content-addressed resources, no framework.
 * Usage: node tools/build-events.cjs
 * Inputs: events/**, events/app-version.json, root-level media.
 * Outputs: .site/events/{index.html,admin.html,reset-password.html,assets...}
 * Never publish the repository's Supabase migrations, tests or private files.
 */
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const root=path.resolve(__dirname,"..");
const source=path.join(root,"events");
const target=path.resolve(root,process.env.TLA_DIST_DIR||".site");
const eventsTarget=path.join(target,"events");
const meta=JSON.parse(fs.readFileSync(path.join(source,"app-version.json"),"utf8"));
if(!/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(meta.appVersion))throw Error("Invalid central appVersion");
const sha=(process.env.GITHUB_SHA||process.env.TLA_TEST_SHA||"local-build").trim();
const run=(process.env.GITHUB_RUN_ID||"local").trim();
const attempt=(process.env.GITHUB_RUN_ATTEMPT||"1").trim();
const buildId=[sha.slice(0,12),run,attempt].join("-");
const builtAt=new Date().toISOString();
if(!/^[a-zA-Z0-9._-]+$/.test(buildId))throw Error("Unsafe build identifier");
const moduleVersions={adminVersion:meta.appVersion,eventsVersion:meta.eventsVersion||meta.appVersion,resetVersion:meta.resetVersion||meta.appVersion};
for(const v of Object.values(moduleVersions))if(!/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(v))throw Error('Invalid module version');
const manifest={appVersion:meta.appVersion,...moduleVersions,buildId,gitSha:sha,builtAt};
fs.rmSync(target,{force:true,recursive:true});
fs.mkdirSync(eventsTarget,{recursive:true});
fs.writeFileSync(path.join(target,".nojekyll"),"");
const assetExtensions=new Set([".js",".css",".png",".jpg",".jpeg",".webp",".svg",".ico"]);
const files=fs.readdirSync(source,{withFileTypes:true}).filter(x=>x.isFile())
 .map(x=>x.name);
const sources=new Map(files.map(name=>[name,fs.readFileSync(path.join(source,name))]));
const emitted=new Map();
const inProgress=new Set();
function hash(buf){return crypto.createHash("sha256").update(buf).digest("hex").slice(0,14)}
function rewrite(txt){
 return txt.replace(/\.\/([a-zA-Z0-9._-]+\.(?:js|css|png|jpe?g|webp|svg|ico))/gi,
  (match,name)=>sources.has(name)&&assetExtensions.has(path.extname(name).toLowerCase())
    ? "./"+emit(name) : match
 );
}
function emit(name){
 if(emitted.has(name))return emitted.get(name);
 if(inProgress.has(name))throw Error("Asset reference cycle: "+name);
 if(!sources.has(name))throw Error("Unknown asset: "+name);
 inProgress.add(name);
 const ext=path.extname(name).toLowerCase();
 let contents=sources.get(name);
 if(ext===".css"||ext===".js"){
   contents=Buffer.from(rewrite(contents.toString("utf8")),"utf8");
 }
 const output=name.slice(0,-ext.length)+"."+hash(contents)+ext;
 fs.writeFileSync(path.join(eventsTarget,output),contents);
 emitted.set(name,output);
 inProgress.delete(name);
 return output;
}
for(const name of files){
 const ext=path.extname(name).toLowerCase();
 if(assetExtensions.has(ext))emit(name);
}
// The stable manifest URL references immutable icons for each deployment.
for (const name of files.filter(file => file.endsWith(".webmanifest"))) {
  fs.writeFileSync(path.join(eventsTarget,name),rewrite(sources.get(name).toString("utf8")));
}
for(const name of files.filter(x=>x.endsWith(".html"))){
 let html=rewrite(sources.get(name).toString("utf8"));
 const pageVersion=name==="admin.html"?moduleVersions.adminVersion:name==="reset-password.html"?moduleVersions.resetVersion:moduleVersions.eventsVersion;
 // Source HTML also works with Pages branch publishing. The Actions build
 // replaces those concrete source metadata values with this deployment's ID.
 for(const [field,value] of [
   ["tla-build-id",buildId],
   ["tla-app-version",pageVersion]
 ]){
   const pattern=new RegExp('(<meta\\s+name="'+field+'"\\s+content=")[^"]*(")',"i");
   if(!pattern.test(html))throw Error("Missing "+field+" meta on "+name);
   html=html.replace(pattern,(_,prefix,suffix)=>prefix+value+suffix);
 }
 html=html.replace(/__TLA_BUILD_ID__/g,buildId)
   .replace(/__TLA_APP_VERSION__/g,pageVersion);
 fs.writeFileSync(path.join(eventsTarget,name),html);
}

for(const filename of fs.readdirSync(root)){
 const full=path.join(root,filename);
 if(!fs.statSync(full).isFile())continue;
 if(/\.(png|jpe?g|webp|svg)$/i.test(filename)){
   fs.copyFileSync(full,path.join(target,filename));
 }
}
if(process.env.TLA_FINANCE_DEV==='1')require('../financeiro/integration/preview-build.cjs').addFinancePreview(target);
if(process.env.TLA_FINANCE_RELEASE==='1')require('../financeiro/integration/production-build.cjs').addFinanceProduction(target,{sha,buildId});
// Compatibility: retain the global build ID for previously cached watchers, but
// new clients compare their own deterministic content fingerprint.
const {moduleFingerprint}=require('./module-fingerprint.cjs');
for(const [page,key,kind] of [['index.html','eventsBuildId','events'],['admin.html','adminBuildId','admin'],['reset-password.html','resetBuildId','reset']]){
 const file=path.join(eventsTarget,page),html=fs.readFileSync(file,'utf8');
 const id=moduleFingerprint(eventsTarget,page,kind);
 manifest[key]=id;
 fs.writeFileSync(file,html.replace(/(<meta\s+name="tla-build-id"\s+content="[^"]+"\s*>)/i,'$1\n  <meta name="tla-module-build-id" content="'+id+'">'));
}
fs.writeFileSync(path.join(eventsTarget,"version.json"),JSON.stringify(manifest,null,2)+"\n");
require("./disaster-recovery/build-kit.cjs").buildKit(path.join(target,"tla-recovery-kit.tar.gz"));
// Published-site total, NOT repository size. A fixed-width string gives this
// file a stable byte length so the report includes its own exact byte count.
// Only public build metadata is published; no API tokens or account billing.
const reportFile=path.join(target,"build-report.json");
const report={manifest,hashedAssets:Object.fromEntries(emitted),publishedBytes:"000000000000"};
fs.writeFileSync(reportFile,JSON.stringify(report,null,2)+"\n");
function publishedBytes(dir){
 let total=0;
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const file=path.join(dir,entry.name);
  if(entry.isDirectory())total+=publishedBytes(file);
  else if(entry.isFile())total+=fs.statSync(file).size;
 }
 return total;
}
const bytes=publishedBytes(target);
if(bytes>=1e12)throw Error("Published build exceeds supported size range");
report.publishedBytes=String(bytes).padStart(12,"0");
fs.writeFileSync(reportFile,JSON.stringify(report,null,2)+"\n");
if(publishedBytes(target)!==bytes)throw Error("Published site byte count is not stable");
console.log(JSON.stringify({version:manifest,assets:emitted.size,pages:["index.html","admin.html","reset-password.html"]},null,2));
