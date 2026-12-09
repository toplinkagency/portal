"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{inspect,status,allowedFallbacks}=require("../tools/validate-install-evidence.cjs");
test("Missing native photographs block publication and invalid photographs also fail draft validation",()=>{
 const required={windows:{chrome:["menu","chromeTools","chromeMenu","confirm","desk"],edge:["menu","edgeTools","edgeMenu","confirm","edgeApps"]},android:{chrome:["menu","chromeAndroid","confirm","home"]},iphone:{safari:["safariShare","iosAdd","iosConfirm","home"]}};
 const fallback=id=>({id,photo:null,title:"Menu",description:"Abra o menu",cue:"Mais",glyph:"more"});
 const fake={guide:(os,browser)=>({steps:required[os][browser].map(fallback)})};
 const open=inspect(fake,__dirname,{});assert.ok(open.missing.includes("TLA Events/iphone/safari/home"));assert.ok(open.missing.includes("TLA Admin/windows/chrome/confirm"));assert.equal(status(open,false),0);assert.equal(status(open,true),1);
 const bad=inspect({guide:()=>({steps:[{id:"home",photo:{src:"../picture.svg",alt:{"pt-PT":"Menu","pt-BR":"Menu"},label:"Sistema"}}]})},__dirname,{});
 assert.equal(status(bad,false),1);assert.equal(status({missing:[],invalid:[]},true),0);
});

test("A modified WebP fails even when a reviewed filename and valid source exist", t => {
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"tla-review-"));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file="tla-guide-iphone-safari-test.webp";
 const original=fs.readFileSync(path.resolve(__dirname,"../events/tla-guide-iphone-safari-share.webp"));
 fs.writeFileSync(path.join(dir,file),original);
 const record={app:"TLA Events",origin:"physical",device:"iPhone",reviewed:"2026-12-09",platform:"iphone",sha256:crypto.createHash("sha256").update(original).digest("hex")};
 const required={windows:{chrome:["menu","chromeTools","chromeMenu","confirm","desk"],edge:["menu","edgeTools","edgeMenu","confirm","edgeApps"]},android:{chrome:["menu","chromeAndroid","confirm","home"]},iphone:{safari:["safariShare","iosAdd","iosConfirm","home"]}};
 const guides={guide:(os,browser,locale,app)=>({steps:required[os][browser].map(id=>({id,title:"Menu",description:"Abra o menu",cue:"Mais",glyph:"more",photo:os==="iphone"&&app==="TLA Events"&&id==="safariShare"?{src:"./"+file,alt:{"pt-BR":"Compartilhar","pt-PT":"Partilhar"},label:"Safari",app:"TLA Events"}:null}))})};
 assert.deepEqual(inspect(guides,dir,{[file]:record}).invalid,[]);
 fs.appendFileSync(path.join(dir,file),"changed");
 assert.deepEqual(inspect(guides,dir,{[file]:record}).invalid,["TLA Events/iphone/safari/safariShare"]);
});

test("A valid image hash cannot authorize evidence from the other portal",()=>{
 const wrong={guide:(os,browser,locale,app)=>({steps:os==="iphone"&&app==="TLA Events"?[{id:"home",photo:{app:"TLA Admin",src:"./tla-guide-iphone-safari-share.webp",label:"Safari",alt:{"pt-BR":"Menu"}}}]:[]})};
 assert.ok(inspect(wrong,__dirname,{}).invalid.includes("TLA Events/iphone/safari/home"));
});

test("Only the five named 5.7.1 documentation gaps may use textual instructions",()=>{
 const allowed=allowedFallbacks("5.7.1");assert.equal(allowed.length,5);
 assert.equal(status({missing:[...allowed],invalid:[]},true,allowed),0);
 assert.equal(status({missing:[...allowed,"TLA Events/android/chrome/menu"],invalid:[]},true,allowed),1);
 assert.equal(status({missing:[allowed[0]],invalid:[allowed[0]]},true,allowed),1);
 assert.equal(allowedFallbacks("5.7.2").length,0);assert.equal(status({missing:[allowed[0]],invalid:[]},true,allowedFallbacks("5.7.2")),1);assert.equal(status({missing:[allowed[1]],invalid:[]},true,allowedFallbacks("5.7.2")),1);assert.equal(status({missing:["TLA Events/windows/chrome/pt-BR/menu"],invalid:[]},true,allowedFallbacks("5.7.2")),1);assert.equal(status({missing:[allowed[0]],invalid:[]},true,allowedFallbacks("5.7.3")),1);
 const incomplete=inspect({guide:()=>({steps:[]})},__dirname,{});assert.equal(status(incomplete,true,allowed),1);
});

test("Chrome localized evidence cannot reuse a differently labeled capture",()=>{
 const required={windows:{chrome:["menu","chromeTools","chromeMenu","confirm","desk"],edge:["menu","edgeTools","edgeMenu","confirm","edgeApps"]},android:{chrome:["menu","chromeAndroid","confirm","home"]},iphone:{safari:["safariShare","iosAdd","iosConfirm","home"]}};
 const fake={guide:(os,browser,locale,app,ui)=>({steps:required[os][browser].map(id=>({id,title:"Menu",description:"Abra o menu",cue:"Mais",glyph:"more",photo:os==="windows"&&browser==="chrome"&&ui==="pt-BR"&&app==="TLA Events"&&id==="menu"?{app,src:"./tla-guide-english.webp",alt:{"pt-BR":"Menu"},label:"English",captureLocale:"en-US"}:null}))})};
 const result=inspect(fake,__dirname,{"tla-guide-english.webp":{app:"TLA Events",platform:"windows",locale:"en-US",job:1,sha256:"x"}},{localizedChrome:true});assert.ok(result.invalid.includes("TLA Events/windows/chrome/pt-BR/menu"));
});

test("Admin examples are explicit, hash-verified and limited to the approved three steps",()=>{
 const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
 const root=path.resolve(__dirname,".."),dir=path.join(root,"events"),ctx={window:{}};
 vm.runInNewContext(fs.readFileSync(path.join(dir,"tla-install-guides.js"),"utf8"),ctx);
 const guides=ctx.window.TLAInstallGuides,approved=JSON.parse(fs.readFileSync(path.join(root,"docs/qa/verified-install-captures.json"),"utf8"));
 const options={localizedChrome:true};
 assert.deepEqual(inspect(guides,dir,approved,options),{missing:[],invalid:[]});
 const altered={guide(...args){const result=guides.guide(...args);if(args[0]==="iphone"&&args[1]==="safari"&&args[3]==="TLA Admin"){const home=result.steps.find(s=>s.id==="home");home.photo={...home.photo,label:"TLA Admin"};}return result;}};
 assert.ok(inspect(altered,dir,approved,options).invalid.includes("TLA Admin/iphone/safari/home"));
});
