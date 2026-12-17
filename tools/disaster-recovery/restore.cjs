"use strict";
/* Operator-only recovery of a verified archive to a NEW Supabase project.
 * Does not modify the active project, publish Pages, or switch traffic.
 * No successful rehearsal is required to invoke this command.
 */
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {spawnSync}=require("node:child_process");
const {extractArchive}=require("./archive.cjs");
const {guardTarget}=require("./restore-storage.cjs");
const PROD="zuhozwndujsnnxkrcopk";

function databaseEnvironment(env){
  const ref=env.TLA_RESTORE_TARGET_REF;
  guardTarget({url:env.TLA_RESTORE_TARGET_URL,ref,approval:env.TLA_RESTORE_APPROVAL});
  if(ref===PROD)throw Error("Destino de produção proibido.");
  const url=new URL(env.TLA_RESTORE_DB_URL||"");
  const user=decodeURIComponent(url.username);
  const password=decodeURIComponent(url.password);
  const direct=url.hostname==="db."+ref+".supabase.co"&&user==="postgres";
  const pooler=/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname)&&user==="postgres."+ref;
  if(!["postgres:","postgresql:"].includes(url.protocol)||!(direct||pooler)||!password||
     url.port&&url.port!=="5432"||url.pathname!=="/postgres"||url.hash||
     [...url.searchParams].some(([key,value])=>key!=="sslmode"||!["require","verify-full"].includes(value))){
    throw Error("A ligação PostgreSQL deve corresponder ao projeto novo (porta 5432, SSL).");
  }
  const clean=Object.fromEntries(Object.entries(env).filter(([k])=>!/^PG/i.test(k)));
  delete clean.TLA_RESTORE_DB_URL;
  delete clean.TLA_BACKUP_PASSPHRASE;
  delete clean.TLA_RESTORE_TARGET_SERVICE_KEY;
  return {...clean,PGHOST:url.hostname,PGPORT:"5432",PGUSER:user,PGPASSWORD:password,
    PGDATABASE:"postgres",PGSSLMODE:"verify-full",PGCONNECT_TIMEOUT:"15"};
}
function psql(args,env,capture=false){
  const result=spawnSync("psql",["-X","-w","-v","ON_ERROR_STOP=1",...args],
    {env,encoding:"utf8",stdio:["ignore",capture?"pipe":"ignore","ignore"],maxBuffer:1024*1024});
  if(result.error||result.status!==0)throw Error("PostgreSQL recusou a operação. Verifique a ligação, CA/TLS, extensões e permissões do destino; não prossiga para comutação.");
  return result.stdout||"";
}
function restoreDatabase(root,env){
  const db=databaseEnvironment(env);
  const check=psql(["-At","-c","select (select count(*) from pg_tables where schemaname='public' or schemaname like 'tla\\_%' escape '\\')+(select count(*) from auth.users)+(select count(*) from storage.objects)+(select count(*) from storage.buckets)"],db,true).trim();
  if(check!=="0")throw Error("O destino não está vazio. Crie um projeto novo; nunca restaure sobre dados existentes.");
  const files=["roles.sql","schema.sql","data.sql"].map(n=>path.join(root,"database",n));
  for(const file of files)if(!fs.statSync(file,{throwIfNoEntry:false})?.isFile())throw Error("Componente SQL em falta.");
  psql(["--single-transaction","-f",files[0],"-f",files[1],"-c","SET session_replication_role = replica","-f",files[2]],db);
}
async function recover(file,env=process.env){
  databaseEnvironment(env); // Check destination BEFORE decrypting or writing.
  if(!env.TLA_RESTORE_TARGET_SERVICE_KEY||env.TLA_RESTORE_TARGET_SERVICE_KEY.length<20)throw Error("Credencial Storage do destino em falta.");
  if(!env.TLA_BACKUP_PASSPHRASE||env.TLA_BACKUP_PASSPHRASE.length<20)throw Error("Palavra-passe de backup em falta.");
  if(!file||!fs.statSync(file,{throwIfNoEntry:false})?.isFile())throw Error("Indique o arquivo .tla.enc.");
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"tla-recovery-"));
  try{
    const root=path.join(temp,"verified");
    await extractArchive(file,root,env.TLA_BACKUP_PASSPHRASE);
    restoreDatabase(root,env);
    console.log("DATABASE_RESTORED_TO_NEW_PROJECT");
    const storage=spawnSync(process.execPath,[path.join(__dirname,"restore-storage.cjs"),root],{env,stdio:["ignore","inherit","inherit"]});
    if(storage.error||storage.status!==0)throw Error("Base de dados restaurada, mas Storage incompleto. Não comute o portal. Retome apenas o Storage com extract e restore-storage.cjs.");
    console.log("RECOVERY_DATA_AND_STORAGE_COMPLETED — configure Auth, Edge Functions, secrets and Pages; validate before switching traffic.");
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
if(require.main===module)recover(process.argv[2]).catch(e=>{console.error("RECOVERY_ERROR: "+e.message);process.exitCode=1;});
module.exports={databaseEnvironment,restoreDatabase,recover};
