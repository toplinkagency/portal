"use strict";
const fs=require("node:fs");
const path=require("node:path");
const readline=require("node:readline");
const eventsPublic=new Set(["events","event_rounds","event_slots","event_waitlist","registrations","round_category_access","tla_event_asset_cleanup","tla_event_metric_snapshots","tla_lookup_rate_limits","tla_registration_rate_limits"]);
const adminPublic=new Set(["admin_users","audit_logs","event_permissions","tla_admin_event_view_prefs","tla_event_notifications","tla_github_capacity_alert_state","tla_github_capacity_control","tla_github_capacity_notifications","tla_github_capacity_state","tla_login_rate_limit"]);
const minimum={events:["public.events","public.registrations","public.event_rounds","tla_withdrawal.requests"],admin:["public.admin_users","public.audit_logs","tla_security.devices"],notes:["tla_notes.documents","tla_notes.attachments"],finance:["tla_finance.expenses","tla_finance.payments","tla_finance.coin_sales"]};
function group(schema,table){
 if(schema==="tla_finance")return "finance";
 if(schema==="tla_notes")return "notes";
 if(schema==="tla_security"||schema==="public"&&adminPublic.has(table))return "admin";
 if(["tla_automation","tla_contact","tla_requirement","tla_sponsors","tla_withdrawal"].includes(schema)||schema==="public"&&eventsPublic.has(table))return "events";
 return "other";
}
function expected(file){
 const value=JSON.parse(fs.readFileSync(file,"utf8"));
 if(!Array.isArray(value)||!value.length||value.length>10000)throw Error("Invalid live backup inventory");
 const keys=new Set();
 for(const x of value){
  if(typeof x?.schema!=="string"||typeof x?.table!=="string"||!/^(?:public|tla_[a-z0-9_]+)$/.test(x.schema)||!/^[a-z_][a-z0-9_]*$/.test(x.table))throw Error("Unsupported application table identifier in inventory");
  const key=x.schema+"."+x.table;
  if(keys.has(key))throw Error("Duplicate live table");
  keys.add(key);
 }
 for(const values of Object.values(minimum))for(const key of values)if(!keys.has(key))throw Error("Required live table missing: "+key);
 return keys;
}
async function scan(file,kind){
 const lines=readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity});
 const found=new Set();
 const pattern=kind==="schema"?/^CREATE TABLE (?:IF NOT EXISTS )?"?([a-z_][a-z0-9_]*)"?\."?([a-z_][a-z0-9_]*)"?\s*\(/i:/^COPY "?([a-z_][a-z0-9_]*)"?\."?([a-z_][a-z0-9_]*)"?\s*\(.*\) FROM stdin;$/i;
 let inCopy=false;
 for await(const line of lines){
  if(inCopy){if(line==="\\.")inCopy=false;continue;}
  const m=pattern.exec(line);
  if(m)found.add(m[1]+"."+m[2]);
  if(kind==="data"&&/^COPY .+ FROM stdin;$/i.test(line))inCopy=true;
 }
 if(inCopy)throw Error("Incomplete COPY data");
 return found;
}
async function verifyInventory(root,{required=false}={}){
 const before=path.join(root,"database/inventory-before.json"),after=path.join(root,"database/inventory-after.json");
 const exists=fs.existsSync(before),existsAfter=fs.existsSync(after);
 if(!exists&&!existsAfter&&!required)return {status:"NOT_VERIFIED",modules:{}};
 if(!exists||!existsAfter)throw Error("Missing live inventory boundary");
 const a=expected(before),b=expected(after);
 if(a.size!==b.size||[...a].some(x=>!b.has(x)))throw Error("Application table inventory changed during export");
 const [schema,data]=await Promise.all([scan(path.join(root,"database/schema.sql"),"schema"),scan(path.join(root,"database/data.sql"),"data")]);
 const modules=Object.fromEntries(["events","admin","notes","finance","other"].map(x=>[x,{expected:0,verified:0}]));
 const missing=[];
 for(const key of a){
  const [s,t]=key.split(".");const m=modules[group(s,t)];m.expected++;
  if(schema.has(key)&&data.has(key))m.verified++;else missing.push(key);
 }
 if(missing.length)throw Error("Application backup missing table coverage: "+missing.join(", "));
 return {status:"VERIFIED_TABLE_COVERAGE",expected:a.size,verified:a.size,modules};
}
module.exports={verifyInventory,scan};
