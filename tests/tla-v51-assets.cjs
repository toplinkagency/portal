"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const crypto=require("node:crypto");
const base=process.argv[2]?new URL("events/",process.argv[2]):null;
const health=process.argv[3]==="--health";
if(health)assert.equal(base?.href,"https://toplinkagency.github.io/portal/events/","Health check targets the official public deployment only");
else assert.equal(process.argv.length<=3,true,"Unknown smoke option");
const root=path.resolve(__dirname,"../.site/events");
const source=require("../events/app-version.json");
const version=source.appVersion;
const {pages,verifyManifest,verifyHealthManifest,verifyPageIdentity}=require("../tools/release-contract.cjs");
async function read(name){
  assert.match(name,/^[a-zA-Z0-9._-]+$/);
  if(!base)return fs.readFile(path.join(root,name));
  const url=new URL(name,base);
  url.searchParams.set("verify",process.env.GITHUB_SHA+"-"+Date.now());
  const res=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(10000)});
  assert.equal(res.status,200,name);return Buffer.from(await res.arrayBuffer());
}
async function verify(){
  const [v,doc,web]=await Promise.all(["version.json","index.html","site.webmanifest"].map(read));
  const release=JSON.parse(v),manifest=JSON.parse(web),html=doc.toString("utf8");
  if(health)verifyHealthManifest(release,source);
  else verifyManifest(release,source,process.env.GITHUB_SHA);
  verifyPageIdentity(html,release,pages[0]);
  assert.ok(html.includes('rel="manifest" href="./site.webmanifest"'));
  assert.equal(manifest.id,"/portal/events/");
  for(const field of ["start_url","scope"])assert.equal(manifest[field],"./");
  assert.equal(manifest.display,"standalone");
  if(base){
    const endpoint=html.match(/const CATALOG_API_URL\s*=\s*"(https:\/\/[^"]+)"/);
    assert.ok(endpoint,"Missing public catalog endpoint");
    const response=await fetch(endpoint[1],{headers:{Origin:base.origin},signal:AbortSignal.timeout(10000),cache:"no-store"});
    assert.equal(response.status,200,"Public catalog must load without authentication");
    assert.equal(response.headers.get("access-control-allow-origin"),base.origin);
    const {events}=await response.json();
    assert.ok(Array.isArray(events) && events.every(e=>typeof e.slug==="string" && typeof e.name==="string"));
    console.log("Public catalog verified:",events.length,"events");
  }
  const refs=manifest.icons.map(icon=>icon.src.replace(/^\.\//,""));
  for(const pattern of ["tla-public-actions","tla-public-catalog","tla-public","tla-calendar"]){
    const hit=html.match(new RegExp("\\./("+pattern+"\\.[0-9a-f]{14}\\.(?:js|css|svg))"));assert.ok(hit,pattern);refs.push(hit[1]);
  }
  const admin=JSON.parse(await read("admin.webmanifest"));assert.notEqual(admin.id,manifest.id);assert.equal(admin.start_url,"./admin.html");assert.equal(admin.scope,"./admin.html");assert.equal(admin.display,"standalone");
  for(const icon of admin.icons)refs.push(icon.src.replace(/^\.\//,""));
  const [adminPage,resetPage]=await Promise.all(["admin.html","reset-password.html"].map(read));
  verifyPageIdentity(adminPage.toString("utf8"),release,pages[1]);
  verifyPageIdentity(resetPage.toString("utf8"),release,pages[2]);
  function linked(source,asset,ext){
    const match=source.match(new RegExp("\\./("+asset+"\\.[0-9a-f]{14}\\."+ext+")"));
    assert.ok(match,asset+" missing from the deployed page");refs.push(match[1]);return match[1];
  }
  linked(html,"tla-v590-public-status","js");
  assert.equal(linked(html,"tla-v590-maintenance","css"),linked(adminPage.toString(),"tla-v590-maintenance","css"));
  const backdrop=linked(html,"tla-backdrop","css");
  assert.equal(linked(adminPage.toString(),"tla-backdrop","css"),backdrop);
  assert.equal(linked(resetPage.toString(),"tla-backdrop","css"),backdrop);
  for(const ext of ["css","js"]){
    linked(html,"tla-result",ext);linked(adminPage.toString(),"tla-admin-controls",ext);
  }
  for(const ext of ["js","css"])assert.equal(linked(html,"tla-install-assistant",ext),linked(adminPage.toString(),"tla-install-assistant",ext));
  const assistant=await read(linked(html,"tla-install-assistant","js"));
  linked(assistant.toString(),"tla-install-guides","js");
  const styles=(await read(backdrop)).toString();
  for(const variant of ["desktop","tablet","mobile"])linked(styles,"tla-background-"+variant,"webp");
  for(const name of new Set(refs)){
    const bytes=await read(name),hash=crypto.createHash("sha256").update(bytes).digest("hex").slice(0,14);
    assert.ok(name.includes("."+hash+"."),"Invalid published digest for "+name);
  }
  console.log(health?"Public release identity and catalog health verified (not exact main SHA or authenticated health)":"Public assets verified",JSON.stringify({checkedAt:new Date().toISOString(),appVersion:version,gitSha:release.gitSha,buildId:release.buildId,files:new Set(refs).size}));
}
(async()=>{for(let attempt=1;;attempt++){try{await verify();return;}catch(e){if(!base||attempt>=(health?3:15))throw e;console.log("Waiting for the deployed assets",attempt);await new Promise(r=>setTimeout(r,5000));}}})().catch(err=>{console.error(err);process.exitCode=1;});
