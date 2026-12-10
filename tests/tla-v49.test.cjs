"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name),"utf8");

test("V4.9: all new scripts and both inline pages are valid JS",()=>{
  for(const name of [
    "events/tla-v22.js","events/tla-v42-admin.js",
    "events/tla-v49-admin.js","events/tla-v49-neo.js","events/tla-v493-showcase.js"
  ])assert.doesNotThrow(()=>new vm.Script(read(name),{filename:name}));
  for(const name of ["events/index.html","events/admin.html"]){
    const scripts=[...read(name).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
      .map(m=>m[1]).filter(x=>x.trim());
    assert.ok(scripts.length>0);
    for(const src of scripts){
      const withoutModuleImport=src.replace(
        /^\s*import\s+\{\s*createClient\s*\}\s+from\s*[\s\S]*?;\s*/,"");
      assert.doesNotThrow(()=>new vm.Script(withoutModuleImport,{filename:name}));
    }
  }
});

test("V4.9: only one collapse control per event and advanced settings below toolbar",()=>{
  const legacy=read("events/tla-v22.js");
  const advanced=read("events/tla-v42-admin.js");
  const admin=read("events/admin.html");
  assert.match(legacy,/card\.querySelector\(":scope > \.v481-event-toolbar"\)/);
  assert.match(legacy,/card\.querySelectorAll\(":scope > \.tla-card-toggle"\)\.forEach\(x=>x\.remove\(\)\)/);
  assert.match(legacy,/card\.classList\.remove\("tla-card-collapsed"\)/);
  assert.match(advanced,/const toolbar=card\.querySelector\(":scope > \.v481-event-toolbar"\)/);
  assert.match(advanced,/anchor\.insertAdjacentElement\("afterend",expandable\)/);
  assert.match(advanced,/expandable\.classList\.add\("v49-advanced-groups"\)/);
  assert.match(admin,/toolbar\.append\(expand\)/);
  assert.match(admin,/toolbar\.append\(publicLink\)/);
  assert.match(admin,/expand\.textContent="Gerir evento"/);
  assert.match(admin,/card\.dataset\.v481Collapsed="true"/);
  assert.match(admin,/expand\.textContent=next\?"Gerir evento":"Recolher evento"/);
});

test("V4.9: circular availability keeps category, free/total and text status",()=>{
  const page=read("events/index.html");
  const css=read("events/tla-v49.css");
  assert.match(page,/const ring=element\("div","v49-ring"\)/);
  assert.match(page,/ring\.append\(count\)/);
  assert.match(page,/const free=Math\.max\(0,Math\.min\(total,available\)\)/);
  assert.match(page,/ring\.style\.setProperty\("--v49-free"/);
  assert.match(css,/conic-gradient\(var\(--v49-accent\) 0 var\(--v49-free\)/);
  assert.match(page,/card\.append\(name, ring, badge\)/);
  assert.match(page,/availablePanel\.append\(legend,categories\)/);
  assert.match(page,/Vagas livres \/ total/);
  assert.match(page,/label = "Sem vagas"/);
  assert.match(css,/conic-gradient\(var\(--v49-accent\)/);
  assert.match(css,/--v49-purple:#ab83fb/);
  assert.match(css,/--v49-blue:#7299ff/);
  assert.match(css,/--v49-teal:#40cdb4/);
  assert.match(css,/\.v49-ring \.category-count/);
  assert.match(css,/\.v49-unconfigured-state/);
});

test("V4.9: catalog square banner is isolated from the event detail view",()=>{
  const page=read("events/index.html");
  const sql=read("supabase/migrations/20261205180000_tla_events_v49_media_occupancy.sql");
  const bannerCode=page.slice(page.indexOf("function catalogCard("),page.indexOf("async function loadCatalog("));
  assert.match(bannerCode,/event\.banner_path/);
  assert.match(bannerCode,/v49-catalog-banner/);
  assert.match(read("events/tla-v49.css"),/aspect-ratio:1\/1/);
  assert.match(page,/href="\.\/tla-v49\.css(?:\?v=[0-9.]+(?:-(?:alpha|beta|rc)\.\d+)?)?"/);
  assert.match(sql,/'banner_path', x\.banner_path/);
  assert.match(sql,/ALTER TABLE public\.events ADD COLUMN IF NOT EXISTS event_banner_path/);
  assert.doesNotMatch(page.slice(page.indexOf("function renderEvent"),page.indexOf("async function loadEvent")) ,/v49-catalog-banner/);
});

test("V4.9: approved NEO originals rotate by visit with a safe fallback",()=>{
  const assets=read("events/tla-v49-admin.js");
  const neo=read("events/tla-v49-neo.js");
  for(const pose of [
    "NEO ROCKET.png","NEO HEART.png","NEO DEITADO.png",
    "NEO IPHONE.png","NEO POPCORN.png","NEO BYE.png",
    "NEO YHAA.png","NEO GRID.png","NEO HI 2.png",
    "NEO FLOATING.png","NEO FLOATING 2.png","NEO HI.png"
  ])assert.ok(assets.includes(pose));
  assert.match(neo,/sessionStorage\.getItem/);
  assert.match(neo,/sessionStorage\.setItem/);
  assert.match(neo,/crypto\.getRandomValues/);
  assert.match(neo,/tla-neo-poses/);
  assert.match(neo,/const fallback=new URL\("\.\/tla-neo-hero\.png",document\.baseURI\)\.href/);
  assert.match(neo,/wrapper\.classList\.add\("tla-v49-mascot"\)/);
  assert.doesNotMatch(neo,/tla-neo-grid\.png/);
  assert.doesNotMatch(neo,/canvas\.|toDataURL|toBlob|filter\s*:/);
});

test("V4.9: mascot ZIP importing validates bytes, CRC, size and image format",()=>{
  const src=read("events/tla-v49-admin.js");
  assert.match(src,/function crc32\(bytes\)/);
  assert.match(src,/async function unpackZip\(file\)/);
  assert.match(src,/DecompressionStream\("deflate-raw"\)/);
  assert.match(src,/crc32\(decoded\)!==checksum/);
  assert.match(src,/async function validatePNG\(blob,name\)/);
  assert.match(src,/if\(entries\.size===0\)/);
  assert.match(src,/upsert:true/);
  assert.match(src,/from\("tla-neo-poses"\)/);
  assert.match(src,/v49-neo-upload-panel/);
});

test("V4.9: event banners are validated square and stored with an audited RPC",()=>{
  const src=read("events/tla-v49-admin.js");
  const sql=read("supabase/migrations/20261205180000_tla_events_v49_media_occupancy.sql");
  assert.match(src,/bitmap\.width!==bitmap\.height/);
  assert.match(src,/file\.size>15728640/);
  assert.match(src,/tla_v49_set_event_banner/);
  assert.match(src,/tla_v49_get_event_media/);
  assert.match(src,/\.upload\(path,file/);
  assert.match(sql,/tla_v49_banner_insert/);
  assert.match(sql,/tla_v49_banner_delete/);
  assert.match(sql,/storage\.objects/);
  assert.match(sql,/event_square_banner_updated/);
  assert.match(sql,/tla_can_manage_event/);
});

test("V4.9: overview separates occupied, blocked, free and loads only expanded",()=>{
  const admin=read("events/tla-v49-admin.js");
  const sql=read("supabase/migrations/20261205180000_tla_events_v49_media_occupancy.sql");
  assert.match(admin,/Resumo de ocupação/);
  assert.match(admin,/tla_v49_event_occupancy/);
  assert.match(admin,/overview\.addEventListener\("toggle",\(\)=>\{/);
  assert.match(admin,/summaryToggle\.textContent=overview\.open/);
  assert.match(admin,/anchor\.after\(overview\)/);
  assert.match(admin,/data-event-area="configuration"/);
  assert.match(admin,/config\.after\(media\)/);
  assert.match(admin,/v491-capacity-bar/);
  assert.match(admin,/v491-capacity-segment/);
  assert.match(admin,/section\.style\.flexGrow=String\(total\)/);
  assert.match(admin,/wrap\.append\(line,captions\)/);
  assert.doesNotMatch(admin,/v49-tiles/);
  assert.match(sql,/v_total-v_occupied-v_blocked/);
  assert.match(sql,/status IN \('pending','confirmed'\)/);
  assert.match(sql,/WHERE s\.round_id=r\.id AND s\.position<=r\.capacity/);
});

test("V4.9: desktop/mobile styles avoid overflow and expose focus states",()=>{
  const css=read("events/tla-v49.css");
  assert.match(css,/@media\(max-width:850px\)/);
  assert.match(css,/@media\(max-width:600px\)/);
  assert.match(css,/@media\(max-width:365px\)/);
  assert.match(css, /minmax\(0,1fr\)/);
  assert.match(css,/focus-visible/);
  assert.match(css,/prefers-reduced-motion/);
  assert.match(css,/\.v49-media-preview/);
  assert.match(css,/\.v49-neo-upload-panel/);
});


test("V4.9.1: only authenticated admin can evaluate event permission for Storage RLS",()=>{
  const sql=read("supabase/migrations/20261205194000_tla_events_v491_storage_permission_fix.sql");
  assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.tla_can_manage_event\(uuid\) TO authenticated/);
  assert.match(sql,/REVOKE EXECUTE ON FUNCTION public\.tla_can_manage_event\(uuid\) FROM PUBLIC, anon/);
});
test("V4.9.1: upload panel supports banner replacement and deletes old Storage object",()=>{
  const admin=read("events/tla-v49-admin.js");
  assert.match(admin,/Banner do evento/);
  assert.match(admin,/upload\.textContent=remotePath\?"Substituir":"Publicar"/);
  assert.match(admin,/client\.storage\.from\("tla-event-banners"\)\.remove\(\[old\]\)/);
  assert.match(admin,/Imagem substituída\. O ficheiro anterior foi eliminado/);
});


// V5.7.4: exercise the real mascot script with isolated DOM/network doubles.
async function exerciseNeo(run,scenario){
  const fallback="https://example.test/events/tla-neo-hero.png";
  const classes=new Set();
  let ready, errorHandler, loads=0, requests=0;
  let stored=scenario.cached||null;
  const img={src:"https://example.test/events/tla-neo-grid.png",alt:"legacy",addEventListener(type,fn){if(type==="error")errorHandler=fn;}};
  const wrapper={dataset:{},isConnected:true,querySelector:()=>img,classList:{add:name=>classes.add(name)}};
  class MockImage{
    set src(value){
      loads++;
      if(scenario.image==="pending")return;
      if(scenario.image==="error"){this.onerror();return;}
      this.naturalWidth=scenario.image==="invalid"?0:200;
      this.naturalHeight=285;
      this.onload();
    }
  }
  class LocalURL{constructor(path,base){this.href=base.slice(0,base.lastIndexOf("/")+1)+path.slice(2);}}
  const env={
    URL:LocalURL,document:{baseURI:"https://example.test/events/",readyState:"loading",body:{classList:{contains:()=>false}},querySelectorAll:()=>[wrapper],addEventListener(type,fn){ready=fn;}},
    location:{search:""},URLSearchParams:class{has(){return false;}},
    sessionStorage:{getItem:()=>stored,setItem:(key,value)=>{stored=value;}},
    crypto:{getRandomValues:bytes=>{bytes[0]=scenario.random||0;return bytes;}},
    Image:MockImage,fetch:async()=>{requests++;if(scenario.network)throw Error("network");return {ok:!scenario.http,status:scenario.http?503:200,json:async()=>scenario.files};},
    AbortController:class{constructor(){this.signal={};}abort(){}},
    setTimeout:()=>1,clearTimeout:()=>{},window:{}
  };
  run(env);
  const pending=ready();
  const duringLoad=img.src;
  await pending;
  if(scenario.finalError&&errorHandler)errorHandler();
  return {duringLoad,src:img.src,pose:wrapper.dataset.v49Pose||null,visible:classes.has("tla-v49-mascot"),loads,requests,stored,fallback};
}
function verifyNeo(result,scenario,check){
  check(result.duringLoad===result.fallback,"local individual pose before inventory completes");
  check(result.visible,"mascot has stable presentation class");
  check(result.pose===scenario.pose,"selected pose");
  check(scenario.pose?result.src.endsWith("/"+scenario.pose):result.src===result.fallback,"presented asset");
  check(result.requests===1,"one inventory request");
  if(scenario.loads!==undefined)check(result.loads===scenario.loads,"no unnecessary remote image");
}
const neoFallbackScenarios=[
  {
    "name": "valid manifest",
    "files": [
      "neo-hi.png"
    ],
    "pose": "neo-hi.png"
  },
  {
    "name": "session selection",
    "files": [
      "neo-hi.png",
      "neo-heart.png"
    ],
    "cached": "neo-heart.png",
    "pose": "neo-heart.png"
  },
  {
    "name": "random selection",
    "files": [
      "neo-hi.png",
      "neo-heart.png"
    ],
    "random": 1,
    "pose": "neo-heart.png"
  },
  {
    "name": "empty inventory",
    "files": [],
    "pose": null,
    "loads": 0
  },
  {
    "name": "invalid inventory",
    "files": {
      "invalid": true
    },
    "pose": null,
    "loads": 0
  },
  {
    "name": "unsafe filenames",
    "files": [
      "tla-neo-grid.png",
      "../neo-hi.png"
    ],
    "pose": null,
    "loads": 0
  },
  {
    "name": "HTTP error",
    "http": true,
    "pose": null,
    "loads": 0
  },
  {
    "name": "network error",
    "network": true,
    "pose": null,
    "loads": 0
  },
  {
    "name": "image not found",
    "files": [
      "neo-hi.png"
    ],
    "image": "error",
    "pose": null
  },
  {
    "name": "invalid dimensions",
    "files": [
      "neo-hi.png"
    ],
    "image": "invalid",
    "pose": null
  },
  {
    "name": "slow image",
    "files": [
      "neo-hi.png"
    ],
    "image": "pending",
    "pose": null
  },
  {
    "name": "displayed image error",
    "files": [
      "neo-hi.png"
    ],
    "finalError": true,
    "pose": null
  }
];
for(const scenario of neoFallbackScenarios){
  test('V5.7.4 NEO: '+scenario.name,async()=>{
    const result=await exerciseNeo(env=>vm.runInNewContext(read('events/tla-v49-neo.js'),env),scenario);
    verifyNeo(result,scenario,(ok,why)=>assert.ok(ok,why));
  });
}
