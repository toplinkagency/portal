"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
const js=fs.readFileSync(path.resolve(__dirname,"../events/tla-account-access.js"),"utf8");
function node(){return {children:[],append(...children){this.children.push(...children);}};}
const context={window:{},document:{createElement:node},Intl,Date,Map};vm.runInNewContext(js,context);
const {load,append}=context.window.TLAAccountAccess;
test("Account access presents Brasília dates with their source and separates missing evidence from errors",async()=>{
 const active={is_active:true,account_status:"active",user_id:"test"};
 async function view(data,error=null,account=active){const card=node();const rows=await load({rpc:async name=>{assert.equal(name,"tla_admin_account_last_access");return {data,error};}});append(card,account,rows);return card.children[0]?.children;}
 for(const [source,label] of [["login","Último início de sessão"],["activity","Atividade administrativa"]]){
   const ts="2026-12-10T01:12:00Z";const result=await view([{account_id:"test",accessed_at:ts,access_source:source}]);
   assert.equal(result[1].dateTime,ts);assert.match(result[1].textContent,/09\/12\/2026.*22:12.*Brasília/);assert.ok(result[2].includes(label));
 }
 assert.ok((await view([{account_id:"test",access_source:"none"}])).includes("Sem acesso registado"));
 assert.ok((await view(null,{code:"503"})).includes("Informação indisponível"));
 assert.equal(await view([],null,{...active,account_status:"blocked"}),undefined);
});
