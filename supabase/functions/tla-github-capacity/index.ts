/**
 * TLA Events V4.16 | Private Super Admin GitHub capacity collector.
 * Backend cache and hourly cron prevent browser-origin GitHub API fan-out.
 * No GitHub token is required for public metrics; optional read-only token
 * in backend secret TLA_GITHUB_MONITOR_TOKEN permits richer official metrics.
 */
import { sessionStatus } from "../_shared/admin-session.ts";
import {readVaultStatus,VAULT_REPO} from "./vault-metadata.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import {
  GITHUB_REPO,GITHUB_OWNER,GITHUB_API,PAGES_ORIGIN,LIMITS,REFERENCE_VERIFIED_AT,
  SOURCE_URL,BILLING_URL,metric,missing,summary,parsePublishedSize,
  summarizeArtifacts,capacityAlerts,isFresh
} from "./metrics.mjs";
const SUPABASE_URL=Deno.env.get("SUPABASE_URL")||"";
const SERVICE_KEY=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const GH_TOKEN=Deno.env.get("TLA_GITHUB_MONITOR_TOKEN")||"";
const VAULT_TOKEN=Deno.env.get("TLA_BACKUP_VAULT_READ_TOKEN")||"";
const client=SUPABASE_URL&&SERVICE_KEY?createClient(SUPABASE_URL,SERVICE_KEY,{
  auth:{persistSession:false,autoRefreshToken:false}
}):null;
const allowedOrigins=new Set(["https://toplinkagency.github.io","http://localhost:5500",
 "http://127.0.0.1:5500","http://localhost:5173","http://127.0.0.1:5173"]);
const cors=origin=>({
 "Vary":"Origin","Access-Control-Allow-Methods":"POST, OPTIONS",
 "Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type",
 ...(allowedOrigins.has(origin)?{"Access-Control-Allow-Origin":origin}:{})
});
function json(body,status=200,origin=""){
 return new Response(JSON.stringify(body),{status,headers:{...cors(origin),
  "Content-Type":"application/json; charset=utf-8",
  "Cache-Control":"no-store,private,max-age=0","X-Content-Type-Options":"nosniff",
  "Referrer-Policy":"no-referrer"}});
}
const compactError=e=>e instanceof Error?e.message.slice(0,120):"Indisponível";
function safeEqual(a,b){
 if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length||a.length<40)return false;
 let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);
 return x===0;
}
async function authenticate(req){
 if(!client)return {error:json({error:"Serviço indisponível."},503,req.headers.get("Origin")||"")};
 const key=req.headers.get("x-tla-cron-key");
 if(key){
  const {data,error}=await client.from("tla_github_capacity_control").select("cron_key").eq("id",1).maybeSingle();
  if(error||!safeEqual(key,data?.cron_key))return {error:json({error:"Não autorizado."},403,req.headers.get("Origin")||"")};
  return {cron:true,actor:null};
 }
 const token=/^Bearer\s+([^\s]+)$/i.exec(req.headers.get("Authorization")||"")?.[1];
 if(!token)return {error:json({error:"Sessão obrigatória."},401,req.headers.get("Origin")||"")};
 const {data:auth,error:authError}=await client.auth.getUser(token);
 if(authError||!auth?.user)return {error:json({error:"Sessão inválida."},401,req.headers.get("Origin")||"")};
 const permission=await sessionStatus(req);
 if(permission!==200)return {error:json({error:"Sessão indisponível."},permission,req.headers.get("Origin")||"")};
 const {data:actor,error:roleError}=await client.from("admin_users")
  .select("user_id,role,is_active,account_status,must_change_password")
  .eq("user_id",auth.user.id).maybeSingle();
 if(roleError)return {error:json({error:"Não foi possível verificar permissões."},503,req.headers.get("Origin")||"")};
 if(!actor||actor.role!=="super_admin"||actor.is_active!==true||
    actor.account_status!=="active"||actor.must_change_password!==false)
  return {error:json({error:"Acesso exclusivo ao Super Admin."},403,req.headers.get("Origin")||"")};
 return {cron:false,actor:auth.user.id};
}
async function httpJSON(url,headers={}){
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetch(url,{headers:{
   "Accept":"application/vnd.github+json","User-Agent":"TLA-Events-Capacity-Monitor/4.16",
   ...(GH_TOKEN&&new URL(url).origin===GITHUB_API?{"Authorization":"Bearer "+GH_TOKEN}:{}),...headers},
   signal:controller.signal,cache:"no-store"});
  if(!response.ok)return {ok:false,status:response.status,
   limited:response.status===429||response.status===403&&response.headers.get("x-ratelimit-remaining")==="0"};
  const obj=await response.json();
  return {ok:true,data:obj};
 }catch{return {ok:false,status:0,limited:false};}
 finally{clearTimeout(timeout);}
}
function api(path){return httpJSON(GITHUB_API+path);}
function retain(previous,next){
 if(next?.status==="available")return next;
 return previous?.status==="available"||previous?.status==="stale"?
   {...previous,status:"stale",note:"Dados anteriores — atualização indisponível.",stale:true}:next;
}
async function collect(previous=null){
 const now=new Date().toISOString();
 const route="/repos/"+GITHUB_REPO;
 const [repo,pages,workflowRuns,cacheUsage,cacheLimit,website,retention]=await Promise.all([
  api(route),api(route+"/pages"),
  api(route+"/actions/runs?per_page=100"),
  api(route+"/actions/cache/usage"),
  api(route+"/actions/cache/storage-limit"),
  httpJSON(PAGES_ORIGIN+"/portal/build-report.json"),
  api(route+"/contents/.github/workflows/tla-disaster-backup.yml")
 ]);
 const errors=[];
 if(!repo.ok)errors.push("repositório");
 if(!workflowRuns.ok)errors.push("workflows");
 const repoObj=repo.ok?repo.data:null;
 const publicRepo=repoObj?.private===false;
 const repository=repo.ok&&Number.isFinite(repoObj.size)
  ?metric(repoObj.size*1024,LIMITS.repoRecommended,"recommendation",
      "Referência recomendada para origem GitHub Pages; não é limite universal.")
  :missing("API do repositório indisponível.",LIMITS.repoRecommended,"recommendation");
 const bytes=website.ok?parsePublishedSize(website.data):null;
 const pagesSite=bytes!==null?metric(bytes,LIMITS.pagesPublished,"technical",
    "Tamanho dos ficheiros reais do último build publicado.",{buildId:website.data.manifest?.buildId||null})
   :missing("Tamanho do site publicado indisponível.",LIMITS.pagesPublished,"technical");
 const cacheBytes=cacheUsage.ok?Number(cacheUsage.data?.active_caches_size_in_bytes):NaN;
 const cacheCount=cacheUsage.ok?Number(cacheUsage.data?.active_caches_count):NaN;
 const configuredGB=cacheLimit.ok?Number(cacheLimit.data?.max_cache_size_gb):NaN;
 const hasConfigured=Number.isFinite(configuredGB)&&configuredGB>0;
 const cache=Number.isFinite(cacheBytes)&&cacheBytes>=0
  ?metric(cacheBytes,hasConfigured?configuredGB*1e9:LIMITS.actionsCacheIncluded,
       hasConfigured?"configured":"included",
       hasConfigured?"Capacidade configurada no GitHub.":"Referência incluída de 10 GB; configuração real não confirmada.",
       {count:Number.isInteger(cacheCount)?cacheCount:null})
  :missing("API de cache não autorizada ou indisponível.",LIMITS.actionsCacheIncluded,"included");
 const relevant=[
  "TLA Events — Build and Deploy Pages",
  "TLA Events — Disaster Backup (encrypted)",
  "TLA Events Browser Layout QA",
  "TLA Events Quality Gate",
  "TLA Events V4.8 Security & Regression",
  "TLA V4.11 — Disaster Recovery QA"
 ];
 const runs=workflowRuns.ok&&Array.isArray(workflowRuns.data.workflow_runs)
  ?relevant.map(name=>{
    const run=workflowRuns.data.workflow_runs.find(r=>r.name===name&&r.head_branch==="main");
    return {name,status:run?.status||"unavailable",conclusion:run?.conclusion||null,
      runAt:run?.created_at||null,runId:Number.isSafeInteger(run?.id)?run.id:null};
   }):[];
 const deployment=runs.find(r=>r.name===relevant[0])||null;
 let artifactsList=[],artifactsComplete=true,artifactCount=0;
 for(let page=1;page<=10;page++){
  const result=await api(route+"/actions/artifacts?per_page=100&page="+page);
  if(!result.ok){artifactsComplete=false;break;}
  if(!Array.isArray(result.data?.artifacts)){artifactsComplete=false;break;}
  artifactsList.push(...result.data.artifacts);
  artifactCount=Number(result.data.total_count);
  if(!Number.isFinite(artifactCount)){artifactsComplete=false;break;}
  if(artifactsList.length>=artifactCount)break;
  if(page===10)artifactsComplete=false;
 }
 const artifacts=summarizeArtifacts(artifactsList,artifactsComplete);
 if(artifacts.status==="available"){
  artifacts.referenceBytes=LIMITS.actionsArtifactsFreeAccount;
  artifacts.referenceType="conditional-account";
  artifacts.planConfirmed=repoObj?.owner?.plan?.name||null;
  artifacts.note="Uso do repositório; 500 MB é franquia GitHub Free da conta, não limite do repositório.";
 }
 let retentionDays=null;
 if(retention.ok&&typeof retention.data?.content==="string"){
  try{
   const source=atob(retention.data.content.replace(/\s/g,""));
   const match=source.match(/retention-days:\s*(\d+)/);
   if(match)retentionDays=Number(match[1]);
  }catch{ /* not supplied */ }
 }
 if(artifacts.status==="available")artifacts.retentionDays=retentionDays;
 const pagesStatus=pages.ok?String(pages.data?.status||"unknown"):
   website.ok?"Publicado · site acessível":
   deployment?.conclusion==="success"?"Deployment concluído":"unavailable";
 const traffic=missing("O GitHub não disponibiliza o tráfego mensal real de Pages nesta API.",
   LIMITS.pagesMonthlyBandwidthSoft,"soft");
 const billing=missing("Consumo faturável agregado indisponível sem permissões de faturação.");
 const metrics={
  repository:retain(previous?.metrics?.repository,repository),
  pagesSite:retain(previous?.metrics?.pagesSite,pagesSite),
  pagesTraffic:traffic,artifacts:retain(previous?.metrics?.artifacts,artifacts),
  cache:retain(previous?.metrics?.cache,cache),
  billing
 };
 const rateLimited=[repo,pages,workflowRuns,cacheUsage,cacheLimit,retention].some(x=>x.limited);
 const hasMain=repo.ok||workflowRuns.ok||website.ok||artifacts.status==="available";
 const levels=capacityAlerts(metrics,!hasMain);
 return {snapshot:{
   repository:GITHUB_REPO,sourceVerifiedAt:REFERENCE_VERIFIED_AT,
   sources:{pages:SOURCE_URL,billing:BILLING_URL},
   limits:LIMITS,checkedAt:now,
   repoVisibility:repoObj?.visibility||(publicRepo?"public":repoObj?.private===true?"private":null),
   repoPlan:repoObj?.owner?.plan?.name||null,pagesStatus,
   isPublic:publicRepo,workflowRuns:runs,deployment,
   metrics,summary:summary(metrics,now),
   rateLimited,partial:errors.length>0||Object.values(metrics).some(m=>m.status!=="available"),
   failureSources:errors,planNote:"O plano não é deduzido de um repositório público."},
  levels,hasMain
 };
}
async function state(){
 const {data,error}=await client.from("tla_github_capacity_state")
  .select("snapshot,sampled_at,last_attempt_at,last_error,lock_until").eq("id",1).maybeSingle();
 if(error)throw new Error("Falha na leitura da cache.");
 return data;
}
async function refresh(force=false){
 const prev=await state();
 const {data:claimed,error}=await client.rpc("tla_github_capacity_claim",{p_force:force});
 if(error)throw new Error("Falha no bloqueio de recolha.");
 if(claimed!==true)return {state:prev,updated:false};
 try{
  const collected=await collect(prev?.snapshot);
  if(!collected.hasMain){
   await client.rpc("tla_github_capacity_commit",{
    p_snapshot:null,p_levels:{github_unavailable:"attention"},
    p_error:"GitHub API indisponível ou rate limit"
   });
   return {state:await state(),updated:false};
  }
  const {error:commitError}=await client.rpc("tla_github_capacity_commit",{
   p_snapshot:collected.snapshot,p_levels:collected.levels,p_error:null
  });
  if(commitError)throw new Error("Falha ao persistir a recolha.");
  return {state:await state(),updated:true};
 }catch(error){
  await client.rpc("tla_github_capacity_commit",{
   p_snapshot:null,p_levels:{github_unavailable:"attention"},p_error:"Falha temporária de recolha"
  });
  return {state:await state(),updated:false};
 }
}
async function alerts(user){
 const {data,error}=await client.from("tla_github_capacity_notifications")
  .select("id,metric,level,title,created_at,read_at")
  .eq("recipient_user_id",user).order("created_at",{ascending:false}).limit(40);
 if(error)throw new Error("Não foi possível consultar os alertas.");
 const list=data||[];
 const {count}=await client.from("tla_github_capacity_notifications")
  .select("id",{count:"exact",head:true}).eq("recipient_user_id",user).is("read_at",null);
 return {items:list.map(a=>({...a,id:"github:"+a.id,kind:"github_capacity"})),
   unread_count:count??0};
}
async function markAlerts(user,id){
 let query=client.from("tla_github_capacity_notifications").update({read_at:new Date().toISOString()})
   .eq("recipient_user_id",user).is("read_at",null);
 if(id){
  if(typeof id!=="string"||!/^github:[0-9a-f]{8}-[0-9a-f-]{27,}$/.test(id))
   throw new Error("Identificador inválido.");
  query=query.eq("id",id.slice(7));
 }
 const {error}=await query;
 if(error)throw new Error("Falha ao atualizar notificações.");
 return {success:true};
}
async function externalConfirmation(){
 const {data,error}=await client.from("tla_backup_external_copies").select("repository,artifact_id,run_id,artifact_created_at,confirmed_at").eq("repository",VAULT_REPO).order("artifact_created_at",{ascending:false}).limit(1).maybeSingle();
 if(error)return {confirmation_status:"unavailable",confirmation:null};
 return {confirmation_status:"available",confirmation:data||null};
}
async function externalHistory(before:number|null=null){
 let query=client.from("tla_backup_external_copies").select("artifact_id,run_id,artifact_created_at,confirmed_at").eq("repository",VAULT_REPO).order("artifact_id",{ascending:false}).limit(51);
 if(before!==null)query=query.lt("artifact_id",before);
 const {data,error}=await query;
 const rows=error?[]:data||[];
 return {confirmation_history_status:error?"unavailable":"available",confirmation_history:rows.slice(0,50),confirmation_history_next:rows.length>50?rows[49].artifact_id:null};
}
async function confirmExternal(identity,payload){
 const vault=await readVaultStatus(VAULT_TOKEN);
 const a=vault.artifact;
 if(!a||payload.artifact_id!==a.id||payload.run_id!==a.run_id)return {status:409,body:{success:false,error:"A cópia já não corresponde à última disponível. Atualize o estado."}};
 const {error}=await client.from("tla_backup_external_copies").upsert({
   repository:VAULT_REPO,artifact_id:a.id,run_id:a.run_id,
   artifact_created_at:a.created_at,artifact_expires_at:a.expires_at,zip_digest:a.zip_digest,
   confirmed_by:identity.actor
 },{onConflict:"repository,artifact_id",ignoreDuplicates:true});
 if(error)return {status:503,body:{success:false,error:"Não foi possível guardar a confirmação."}};
 const confirmation=await externalConfirmation();
 if(confirmation.confirmation_status!=="available")return {status:503,body:{success:false,error:"Confirmação não verificável."}};
 return {status:200,body:{success:true,...confirmation}};
}
Deno.serve(async req=>{
 const origin=req.headers.get("Origin")||"";
 if(req.method==="OPTIONS")return new Response(null,{status:origin&&!allowedOrigins.has(origin)?403:204,headers:cors(origin)});
 if(origin&&!allowedOrigins.has(origin))return json({error:"Origem não autorizada."},403,origin);
 if(req.method!=="POST")return json({error:"Método não permitido."},405,origin);
 if(!client)return json({error:"Serviço indisponível."},503,origin);
 const identity=await authenticate(req);
 if(identity.error)return identity.error;
 let payload={};
 try{payload=await req.json();}catch{return json({error:"Pedido inválido."},400,origin);}
 if(!payload||typeof payload!=="object"||Array.isArray(payload))
  return json({error:"Pedido inválido."},400,origin);
 const action=payload.action;
 if(!["get","refresh","alerts","mark_read","backup_vault","backup_external_confirm","backup_external_history"].includes(action))return json({error:"Ação inválida."},400,origin);
 if(identity.cron&&action!=="refresh")return json({error:"Ação não autorizada."},403,origin);
 try{
  if(action==="backup_vault"){
   const [vault,confirmation,history]=await Promise.all([readVaultStatus(VAULT_TOKEN),externalConfirmation(),externalHistory()]);
   const copy=confirmation.confirmation;
   const externalCurrent=confirmation.confirmation_status==="available"&&Boolean(copy)&&Date.now()-Date.parse(copy.artifact_created_at)>=0&&Date.now()-Date.parse(copy.artifact_created_at)<7*86400000;
   const readiness={recent_copies:vault.checks?.recent_copies??0,scheduled_copy_verified:vault.checks?.scheduled_copy_verified===true,external_copy_confirmed:externalCurrent,
    verified_operational:vault.status==="available"&&(vault.checks?.recent_copies??0)>=2&&vault.checks?.scheduled_copy_verified===true&&externalCurrent};
   return json({success:true,vault,...confirmation,...history,readiness},200,origin);
  }
  if(action==="backup_external_history"){
   const before=payload.before;
   if(!Number.isSafeInteger(before)||before<=0)return json({error:"Cursor inválido."},400,origin);
   const result=await externalHistory(before);
   return json({success:result.confirmation_history_status==="available",...result},result.confirmation_history_status==="available"?200:503,origin);
  }
  if(action==="backup_external_confirm"){
   const result=await confirmExternal(identity,payload);
   return json(result.body,result.status,origin);
  }
  if(action==="alerts")return json({success:true,...await alerts(identity.actor)},200,origin);
  if(action==="mark_read")return json(await markAlerts(identity.actor,payload.id??null),200,origin);
  const force=action==="refresh"&&!identity.cron;
  const result=await refresh(force);
  const data=result.state||await state();
  const cached=data?.snapshot||null;
  if(!cached)return json({success:false,error:"Monitorização ainda indisponível.",
   last_error:data?.last_error||null},503,origin);
  const stale=!isFresh(data.sampled_at,Date.now(),75);
  return json({success:true,snapshot:cached,updated:result.updated,
    stale,lastAttemptAt:data.last_attempt_at,
    lastError:data.last_error||null,source:"github-api-backend-cache"},200,origin);
 }catch(e){
  console.error("TLA_GITHUB_CAPACITY_ERROR",compactError(e).replace(/[^a-zA-Z _-]/g,""));
  return json({error:"Serviço temporariamente indisponível."},503,origin);
 }
});
