"use strict";
const vm=require("node:vm");
const {spawnSync}=require("node:child_process");
const assert=require("node:assert/strict");
// Parse exact JavaScript source with the same classic/module distinction as HTML.
// --check never resolves imports, fetches modules, or executes page code.
function assertInlineScripts(html,filename){
 const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m=>m[2].trim());
 let checked=0;
 for(const [,attrs,source] of scripts){
  const raw=/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
  const type=(raw?(raw[1]??raw[2]??raw[3]):"").trim().toLowerCase();
  if(type==="module"){
   const result=spawnSync(process.execPath,["--check","--input-type=module"],{input:source,encoding:"utf8",timeout:10000});
   assert.ifError(result.error);
   assert.equal(result.status,0,filename+" ES module failed syntax validation: "+result.stderr);
  }else if(!type||/^(?:text|application)\/(?:java|ecma)script$/.test(type)){
   assert.doesNotThrow(()=>new vm.Script(source,{filename}),filename);
  }else continue;
  checked++;
 }
 assert.ok(checked>0,filename+" contains no checked inline JavaScript");
 return checked;
}
module.exports={assertInlineScripts};
