"use strict";
// Real disposable database dump, encrypted archive and independent restored database + private Storage bucket.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto"),{execFileSync}=require("node:child_process");
const {createClient}=require("@supabase/supabase-js");
const {verifyNotesCoverage,tables}=require("../tools/disaster-recovery/check-notes-coverage.cjs");
const {packPrepared,verifyArchive,extractArchive}=require("../tools/disaster-recovery/archive.cjs");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;assert.equal(api,"http://127.0.0.1:54321");
assert.equal(process.env.GITHUB_ACTIONS,"true","Restore QA runs only in the isolated Actions runner");
const names=execFileSync("docker",["ps","--filter","name=supabase_db_","--format","{{.Names}}"],{encoding:"utf8"}).trim().split("\n").filter(Boolean);
assert.equal(names.length,1,"Exactly one disposable Supabase database required");
const container=names[0],service=createClient(api,process.env.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const docker=(args,input)=>execFileSync("docker",["exec","-i",container,...args],{input,encoding:"utf8",maxBuffer:32*1048576});
const sql=(db,s)=>docker(["psql","-X","-U","postgres","-d",db,"-v","ON_ERROR_STOP=1","-Atc",s]).trim();
const load=(db,contents)=>docker(["psql","-X","-U","postgres","-d",db,"-v","ON_ERROR_STOP=1"],contents);
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
async function main(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"tla-notes-restore-qa-")),stage=path.join(root,"stage"),restoreDb="notes_restore_qa",bucket="tla-notes-restore-qa";
 try{
  for(const d of ["database","repository","storage/files"])fs.mkdirSync(path.join(stage,d),{recursive:true});
  const schema=docker(["pg_dump","-U","postgres","-d","postgres","--schema=tla_notes","--schema-only","--no-owner","--no-privileges"]);
  const data=docker(["pg_dump","-U","postgres","-d","postgres","--schema=tla_notes","--data-only","--no-owner","--no-privileges"]);
  const rows=JSON.parse(sql("postgres","select coalesce(json_agg(row_to_json(a)),'[]') from (select object_path,bytes,sha256 from tla_notes.attachments where status='ready' and source_attachment_id is null) a;"));
  assert.ok(rows.length>0,"Existing real Storage integration must have ready fixtures");
  assert.ok(Number(sql("postgres","select count(*) from tla_notes.attachments where source_attachment_id is not null"))>0,"Actual reference fixture required");
  const objects=[];
  for(const [i,r] of rows.entries()){
   const response=await service.storage.from("tla-notes-private").download(r.object_path);assert.ifError(response.error);const bytes=Buffer.from(await response.data.arrayBuffer());assert.equal(bytes.length,r.bytes);assert.equal(sha(bytes),r.sha256);
   const file="storage/files/"+String(i).padStart(8,"0")+".bin";fs.writeFileSync(path.join(stage,file),bytes,{mode:0o600});objects.push({bucket:"tla-notes-private",key:r.object_path,file,bytes:bytes.length,sha256:r.sha256});
  }
  const b=await service.storage.getBucket("tla-notes-private");assert.ifError(b.error);assert.equal(b.data.public,false);
  const buckets=[{id:b.data.id,public:b.data.public,file_size_limit:b.data.file_size_limit,allowed_mime_types:b.data.allowed_mime_types}];
  for(const [file,value] of [["database/schema.sql",schema],["database/data.sql",data],["database/roles.sql","-- local role fixtures"],["repository/source.tar","isolated test fixture"],["repository/full-history.bundle","isolated test fixture"],["storage/buckets.json",JSON.stringify(buckets)]])fs.writeFileSync(path.join(stage,file),value,{mode:0o600});
  const coverage=await verifyNotesCoverage(path.join(stage,"database/schema.sql"),path.join(stage,"database/data.sql"),buckets,objects,{required:true});assert.equal(coverage.ready,rows.length);
  const archive=path.join(root,"notes.tla.enc"),pass=crypto.randomBytes(32).toString("hex");await packPrepared(stage,archive,pass,{buckets,objects});const verified=await verifyArchive(archive,pass);assert.equal(verified.notes_coverage.ready,rows.length);
  const dest=path.join(root,"extracted");await extractArchive(archive,dest,pass);
  // Separate DB in the throwaway cluster. Minimal owner dependency is seeded from fixture IDs, not production Auth.
  sql("postgres","create database "+restoreDb+" template template0;");
  load(restoreDb,"create table public.admin_users(user_id uuid primary key);");
  const owners=sql("postgres","select user_id from public.admin_users;").split("\n").filter(Boolean);for(const owner of owners){assert.match(owner,/^[0-9a-f-]{36}$/);sql(restoreDb,"insert into public.admin_users values ('"+owner+"');");}
  load(restoreDb,fs.readFileSync(path.join(dest,"database/schema.sql"),"utf8"));
  // COPY order need not match FK order; temporarily defer trigger enforcement only in this isolated DB.
  load(restoreDb,"SET session_replication_role=replica;\n"+fs.readFileSync(path.join(dest,"database/data.sql"),"utf8")+"\nSET session_replication_role=origin;");
  for(const table of tables)assert.equal(sql(restoreDb,"select count(*) from tla_notes."+table),sql("postgres","select count(*) from tla_notes."+table),table);
  const check="select coalesce(md5(string_agg(md5(to_jsonb(d)::text),',' order by id)),'') from tla_notes.documents d";
  assert.equal(sql(restoreDb,check),sql("postgres",check),"Restored notes including rich JSON match");
  const integrity=[
   "select count(*) from tla_notes.documents d left join public.admin_users a on a.user_id=d.owner_id where a.user_id is null",
   "select count(*) from tla_notes.documents d left join tla_notes.notebooks n on n.owner_id=d.owner_id and n.id=d.notebook_id where d.notebook_id is not null and n.id is null",
   "select count(*) from tla_notes.notebooks n left join tla_notes.notebooks p on p.owner_id=n.owner_id and p.id=n.parent_id where n.parent_id is not null and p.id is null",
   "select count(*) from tla_notes.attachments a left join tla_notes.documents d on d.owner_id=a.owner_id and d.id=a.document_id where d.id is null",
   "select count(*) from tla_notes.attachments a left join tla_notes.attachments root on root.owner_id=a.owner_id and root.id=a.source_attachment_id where a.source_attachment_id is not null and (root.id is null or root.source_attachment_id is not null or root.status<>\'ready\' or root.sha256 is distinct from a.sha256 or root.bytes<>a.bytes)",
   "select count(*) from tla_notes.versions v left join tla_notes.documents d on d.owner_id=v.owner_id and d.id=v.document_id where d.id is null",
   "select count(*) from tla_notes.reminders r left join tla_notes.documents d on d.owner_id=r.owner_id and d.id=r.document_id where d.id is null",
   "select count(*) from tla_notes.document_tags x left join tla_notes.documents d on d.owner_id=x.owner_id and d.id=x.document_id left join tla_notes.tags t on t.owner_id=x.owner_id and t.id=x.tag_id where d.id is null or t.id is null"
  ];
  for(const q of integrity)assert.equal(sql(restoreDb,q),"0");
  assert.equal(sql(restoreDb,"select count(*) from tla_notes.versions v cross join lateral unnest(v.attachment_ids) x(id) left join tla_notes.attachments a on a.owner_id=v.owner_id and a.document_id=v.document_id and a.id=x.id where a.id is null"),"0");
  const created=await service.storage.createBucket(bucket,{public:false,fileSizeLimit:15728640,allowedMimeTypes:["application/octet-stream"]});assert.ifError(created.error);
  for(const obj of objects){
   const bytes=fs.readFileSync(path.join(dest,obj.file));assert.equal(sha(bytes),obj.sha256);
   const uploaded=await service.storage.from(bucket).upload(obj.key,bytes,{contentType:"application/octet-stream",upsert:false});assert.ifError(uploaded.error);
   const downloaded=await service.storage.from(bucket).download(obj.key);assert.ifError(downloaded.error);assert.equal(sha(Buffer.from(await downloaded.data.arrayBuffer())),obj.sha256);
  }
  const anon=createClient(api,process.env.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});assert.ok((await anon.storage.from(bucket).download(objects[0].key)).error);
  assert.equal(sql(restoreDb,"select count(*) from tla_notes.documents d cross join lateral unnest(tla_notes.image_ids(d.content)) r(id) where not exists(select 1 from tla_notes.attachments a where a.owner_id=d.owner_id and a.document_id=d.id and coalesce(a.source_attachment_id,a.id)=r.id and a.status='ready' and a.removed_at is null)"),"0","Restored image references remain owner/document scoped");
  console.log("PASS: actual disposable notes SQL + attachment bytes, encrypted archive, independent restored database and private Storage roundtrip");
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
