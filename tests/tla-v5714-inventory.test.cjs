"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {verifyInventory}=require("../tools/disaster-recovery/inventory.cjs");
test("dynamic inventory checks new tables, old archives, and schema drift",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"tla-inventory-"));
 try{
  const db=path.join(root,"database");fs.mkdirSync(db);
  assert.equal((await verifyInventory(root)).status,"NOT_VERIFIED");
  const tables=["public.events","public.registrations","public.event_rounds","tla_withdrawal.requests","public.admin_users","public.audit_logs","tla_security.devices","tla_notes.documents","tla_notes.attachments","tla_finance.expenses","tla_finance.payments","tla_finance.coin_sales","tla_finance.new_feature"];
  const rows=tables.map(k=>{const [schema,table]=k.split(".");return {schema,table};});
  const write=(file,value)=>fs.writeFileSync(path.join(db,file),value);
  write("inventory-before.json",JSON.stringify(rows));write("inventory-after.json",JSON.stringify(rows));
  write("schema.sql",tables.map(k=>"CREATE TABLE "+k+" (id integer);").join("\n"));
  write("data.sql",tables.map(k=>"COPY "+k+" (id) FROM stdin;\n\\.").join("\n"));
  const result=await verifyInventory(root,{required:true});
  assert.equal(result.modules.finance.verified,4);
  write("data.sql",tables.slice(0,-1).map(k=>"COPY "+k+" (id) FROM stdin;\n\\.").join("\n"));
  await assert.rejects(verifyInventory(root),/new_feature/);
  write("inventory-after.json",JSON.stringify(rows.slice(0,-1)));
  await assert.rejects(verifyInventory(root),/changed during export/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
