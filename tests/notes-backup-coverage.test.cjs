"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto");
const {verifyNotesCoverage,tables}=require("../tools/disaster-recovery/check-notes-coverage.cjs");
const {packPrepared,verifyArchive,extractArchive}=require("../tools/disaster-recovery/archive.cjs");
const id=crypto.randomUUID(),owner=crypto.randomUUID(),doc=crypto.randomUUID(),key=owner+"/"+doc+"/"+id,bytes=Buffer.from("Private note attachment fixture"),hash=crypto.createHash("sha256").update(bytes).digest("hex");
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"notes-backup-")),stage=path.join(root,"stage");
 for(const dir of ["database","repository","storage/files"])fs.mkdirSync(path.join(stage,dir),{recursive:true});
 const schema=tables.map(t=>'CREATE TABLE "tla_notes"."'+t+'" (\n id uuid\n);').join("\n");
 const data=tables.map(t=>t==="attachments"?'COPY "tla_notes"."attachments" (id, owner_id, document_id, status, bytes, sha256) FROM stdin;\n'+[id,owner,doc,"ready",bytes.length,hash].join("\t")+"\n\\.\n":"COPY tla_notes."+t+" (id) FROM stdin;\n\\.\n").join("");
 const bucket={id:"tla-notes-private",public:false},obj={bucket:bucket.id,key,file:"storage/files/00000000.bin",bytes:bytes.length,sha256:hash};
 for(const [name,value] of [["database/schema.sql",schema],["database/data.sql",data],["database/roles.sql","-- fixture"],["repository/source.tar","fixture"],["repository/full-history.bundle","fixture"],["storage/buckets.json",JSON.stringify([bucket])],[obj.file,bytes]])fs.writeFileSync(path.join(stage,name),value);
 return {root,stage,schema:path.join(stage,"database/schema.sql"),data:path.join(stage,"database/data.sql"),bucket,obj};
}
test("private notes coverage rejects omitted table, missing object, altered hash and public bucket",async()=>{
 const f=fixture();try{
  assert.deepEqual(await verifyNotesCoverage(f.schema,f.data,[f.bucket],[f.obj]),{present:true,ready:1,objects:1});
  await assert.rejects(verifyNotesCoverage(f.schema,f.data,[f.bucket],[]),/reconciliation/);
  await assert.rejects(verifyNotesCoverage(f.schema,f.data,[f.bucket],[{...f.obj,sha256:"0".repeat(64)}]),/reconciliation/);
  await assert.rejects(verifyNotesCoverage(f.schema,f.data,[{...f.bucket,public:true}],[f.obj]),/private bucket/);
  fs.writeFileSync(f.schema,fs.readFileSync(f.schema,"utf8").replace('CREATE TABLE "tla_notes"."reminders"','CREATE TABLE "tla_notes"."missing"'));
  await assert.rejects(verifyNotesCoverage(f.schema,f.data,[f.bucket],[f.obj]),/reminders/);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
test("encrypted notes snapshot extracts exact private attachment, and incomplete archive is rejected",async()=>{
 const f=fixture();try{
  const file=path.join(f.root,"backup.tla.enc"),pass="fixture-not-a-production-backup-key-123456";
  await packPrepared(f.stage,file,pass,{buckets:[f.bucket],objects:[f.obj]});
  const result=await verifyArchive(file,pass);assert.equal(result.notes_coverage.ready,1);assert.equal(result.status,"INTEGRITY_OK_NOT_RESTORE_TESTED");
  const dest=path.join(f.root,"extracted");await extractArchive(file,dest,pass);assert.deepEqual(fs.readFileSync(path.join(dest,f.obj.file)),bytes);
  const bad=path.join(f.root,"missing.tla.enc");await packPrepared(f.stage,bad,pass,{buckets:[f.bucket],objects:[]});await assert.rejects(verifyArchive(bad,pass),/reconciliation/);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
test("pre-notes backup remains compatible and explicit required scope fails closed",async()=>{
 const f=fixture();try{fs.writeFileSync(f.schema,"-- legacy");fs.writeFileSync(f.data,"-- legacy");
 assert.deepEqual(await verifyNotesCoverage(f.schema,f.data,[],[]),{present:false,ready:0,objects:0});
 await assert.rejects(verifyNotesCoverage(f.schema,f.data,[],[],{required:true}),/coverage/);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});


test("alias backup resolves immutable same-owner root and rejects missing or mismatched references",async()=>{
 const f=fixture();try{
  const alias=crypto.randomUUID(),aliasDoc=crypto.randomUUID(),source=fs.readFileSync(f.data,"utf8");
  const original=[id,owner,doc,"ready",bytes.length,hash].join("\t");
  const row=[alias,owner,aliasDoc,"ready",bytes.length,hash,id].join("\t");
  const data=source.replace("bytes, sha256)","bytes, sha256, source_attachment_id)").replace(original,original+"\t\\N\n"+row);
  fs.writeFileSync(f.data,data);
  assert.deepEqual(await verifyNotesCoverage(f.schema,f.data,[f.bucket],[f.obj]),{present:true,ready:1,objects:1});
  fs.writeFileSync(f.data,data.replace(row,row.replace(owner,crypto.randomUUID())));
  await assert.rejects(verifyNotesCoverage(f.schema,f.data,[f.bucket],[f.obj]),/reference invalid/);
  fs.writeFileSync(f.data,data.replace(row,row.replace(hash,"0".repeat(64))));
  await assert.rejects(verifyNotesCoverage(f.schema,f.data,[f.bucket],[f.obj]),/reference invalid/);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
