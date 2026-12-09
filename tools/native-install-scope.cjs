"use strict";
const fs=require("node:fs"),{execFileSync}=require("node:child_process");
const platforms=["windows","android","ios"];
function select(files){
 const selected=new Set();
 for(const path of files){
   if(path===".github/workflows/tla-install-captures.yml"||path==="tools/native-install-scope.cjs"||path==="tests/native-install-evidence.py"||/^events\/[^/]+\.webmanifest$/.test(path))return platforms;
   if(path.startsWith("tests/native-install-ios/"))selected.add("ios");
   for(const os of ["windows","android"])if(path==="tests/capture-install-"+os+".py")selected.add(os);
 }
 return [...selected];
}
function revisions(event){
 if(event.action!=="synchronize"||!event.before||!event.pull_request?.head?.sha)return null;
 const pair=[event.before,event.pull_request.head.sha];
 return pair.every(x=>/^[a-f0-9]{40}$/.test(x))?pair:null;
}
module.exports={select,revisions};
if(require.main===module){
 const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
 const pair=revisions(event);let targets=platforms;
 if(pair)try{const paths=execFileSync("git",["diff","--name-only","-z",...pair,"--"],{encoding:"utf8"}).split("\0").filter(Boolean);targets=select(paths);}
 catch{console.log("Base de comparação indisponível. Recolher todas as plataformas.");}
 for(const name of platforms)fs.appendFileSync(process.env.GITHUB_OUTPUT,name+"="+targets.includes(name)+"\n");
 console.log("Recolha nativa desta alteração: "+(targets.join(", ")||"sem alterações aos coletores ou aos manifestos"));
}