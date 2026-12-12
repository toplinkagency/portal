"use strict";
// Cross-check SQL snapshot with archived Storage bytes, including removed ready objects.
// Never print identifiers, filenames, SQL contents, or private metadata.
const fs=require("node:fs"),readline=require("node:readline");
const tables=["settings","notebooks","documents","tags","document_tags","versions","templates","preferences","attachments","reminders","export_grants","capacity_audit","retention_audit"];
const bucketId="tla-notes-private";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest=/^[0-9a-f]{64}$/;
async function readSchema(file){
 const found=new Set();let present=false;
 const reader=readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity});
 for await(const line of reader){
  if(/^CREATE SCHEMA (?:IF NOT EXISTS )?"?tla_notes"?\s*;/i.test(line))present=true;
  const m=/^CREATE TABLE (?:IF NOT EXISTS )?"?tla_notes"?\."?([a-z_]+)"?\s*\(/i.exec(line);if(m){present=true;found.add(m[1]);}
 }return {present,found};
}
async function readData(file){
 const found=new Set(),ready=new Map(),physicalById=new Map(),aliases=[];let inCopy=false,columns=null,active=false;
 const reader=readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity});
 for await(const line of reader){
  if(inCopy){
   if(line==="\\."){inCopy=false;active=false;columns=null;continue;}
   if(!active)continue;
   const values=line.split("\t");if(values.length!==columns.length)throw Error("Notes attachment COPY malformed");
   const row=Object.fromEntries(columns.map((name,i)=>[name,values[i]]));
   if(row.status!=="ready")continue;
   if(!uuid.test(row.owner_id)||!uuid.test(row.document_id)||!uuid.test(row.id)||!/^\d+$/.test(row.bytes)||!digest.test(row.sha256))throw Error("Notes ready attachment metadata invalid");
   const bytes=Number(row.bytes),key=row.owner_id+"/"+row.document_id+"/"+row.id;
   if(!Number.isSafeInteger(bytes)||bytes<1||bytes>15728640||ready.has(key))throw Error("Notes ready attachment metadata invalid");
   const entry={bytes,sha256:row.sha256,owner:row.owner_id};
   if(row.source_attachment_id&&row.source_attachment_id!=="\\N"){if(!uuid.test(row.source_attachment_id)||row.source_attachment_id===row.id)throw Error("Invalid notes attachment reference");aliases.push({...entry,source:row.source_attachment_id});}
   else{if(physicalById.has(row.id))throw Error("Duplicate physical attachment");physicalById.set(row.id,entry);ready.set(key,entry);}
   continue;
  }
  if(!/^COPY .+ FROM stdin;$/i.test(line))continue;
  inCopy=true;
  const m=/^COPY "?tla_notes"?\."?([a-z_]+)"?\s*\(([^)]+)\) FROM stdin;$/i.exec(line);
  if(!m)continue;
  if(found.has(m[1]))throw Error("Duplicate notes COPY section");
  found.add(m[1]);active=m[1]==="attachments";
  if(active){columns=m[2].split(",").map(x=>x.trim().replace(/^"|"$/g,""));if(!["id","owner_id","document_id","status","bytes","sha256"].every(x=>columns.includes(x)))throw Error("Notes attachment COPY columns missing");}
 }
 if(inCopy)throw Error("Incomplete COPY dump");
 for(const a of aliases){const root=physicalById.get(a.source);if(!root||root.owner!==a.owner||root.bytes!==a.bytes||root.sha256!==a.sha256)throw Error("Notes backup attachment reference invalid");}
 return {found,ready};
}
async function verifyNotesCoverage(schemaFile,dataFile,buckets,objects,{required=false}={}){
 const [schema,data]=await Promise.all([readSchema(schemaFile),readData(dataFile)]);
 if(!Array.isArray(buckets)||!Array.isArray(objects))throw Error("Invalid Storage manifest");
 const matches=buckets.filter(b=>b.id===bucketId),notesObjects=objects.filter(o=>o.bucket===bucketId);
 const present=required||schema.present||data.found.size>0||matches.length>0||notesObjects.length>0;
 if(!present)return {present:false,ready:0,objects:0};
 const missing=tables.filter(t=>!schema.found.has(t)||!data.found.has(t));
 if(missing.length)throw Error("Notes backup missing required table coverage: "+missing.join(", "));
 if(matches.length!==1||matches[0].public!==false)throw Error("Notes backup requires exactly one private bucket");
 const byKey=new Map();
 for(const o of notesObjects){if(typeof o.key!=="string"||o.key.split("/").length!==3||!o.key.split("/").every(x=>uuid.test(x))||byKey.has(o.key)||!digest.test(o.sha256)||!Number.isSafeInteger(o.bytes)||o.bytes<1||o.bytes>15728640)throw Error("Invalid notes Storage manifest");byKey.set(o.key,o);}
 let missingCount=0,mismatch=0;
 for(const [key,r] of data.ready){const o=byKey.get(key);if(!o)missingCount++;else if(o.bytes!==r.bytes||o.sha256!==r.sha256)mismatch++;}
 if(missingCount||mismatch)throw Error("Notes backup attachment reconciliation failed (missing "+missingCount+", mismatched "+mismatch+")");
 return {present:true,ready:data.ready.size,objects:notesObjects.length};
}
module.exports={verifyNotesCoverage,tables};
