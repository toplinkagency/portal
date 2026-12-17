"use strict";
/* TLA V4.11 — Super Admin disaster recovery visibility and local file-check.
 * GitHub API is used only to read public workflow metadata, never credentials.
 * Restoration of production is deliberately forbidden from the browser.
 */
(()=>{
 const $=id=>document.getElementById(id);
 const WORKFLOW="https://github.com/toplinkagency/portal/actions/workflows/tla-disaster-backup.yml";
 const API="https://api.github.com/repos/toplinkagency/portal";
 const setText=(id,value)=>{const el=$(id);if(el)el.textContent=value;};
 const pill=(id,level,label)=>{const el=$(id);if(el){el.dataset.level=level;el.textContent=label;}};
 const WEEK=7*24*60*60*1000;
 const LOCAL_KEY="tla.v411.last-verified-local-backup";
 const EXTERNAL_KEY="tla.v5714.external-backup-confirmation";
 function externalStamp(){try{const raw=localStorage.getItem(EXTERNAL_KEY);const value=raw?Number(raw):0;return Number.isSafeInteger(value)&&value>0&&value<=Date.now()?value:0;}catch{return 0;}}
 function externalReminder(){return allowed()&&Date.now()-externalStamp()>=WEEK;}
 function renderNext(){const el=$("v5714-next-backup");if(!el)return;const hour=Number(new Intl.DateTimeFormat("en-GB",{hour:"2-digit",hourCycle:"h23",timeZone:"Europe/Lisbon"}).format(new Date()));el.textContent=(hour<4?"Hoje":"Amanhã")+" · 04:00 (Portugal)";}
 function renderExternal(){renderNext();const el=$("v5714-external-status");if(!el||!allowed())return;const stamp=externalStamp();el.textContent=stamp?"Cópia Google Drive confirmada manualmente: "+date(stamp)+(externalReminder()?" · Renovar esta semana.":" · Em dia neste dispositivo."):"Cópia Google Drive ainda não confirmada neste dispositivo.";}
 function confirmExternal(){if(!allowed()||!window.confirm("Confirma que guardou o arquivo cifrado e o checksum numa pasta privada do Google Drive?"))return;try{localStorage.setItem(EXTERNAL_KEY,String(Date.now()));}catch{const el=$("v5714-external-status");if(el)el.textContent="Não foi possível guardar a confirmação neste dispositivo.";return;}renderExternal();window.dispatchEvent(new Event("tla:external-backup-confirmed"));}
 let backupAlert=null;
 window.TLA_BACKUP_REMINDER=Object.freeze({due:externalReminder,alert:()=>allowed()?backupAlert:null,privateDue:()=>allowed()&&privateDue,privateAlert:()=>allowed()?privateAlert:null,privateManaged:()=>allowed()&&privateManaged});
 let privateRequest=null,privateGeneration=0,privateArtifact=null,privateAlert=null,privateDue=false,privateManaged=false,privateConfirmBusy=false,privateConfirmAllowed=false;
 function privateSummary(level,label){
   if(!$("v5716-vault-badge"))return;
   pill("v5716-vault-badge",level,label);
   pill("v411-recovery-state",level,label);
 }
 function resetPrivateOverview(){
   for(const id of ["v5716-private-date","v5716-private-size","v5716-integrity","v5716-storage-count","v5716-storage-bytes","v5716-storage-projection"])setText(id,"Não confirmado");
   for(const id of ["v5716-external-badge","v5716-external-summary","v5716-setup-badge"])pill(id,"neutral","Por verificar");
   const list=$("v5716-private-history");if(list){const li=document.createElement("li");li.textContent="Histórico privado indisponível.";list.replaceChildren(li);}
 }
 function renderPrivateHistory(v){
   const list=$("v5716-private-history");if(!list)return;
   list.replaceChildren();
   const entries=Array.isArray(v?.history)?v.history.slice(0,10):[];
   for(const run of entries){
     if(!Number.isSafeInteger(run?.id)||run.id<=0||!Number.isFinite(Date.parse(run.created_at)))continue;
     const li=document.createElement("li"),a=document.createElement("a");
     a.href="https://github.com/toplinkagency/portal-backups/actions/runs/"+run.id;a.target="_blank";a.rel="noopener noreferrer";
     const result=run.status!=="completed"?(run.status==="queued"?"Em fila":run.status==="in_progress"?"Em execução":"Estado não confirmado"):run.conclusion==="success"?"Concluído":run.conclusion==="failure"?"Falhou":run.conclusion==="skipped"?"Ignorado":run.conclusion==="cancelled"?"Cancelado":"Estado não confirmado";
     const origin=run.event==="schedule"?"Automático":run.event==="workflow_dispatch"?"Manual":"Origem não confirmada";
     const artifact=run.artifact_state==="available"&&Number.isSafeInteger(run.size_in_bytes)&&run.size_in_bytes>0?" · "+formatBytes(run.size_in_bytes):run.artifact_state==="unavailable"?" · Sem arquivo disponível":" · Disponibilidade não verificada";
     a.textContent=date(run.created_at)+" · "+origin+" · "+result+artifact;
     li.append(a);list.append(li);
   }
   if(!list.childElementCount){const li=document.createElement("li");li.textContent=Array.isArray(v?.history)?"Nenhuma execução privada encontrada.":"Histórico privado indisponível.";list.append(li);}
 }
 function renderPrivateStorage(v){
   const s=v?.storage;
   const valid=s?.status==="available"&&Number.isSafeInteger(s.count)&&s.count>=0&&Number.isSafeInteger(s.bytes)&&s.bytes>=0;
   setText("v5716-storage-count",valid?String(s.count):"Indisponível");
   setText("v5716-storage-bytes",valid?formatBytes(s.bytes):"Indisponível");
 }
 function clearPrivate(){
   privateGeneration++;privateRequest=null;privateArtifact=null;privateAlert=null;privateDue=false;privateManaged=false;privateConfirmBusy=false;privateConfirmAllowed=false;
   resetPrivateOverview();privateSummary("neutral","A consultar cofre...");
   const link=$("v5715-vault-download"),confirm=$("v5715-vault-confirm");
   if(link){link.hidden=true;link.removeAttribute("href");}
   if(confirm)confirm.disabled=true;
   const status=$("v5715-vault-status"),external=$("v5715-vault-external");
   if(status)status.textContent="A consultar...";
   if(external)external.textContent="Confirmação centralizada ainda não disponível.";
   if($("v5715-vault-readiness"))$("v5715-vault-readiness").textContent="A verificar as condições de transição...";
 }
 function renderPrivateConfirmation(result){
   const el=$("v5715-vault-external");
   if(!el)return;
   privateManaged=result?.confirmation_status==="available";
   const c=result?.confirmation;
   if(result?.confirmation_status!=="available"){privateDue=false;el.textContent="Confirmação centralizada indisponível.";pill("v5716-external-badge","warning","Indisponível");pill("v5716-external-summary","warning","Indisponível");return;}
   if(!c||!Number.isFinite(Date.parse(c.confirmed_at))||!Number.isFinite(Date.parse(c.artifact_created_at))){privateDue=true;el.textContent="Nenhuma cópia privada confirmada no Google Drive.";pill("v5716-external-badge","warning","Por confirmar");pill("v5716-external-summary","warning","Por confirmar");return;}
   const age=Date.now()-Date.parse(c.artifact_created_at),overdue=age<0||age>=WEEK;privateDue=overdue;
   for(const id of ["v5716-external-badge","v5716-external-summary"])pill(id,overdue?"warning":"normal",overdue?"Renovar cópia":"Confirmado");
   el.textContent="Cópia externa confirmada: "+date(c.confirmed_at)+" · backup de "+date(c.artifact_created_at)+(overdue?" · Renovar esta semana.":" · Declaração manual.");
 }
 async function refreshPrivateVault(){
   if(!allowed()||privateRequest)return;
   const generation=privateGeneration,api=window.tlaV4Supabase,status=$("v5715-vault-status"),link=$("v5715-vault-download"),button=$("v5715-vault-confirm");
   if(!status||!link||!button)return;
   privateArtifact=null;privateConfirmAllowed=false;link.hidden=true;link.removeAttribute("href");button.disabled=true;
   status.textContent="A consultar cofre privado...";
   privateSummary("neutral","A consultar cofre...");
   privateRequest=Promise.resolve().then(async()=>{
    try{
     if(!api?.functions?.invoke)throw Error("backend unavailable");
     const {data,error}=await api.functions.invoke("tla-github-capacity",{body:{action:"backup_vault"}});
     if(!allowed()||generation!==privateGeneration)return;
     if(error||data?.success!==true)throw Error("backend unavailable");
     const v=data.vault;
     if(v?.repository!=="toplinkagency/portal-backups")throw Error("invalid vault");
     const labels={not_configured:"Cofre privado ainda não configurado.",not_private:"Destino rejeitado: repositório não privado.",unavailable:"Não foi possível confirmar o estado privado.",no_recent_artifact:"Nenhuma cópia privada válida nas execuções consultadas.",available:"Cópia privada disponível",stale:"Cópia privada desatualizada",latest_failed:"Última execução privada falhou"};
     status.textContent=labels[v.status]||"Estado privado desconhecido.";
     resetPrivateOverview();renderPrivateHistory(v);renderPrivateStorage(v);
     const level=v.status==="available"?"normal":["not_private","no_recent_artifact","latest_failed"].includes(v.status)?"critical":"warning";
     privateSummary(level,labels[v.status]||"Estado privado desconhecido.");
     const a=v.artifact;
     if(["available","stale","latest_failed"].includes(v.status)&&Number.isSafeInteger(a?.id)&&a.id>0&&Number.isSafeInteger(a?.run_id)&&a.run_id>0&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>0&&Number.isFinite(Date.parse(a.created_at))&&Date.parse(a.expires_at)>Date.now()){
       privateArtifact={id:a.id,run_id:a.run_id};
       setText("v5716-private-date",date(a.created_at));setText("v5716-private-size",formatBytes(a.size_in_bytes));
       setText("v5716-integrity","Workflow validado · relatório no ZIP");
       setText("v5716-storage-projection","≈ "+formatBytes(a.size_in_bytes*14));
       pill("v5716-setup-badge","normal","Cópia validada");
       status.textContent+=" · "+date(a.created_at)+" · "+formatBytes(a.size_in_bytes)+(v.expires_soon?" · expira em breve.":"");
       link.href="https://github.com/toplinkagency/portal-backups/actions/runs/"+a.run_id+"/artifacts/"+a.id;
       link.hidden=false;
       privateConfirmAllowed=data.confirmation_status==="available";button.disabled=!privateConfirmAllowed||privateConfirmBusy;
     }
     renderPrivateConfirmation(data);
     const ready=data.readiness;
     const readiness=$("v5715-vault-readiness");
     if(readiness)readiness.textContent=ready?.verified_operational?"Condições operacionais verificadas: duas cópias, agendamento e confirmação externa. A comutação requer validação administrativa.":("Transição: "+(ready?.recent_copies??0)+"/2 cópias recentes · "+(ready?.scheduled_copy_verified?"agenda verificada":"agenda não verificada")+" · "+(ready?.external_copy_confirmed?"cópia externa confirmada":"cópia externa por confirmar"));
     privateAlert=["stale","latest_failed","not_private","no_recent_artifact"].includes(v.status)?{level:v.status==="stale"?"warning":"critical",title:"Cofre privado · "+(labels[v.status]||"Estado desconhecido")}:null;
     if(v.status==="not_configured"||v.status==="unavailable"){privateDue=false;privateManaged=false;privateAlert={level:"warning",title:"Cofre privado · "+(labels[v.status]||"Estado desconhecido")};}
     window.dispatchEvent(new Event("tla:external-backup-confirmed"));
    }catch{
     if(allowed()&&generation===privateGeneration){status.textContent="Monitorização privada indisponível. A cópia pública não confirma a privada.";resetPrivateOverview();privateSummary("warning","Cofre indisponível");renderPrivateConfirmation(null);privateAlert={level:"warning",title:"Cofre privado · monitorização indisponível"};const r=$("v5715-vault-readiness");if(r)r.textContent="Condições de transição desconhecidas.";window.dispatchEvent(new Event("tla:external-backup-confirmed"));}
    }finally{if(generation===privateGeneration)privateRequest=null;}
   });
   await privateRequest;
 }
 async function confirmPrivateExternal(){
   if(!allowed()||!privateArtifact||!privateConfirmAllowed||privateConfirmBusy||!window.confirm("Confirma que guardou o arquivo privado cifrado e o checksum numa pasta privada do Google Drive?"))return;
   const generation=privateGeneration,a={...privateArtifact},button=$("v5715-vault-confirm");
   privateConfirmBusy=true;button.disabled=true;
   try{
    const {data,error}=await window.tlaV4Supabase.functions.invoke("tla-github-capacity",{body:{action:"backup_external_confirm",artifact_id:a.id,run_id:a.run_id}});
    if(!allowed()||generation!==privateGeneration)return;
    if(error||data?.success!==true)throw Error("confirmation failed");
    renderPrivateConfirmation(data);window.dispatchEvent(new Event("tla:external-backup-confirmed"));await refreshPrivateVault();
   }catch{if(allowed()&&generation===privateGeneration)$("v5715-vault-external").textContent="Não foi possível confirmar a cópia. Atualize o estado e tente novamente.";}
   finally{if(generation===privateGeneration){privateConfirmBusy=false;if(allowed())button.disabled=!(privateArtifact&&privateConfirmAllowed)||Boolean(privateRequest);}}
 }
 let busy=false;
 let lastRefresh=0;
 const formatBytes=n=>Number.isFinite(n)&&n>=0
   ?new Intl.NumberFormat("pt-PT",{maximumFractionDigits:1}).format(n/(n>=1e9?1e9:1e6))+
     (n>=1e9?" GB":" MB")
   :"Indisponível";
 const date=iso=>new Intl.DateTimeFormat("pt-PT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Lisbon"})
   .format(new Date(iso));
 function allowed(){
   return !$("admin-panel")?.hidden&&$("admin-role")?.textContent.trim()==="Super Administrador"&&
     !$("v411-recovery-panel")?.hidden;
 }
 function state(kind,content){
   const el=$("v5716-public-state")||$("v411-recovery-state");
   if(el){el.dataset.level=kind;el.textContent=content;}
   if(kind==="neutral")return;
   const next=kind==="critical"||kind==="warning"?{level:kind,title:content}:null;
   if(JSON.stringify(backupAlert)!==JSON.stringify(next)){backupAlert=next;window.dispatchEvent(new Event("tla:external-backup-confirmed"));}
 }
 function lastLocal(){
   try{
     const value=JSON.parse(localStorage.getItem(LOCAL_KEY)||"null");
     if(!value||!/^[a-f0-9]{64}$/.test(value.sha256)||!Number.isFinite(value.when))return null;
     return value;
   }catch{return null;}
 }
 function setLatestDownload(latest){
   const link=$("v416-download-latest");
   if(!link)return;
   const runId=latest?.run?.id;
   const artifactId=latest?.valid?.id;
   const valid=Number.isSafeInteger(runId)&&runId>0&&
     Number.isSafeInteger(artifactId)&&artifactId>0&&
     latest.valid.expired===false&&latest.valid.size_in_bytes>0;
   // Same-origin-owned UI metadata; never place an API secret or a signed
   // GitHub URL in the client. GitHub enforces its own download permissions.
   if(!valid){link.hidden=true;link.removeAttribute("href");return;}
   link.href="https://github.com/toplinkagency/portal/actions/runs/"+
     runId+"/artifacts/"+artifactId;
   link.hidden=false;
   link.setAttribute("aria-label","Descarregar o último backup ZIP, "+
     formatBytes(latest.valid.size_in_bytes)+". Pode exigir sessão GitHub.");
 }
 function renderLocal(){
   const value=lastLocal();
   const label=$("v411-local-status");
   if(!label)return;
   if(!value){label.textContent="Nenhuma cópia local verificada neste dispositivo.";return;}
   label.textContent="Última cópia local verificada: "+date(value.when)+
     (Date.now()-value.when>WEEK?" · Repetir esta semana.":" · Validação recente.");
 }
 async function fetchJSON(url){
   const response=await fetch(url,{headers:{Accept:"application/vnd.github+json"},cache:"no-store"});
   if(!response.ok)throw new Error("GitHub API "+response.status);
   return response.json();
 }
 async function refresh(force=false){
   if(!allowed()||busy||(!force&&Date.now()-lastRefresh<15*60*1000))return;
   busy=true;
   void refreshPrivateVault();
   const refreshButton=$("v411-recovery-refresh");
   if(refreshButton)refreshButton.disabled=true;
   state("neutral","A consultar...");
   const diagnostic=$("v415-backup-diagnostic");
   // Fail closed on a missing or stale API response: hide last download link.
   setLatestDownload(null);
   try{
     const data=await fetchJSON(API+"/actions/workflows/tla-disaster-backup.yml/runs?per_page=20");
     if(!Array.isArray(data.workflow_runs))throw Error("Resposta do GitHub inválida");
     const runs=data.workflow_runs
       .filter(run=>run?.head_branch==="main"&&run?.status==="completed");
     const newest=runs[0]||null;
     const history=$("v5714-backup-history");if(history){history.replaceChildren();for(const run of runs.slice(0,10)){if(!Number.isSafeInteger(run.id)||run.id<=0||!Number.isFinite(Date.parse(run.created_at)))continue;const line=document.createElement("li"),link=document.createElement("a");link.href="https://github.com/toplinkagency/portal/actions/runs/"+run.id;link.target="_blank";link.rel="noopener noreferrer";link.textContent=date(run.created_at)+" · "+(run.conclusion==="success"?"Execução concluída":run.conclusion==="failure"?"Falhou":String(run.conclusion||"Estado desconhecido"));line.append(link);history.append(line);}if(!history.childElementCount){const line=document.createElement("li");line.textContent="Nenhuma execução concluída encontrada.";history.append(line);}}
     let latest=null;
     for(const run of runs){
       if(run.conclusion!=="success")continue;
       const artifacts=await fetchJSON(API+"/actions/runs/"+run.id+"/artifacts?per_page=10");
       const valid=(artifacts.artifacts||[]).find(a=>
         a.name?.startsWith("tla-disaster-backup-")&&
         !a.expired&&a.size_in_bytes>0);
       if(valid){latest={run,valid};break;}
     }
     setLatestDownload(latest);
     if(!latest){
       const failed=newest?.conclusion==="failure"||newest?.conclusion==="timed_out";
       state("critical",failed?"Falha de execução":"Sem backup válido");
       $("v411-last-backup").textContent="Nenhum arquivo encriptado confirmado no GitHub Actions.";
       if(diagnostic)diagnostic.textContent=failed
         ?"A última tentativa falhou. Consulte a execução para verificar a causa."
         :"Nenhum ficheiro de backup foi encontrado. Confirme se os quatro segredos foram guardados no GitHub. Uma execução verde antiga pode não ter criado ficheiros.";
     }else{
       const created=new Date(latest.valid.created_at||latest.run.created_at);
       const overdue=Date.now()-created.getTime()>30*60*60*1000;
       const failed=["failure","timed_out","cancelled","action_required"].includes(newest?.conclusion)&&
         new Date(newest.created_at).getTime()>created.getTime();
       state(failed?"critical":overdue?"warning":"normal",
         failed?"Falha de execução":overdue?"Backup desatualizado":"Backup disponível");
       $("v411-last-backup").textContent=date(created)+" · "+formatBytes(latest.valid.size_in_bytes)+
         " (ficheiro encriptado; descarregar para guardar localmente)";
       if(diagnostic)diagnostic.textContent=failed
         ?"A execução mais recente falhou. Existe um arquivo anterior, sujeito a expiração."
         :overdue?"A última cópia ultrapassou o intervalo previsto. Verifique o agendamento."
         :"O GitHub disponibiliza um arquivo encriptado. A integridade não comprova o restauro funcional. O procedimento de recuperação está disponível.";
     }
     lastRefresh=Date.now();
   }catch(error){
     state("warning","Estado desconhecido");
     $("v411-last-backup").textContent="Não foi possível consultar os backups: "+error.message;
     if(diagnostic)diagnostic.textContent="A ligação ao GitHub falhou. O estado atual não confirma sucesso nem falha de backup.";
   }finally{
     busy=false;
     if(refreshButton)refreshButton.disabled=false;
     renderLocal();renderExternal();
   }
 }
 function updateEstimate(){
   const dbText=$("v410-database-meter")?.querySelector("p")?.textContent||"";
   const storageText=$("v410-storage-meter")?.querySelector("p")?.textContent||"";
   const decode=value=>{
     const match=value.match(/([\d.,]+)\s*MB/);
     return match?Number(match[1].replace(/\./g,"").replace(",","."))*1e6:NaN;
   };
   const db=decode(dbText);
   const storage=decode(storageText);
   const target=$("v411-size-estimate");
   if(!target)return;
   if(Number.isFinite(db)&&Number.isFinite(storage)){
     // GitHub source and full Git history together ~48 MB; rough allowance only.
     target.textContent="≈ "+formatBytes(db+storage+48e6)+
       " antes da compressão · tamanho real indicado no arquivo.";
   }else{
     target.textContent="Será estimado quando a capacidade Supabase estiver disponível.";
   }
 }
 async function validateLocal(){
   const backup=$("v411-encrypted-file")?.files?.[0];
   const checksum=$("v411-checksum-file")?.files?.[0];
   const message=$("v411-file-message");
   const button=$("v411-file-verify");
   if(!backup||!checksum){message.textContent="Selecione o arquivo cifrado e o ficheiro .sha256.";return;}
   if(backup.size>250e6){
     message.textContent="Ficheiro superior a 250 MB: valide com o verificador Node local para evitar problemas de memória.";
     return;
   }
   button.disabled=true;
   message.textContent="A calcular SHA-256 da cópia local...";
   try{
     const checksumText=(await checksum.text()).trim();
     const match=checksumText.match(/^([a-fA-F0-9]{64})\s+([^\s]+)$/);
     if(!match||match[2]!==backup.name)throw new Error("Checksum ou nome do ficheiro não correspondem.");
     const bytes=await backup.arrayBuffer();
     const digest=await crypto.subtle.digest("SHA-256",bytes);
     const hex=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
     if(hex!==match[1].toLowerCase())throw new Error("SHA-256 não corresponde: cópia local inválida.");
     localStorage.setItem(LOCAL_KEY,JSON.stringify({when:Date.now(),sha256:hex}));
     message.textContent="SHA-256 corresponde. Cópia presente neste dispositivo. Para validar o conteúdo cifrado e o restauro, use o verificador local e o ambiente isolado.";
     renderLocal();
   }catch(error){
     message.textContent="Falha de validação: "+(error.message||"Erro");
   }finally{
     button.disabled=false;
   }
 }
 function init(){
   const section=$("v411-recovery-panel");
   if(!section)return;
   const link=$("v411-workflow-link");
   if(link)link.href=WORKFLOW;
   $("v411-recovery-refresh")?.addEventListener("click",()=>void refresh(true));
   const tools=$("v5716-backup-tools");
   if(tools){
     const panes=()=>Array.from(tools.querySelectorAll("details.tla-backup-disclosure"));
     const sync=()=>{const p=panes(),open=p.filter(d=>d.open).length;
       if($("v5716-expand-all"))$("v5716-expand-all").disabled=open===p.length;
       if($("v5716-collapse-all"))$("v5716-collapse-all").disabled=open===0;
     };
     const setAll=open=>{if(!allowed())return;for(const pane of panes())pane.open=open;sync();};
     panes().forEach(pane=>{pane.open=false;pane.addEventListener("toggle",sync);});
     $("v5716-expand-all")?.addEventListener("click",()=>setAll(true));
     $("v5716-collapse-all")?.addEventListener("click",()=>setAll(false));
     sync();
   }
   $("v411-file-verify")?.addEventListener("click",()=>void validateLocal());
   $("v5714-external-confirm")?.addEventListener("click",confirmExternal);
   $("v5715-vault-confirm")?.addEventListener("click",()=>void confirmPrivateExternal());
   section.addEventListener("toggle",()=>{if(section.open)void refresh();});
   const check=()=>{if(allowed()) {renderLocal();renderExternal();updateEstimate();void refresh();}else {clearPrivate();section.open=false;section.querySelectorAll(".tla-backup-disclosure").forEach(d=>{d.open=false;});}};
   new MutationObserver(check).observe($("admin-panel"),{attributes:true,attributeFilter:["hidden"]});
   new MutationObserver(check).observe(section,{attributes:true,attributeFilter:["hidden"]});
   new MutationObserver(updateEstimate).observe($("v410-capacity-status"),{childList:true,subtree:true});
   window.addEventListener("online",check);
   document.addEventListener("visibilitychange",()=>{if(!document.hidden)check();});
   setInterval(()=>{if(!document.hidden)check();},60*60*1000);
   check();
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
 else init();
})();
