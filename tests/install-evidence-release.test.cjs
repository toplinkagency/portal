"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{inspect,status}=require("../tools/validate-install-evidence.cjs");
test("Missing native photographs block publication and invalid photographs also fail draft validation",()=>{
 const fake={guide:()=>({steps:[{id:"home",photo:null}]})};
 const open=inspect(fake,__dirname,{});assert.ok(open.missing.includes("iphone/safari/home"));assert.ok(open.missing.includes("windows/chrome/confirm"));assert.equal(status(open,false),0);assert.equal(status(open,true),1);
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
 const record={origin:"physical",device:"iPhone",reviewed:"2026-12-09",platform:"iphone",sha256:crypto.createHash("sha256").update(original).digest("hex")};
 const guides={guide:(os)=>({steps:os==="iphone"?[{id:"safariShare",photo:{src:"./"+file,alt:{"pt-BR":"Compartilhar","pt-PT":"Partilhar"},label:"Safari"}}]:[]})};
 assert.deepEqual(inspect(guides,dir,{[file]:record}).invalid,[]);
 fs.appendFileSync(path.join(dir,file),"changed");
 assert.deepEqual(inspect(guides,dir,{[file]:record}).invalid,["iphone/safari/safariShare"]);
});
