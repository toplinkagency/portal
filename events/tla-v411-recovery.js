"use strict";
/* TLA V4.11 — Super Admin disaster recovery visibility and local file-check.
 * Private metadata is read through the authenticated backend; no public backup fallback.
 * Restoration of production is deliberately forbidden from the browser.
 */
(()=>{
 const $=id=>document.getElementById(id);
 const setText=(id,value)=>{const el=$(id);if(el)el.textContent=value;};
 const pill=(id,level,label)=>{const el=$(id);if(el){el.dataset.level=level;el.textContent=label;}};
 const WEEK=7*24*60*60*1000;
 const VAULT_REFERENCE=500_000_000,VAULT_UPLOAD_LIMIT=450_000_000,VAULT_TARGET=350_000_000;
 const LOCAL_KEY="tla.v411.last-verified-local-backup";
 function renderNext(){const el=$("v5714-next-backup");if(!el)return;const hour=Number(new Intl.DateTimeFormat("en-GB",{hour:"2-digit",hourCycle:"h23",timeZone:"Europe/Lisbon"}).format(new Date()));el.textContent=(hour<4?"Hoje":"Amanhã")+" · 04:00 (Portugal)";}
 window.TLA_BACKUP_REMINDER=Object.freeze({privateDue:()=>allowed()&&privateDue,privateAlert:()=>allowed()?privateAlert:null});
 let privateRequest=null,privateGeneration=0,privateArtifact=null,privateAlert=null,privateDue=false,privateConfirmBusy=false,privateConfirmAllowed=false;
 function privateSummary(level,label){
   if(!$("v5716-vault-badge"))return;
   pill("v5716-vault-badge",level,label);
   pill("v411-recovery-state",level,label);
 }
 function resetIntelligence(){
   pill("v580-health","neutral","Informação insuficiente");
   setText("v580-health-reason","Evidências operacionais não confirmadas.");
   for(const id of ["v580-sample","v580-success","v580-scheduled","v580-expiry","v580-growth","v580-checked","v580-security-vault","v580-security-external","v590-security-redundancy","v590-security-scheduled","v590-security-digest"])setText(id,"Não confirmado");
   setText("v580-recommended","Cópia recomendada: não confirmada.");
 }
 // The server exposes a bounded run sample, not the full private inventory.
 // Use the largest observed live backup instead of assuming the newest is largest.
 function observedReservation(v){
   const now=Date.now(),sizes=[];
   const collect=a=>{if(Number.isSafeInteger(a?.size_in_bytes)&&a.size_in_bytes>0&&Number.isFinite(Date.parse(a.expires_at))&&Date.parse(a.expires_at)>now)sizes.push(a.size_in_bytes);};
   collect(v?.artifact);
   for(const a of Array.isArray(v?.history)?v.history:[])if(a.artifact_state==="available")collect(a);
   if(!sizes.length)return null;
   const size=Math.max(...sizes),estimate=size+Math.max(1_000_000,Math.ceil(size/10));
   return Number.isSafeInteger(estimate)?estimate:null;
 }
 function renderIntelligence(data){
   resetIntelligence();
   const v=data?.vault,r=data?.readiness,a=v?.artifact,history=Array.isArray(v?.history)?v.history:[];
   const validDate=x=>typeof x==="string"&&Number.isFinite(Date.parse(x));
   const usable=Number.isSafeInteger(a?.id)&&a.id>0&&validDate(a.created_at)&&validDate(a.expires_at)&&Date.parse(a.created_at)<=Date.now()&&Date.parse(a.expires_at)>Date.now();
   const known=["available","stale","latest_failed","no_recent_artifact"].includes(v?.status);
   const capacityKnown=v?.storage?.status==="available"&&Number.isSafeInteger(v.storage.bytes)&&v.storage.bytes>=0;
   const checked=validDate(v?.checked_at)&&Date.now()-Date.parse(v.checked_at)>=0&&Date.now()-Date.parse(v.checked_at)<30*60000;
   const complete=known&&checked&&capacityKnown&&Number.isSafeInteger(r?.recent_copies)&&r.recent_copies>=0&&typeof r.scheduled_copy_verified==="boolean"&&data.confirmation_status==="available"&&typeof r.external_copy_confirmed==="boolean";
   const confirmedDigest=typeof a?.zip_digest==="string"&&/^sha256:[a-f0-9]{64}$/i.test(a.zip_digest);
   const reasons=[];
   let label="Informação insuficiente",level="warning";
   if(v?.status==="not_private"){label="Crítico";level="critical";reasons.push("Cofre rejeitado: visibilidade não privada.");}
   else if(v?.status==="no_recent_artifact"){label="Crítico";level="critical";reasons.push("Nenhum arquivo disponível nas execuções consultadas.");}
   else if(!complete||!usable||!confirmedDigest){reasons.push("Inventário, redundância, digest ZIP ou confirmação externa não verificados.");}
   else{
     const reservation=observedReservation(v);
     if(v.status==="stale")reasons.push("Última cópia desatualizada.");
     if(v.status==="latest_failed")reasons.push("Última execução não concluída com sucesso.");
     if(r.recent_copies<2)reasons.push("Menos de duas cópias recentes confirmadas na amostra.");
     if(!r.scheduled_copy_verified)reasons.push("Cópia automática recente não confirmada.");
     if(!r.external_copy_confirmed)reasons.push("Cópia externa por renovar.");
     if(v.expires_soon||Date.parse(a.expires_at)-Date.now()<48*3600000)reasons.push("Cópia recomendada expira em menos de 48 horas.");
     if(reservation===null)reasons.push("Não foi possível estimar o espaço necessário para o próximo backup.");
     else if(v.storage.bytes+reservation>VAULT_UPLOAD_LIMIT)reasons.push(capacityExplanation(v.storage.bytes,reservation));
     else if(v.storage.bytes>=VAULT_TARGET)reasons.push("Ocupação acima da meta operacional.");
     if(v.status==="stale"||v.status==="latest_failed"||r.recent_copies<2||!r.scheduled_copy_verified){label="Degradado";level="warning";}
     else if(reasons.length){label="Atenção";level="warning";}
     else{label="Protegido";level="normal";reasons.push("Condições operacionais observadas cumpridas; restauro não comprovado.");}
   }
   pill("v580-health",level,label);setText("v580-health-reason",reasons.join(" "));
   setText("v580-security-vault",known?"Privado segundo consulta autenticada":v?.status==="not_private"?"Rejeitado":"Não confirmado");
   setText("v580-security-external",data?.confirmation_status==="available"?(r?.external_copy_confirmed===true?"Declaração manual recente":"Declaração ausente ou desatualizada"):"Indisponível");
   if(known&&checked&&Number.isSafeInteger(r?.recent_copies)&&r.recent_copies>=0)setText("v590-security-redundancy",r.recent_copies+" cópias recentes na amostra");
   if(known&&checked&&typeof r?.scheduled_copy_verified==="boolean")setText("v590-security-scheduled",r.scheduled_copy_verified?"Confirmada na amostra":"Não confirmada na amostra");
   if(known&&checked&&usable&&confirmedDigest)setText("v590-security-digest","Metadado SHA-256 disponível; comparar localmente após download.");
   if(validDate(v?.checked_at))setText("v580-checked",date(v.checked_at));
   if(Array.isArray(v?.history)){
     const completed=history.filter(x=>x?.status==="completed");
     const decided=completed.filter(x=>typeof x.conclusion==="string"&&x.conclusion!=="unknown");
     setText("v580-sample",String(history.length)+" (amostra)");
     setText("v580-success",decided.length?decided.filter(x=>x.conclusion==="success").length+"/"+decided.length+" com resultado conhecido":"Sem resultado conhecido");
     const scheduled=history.find(x=>x.event==="schedule"&&validDate(x.created_at));
     if(scheduled)setText("v580-scheduled",date(scheduled.created_at)+" · "+(scheduled.conclusion==="success"?"Concluída":scheduled.status==="completed"?"Não concluída com sucesso":"Em curso ou desconhecida"));
     const sizes=history.filter(x=>x.artifact_state==="available"&&Number.isSafeInteger(x.size_in_bytes)&&x.size_in_bytes>0&&validDate(x.created_at)).sort((x,y)=>Date.parse(y.created_at)-Date.parse(x.created_at));
     if(sizes.length>=2){const delta=sizes[0].size_in_bytes-sizes[sizes.length-1].size_in_bytes;setText("v580-growth",(delta>=0?"+":"−")+formatBytes(Math.abs(delta))+" em "+sizes.length+" cópias");}
   }
   if(usable){setText("v580-expiry",date(a.expires_at));setText("v580-recommended","Cópia recente disponível: "+date(a.created_at)+" · expira "+date(a.expires_at)+". Para corrupção ou ataque, selecione uma cópia anterior ao incidente.");}
   return level==="normal"?null:{level,title:"Proteção do cofre · "+label};
 }
 function resetChecklist(){
   const select=$("v580-incident");if(select)select.value="";
   document.querySelectorAll(".v580-checklist input[type=checkbox]").forEach(el=>{el.checked=false;});
   setText("v580-incident-guidance","Selecione a situação antes de iniciar. Nenhum restauro é executado aqui.");
   setText("v580-check-progress","0/8 etapas declaradas. Não é uma validação técnica.");
 }
 function initChecklist(){
   const select=$("v580-incident");
   const instructions={data:"Preserve a origem e escolha uma cópia anterior à perda de dados.",migration:"Não repita a migração; preserve o backup pré-migração e a evidência privada.",security:"Preserve evidências, contenha o incidente e trate a rotação de credenciais separadamente.",outage:"Consulte o estado dos fornecedores antes de reconstruir. Use o Recovery Kit offline.",access:"Utilize os mecanismos oficiais de recuperação de conta GitHub/Supabase; não existe bypass.",rebuild:"Prepare um projeto vazio e uma cópia independente do código, sem alterar a produção."};
   select?.addEventListener("change",()=>{if(!allowed())return;setText("v580-incident-guidance",instructions[select.value]||"Selecione a situação antes de iniciar.");});
   const boxes=Array.from(document.querySelectorAll(".v580-checklist input[type=checkbox]"));
   for(const box of boxes)box.addEventListener("change",()=>{if(!allowed()){resetChecklist();return;}setText("v580-check-progress",boxes.filter(el=>el.checked).length+"/"+boxes.length+" etapas declaradas. Não é uma validação técnica.");});
   $("v580-check-reset")?.addEventListener("click",()=>{if(allowed())resetChecklist();});
   resetChecklist();
 }
 function resetPrivateOverview(){
   renderExternalHistory(null);
   resetIntelligence();
   for(const id of ["v5716-private-date","v5716-private-size","v5716-integrity","v5716-storage-count","v5716-storage-bytes","v5716-storage-projection"])setText(id,"Não confirmado");
   for(const id of ["v5717-capacity-percent","v5717-capacity-headroom","v5717-capacity-reserve"])setText(id,"Não confirmado");
   setText("v5717-capacity-message","Capacidade não confirmada.");
   const meter=$("v5717-capacity-progress");if(meter){meter.hidden=true;meter.removeAttribute("value");}
   for(const id of ["v5716-external-badge","v5716-external-summary","v5716-setup-badge","v5717-capacity-badge"])pill(id,"neutral","Por verificar");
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
 function capacityExplanation(used,estimate){
   return "O próximo backup pode não caber: "+formatBytes(used)+" ocupados de "+formatBytes(VAULT_UPLOAD_LIMIT)+" do limite operacional; "+formatBytes(Math.max(0,VAULT_UPLOAD_LIMIT-used))+" livres e cerca de "+formatBytes(estimate)+" necessários. As cópias existentes não estão em causa. A retenção automática só liberta espaço se cumprir as condições de segurança.";
 }
 function renderPrivateStorage(v){
   const s=v?.storage;
   const valid=s?.status==="available"&&Number.isSafeInteger(s.count)&&s.count>=0&&Number.isSafeInteger(s.bytes)&&s.bytes>=0;
   setText("v5716-storage-count",valid?String(s.count):"Indisponível");
   setText("v5716-storage-bytes",valid?formatBytes(s.bytes):"Indisponível");
   const meter=$("v5717-capacity-progress");
   if(!valid){pill("v5717-capacity-badge","warning","Indisponível");setText("v5717-capacity-message","Não foi possível verificar a capacidade do cofre.");return null;}
   const percentage=s.bytes/VAULT_REFERENCE*100,rounded=Math.floor(percentage);
   const severity=percentage>=90?"critical":percentage>=70?"warning":"normal";
   const label=percentage>=90?"Crítico · 90%+":percentage>=80?"Elevado · 80%+":percentage>=70?"Atenção · 70%+":"Dentro da meta";
   pill("v5717-capacity-badge",severity,label);
   setText("v5717-capacity-percent",String(rounded)+"%");
   setText("v5717-capacity-headroom",formatBytes(Math.max(0,VAULT_UPLOAD_LIMIT-s.bytes)));
   if(meter){meter.hidden=false;meter.value=Math.min(s.bytes,VAULT_REFERENCE);}
   const estimate=observedReservation(v);
   const projected=estimate===null?null:s.bytes+estimate;
   const reserve=projected!==null&&projected<=VAULT_UPLOAD_LIMIT;
   setText("v5717-capacity-reserve",projected===null?"Não estimada":reserve?"Disponível na estimativa · "+formatBytes(estimate):"Insuficiente · rever capacidade");
   setText("v5717-capacity-message",projected!==null&&!reserve?capacityExplanation(s.bytes,estimate):s.bytes>=VAULT_TARGET?"Ocupação acima da meta operacional. As cópias protegidas são mantidas.":"Capacidade do cofre dentro da meta; não é uma confirmação de faturação.");
   if(projected!==null&&!reserve)return {level:"critical",title:"Próximo backup pode ficar sem espaço",detail:capacityExplanation(s.bytes,estimate)};
   if(severity!=="normal")return {level:severity,title:"Cofre privado · armazenamento "+label};
   return null;
 }
 function clearPrivate(){
   privateGeneration++;privateRequest=null;privateArtifact=null;privateAlert=null;privateDue=false;privateConfirmBusy=false;privateConfirmAllowed=false;
   lastRefresh=0;const refreshButton=$("v411-recovery-refresh");if(refreshButton)refreshButton.disabled=false;
   resetPrivateOverview();resetChecklist();privateSummary("neutral","A consultar cofre...");
   const link=$("v5715-vault-download"),confirm=$("v5715-vault-confirm");
   if(link){link.hidden=true;link.removeAttribute("href");}
   if(confirm)confirm.disabled=true;
   const status=$("v5715-vault-status"),external=$("v5715-vault-external");
   if(status)status.textContent="A consultar...";
   if(external)external.textContent="Confirmação centralizada ainda não disponível.";
   if($("v5715-vault-readiness"))$("v5715-vault-readiness").textContent="A consultar redundância...";
 }
 let historyCursor=null,historyEpoch=0,historyBusy=false;
 const historySeen=new Set();
 function renderExternalHistory(result,append=false){
   const list=$("v590-external-history"),more=$("v590-external-more");if(!list)return;
   if(!append){historyEpoch++;historyBusy=false;historyCursor=null;historySeen.clear();list.replaceChildren();if(more){more.hidden=true;more.disabled=false;}setText("v590-external-history-status","");}
   const add=label=>{const li=document.createElement("li");li.textContent=label;list.append(li);};
   if(result?.confirmation_history_status!=="available"||!Array.isArray(result.confirmation_history)){if(!append)add("Histórico indisponível.");return;}
   for(const row of result.confirmation_history.slice(0,50)){
     if(!Number.isSafeInteger(row?.artifact_id)||row.artifact_id<=0||historySeen.has(row.artifact_id)||!Number.isFinite(Date.parse(row.artifact_created_at))||!Number.isFinite(Date.parse(row.confirmed_at)))continue;
     historySeen.add(row.artifact_id);add("Backup de "+date(row.artifact_created_at)+" · declaração em "+date(row.confirmed_at)+" · arquivo #"+row.artifact_id);
   }
   if(!list.childElementCount)add("Nenhuma declaração registada.");
   const next=result.confirmation_history_next;
   historyCursor=Number.isSafeInteger(next)&&next>0&&(!append||next<historyCursor)&&historySeen.has(next)?next:null;
   if(more)more.hidden=historyCursor===null;
   setText("v590-external-history-status",historySeen.size+" declarações apresentadas.");
 }
 async function loadExternalHistory(){
   if(!allowed()||historyBusy||historyCursor===null)return;
   const epoch=historyEpoch,before=historyCursor,button=$("v590-external-more");
   historyBusy=true;button.disabled=true;setText("v590-external-history-status","A consultar...");
   try{
    const {data,error}=await window.tlaV4Supabase.functions.invoke("tla-github-capacity",{body:{action:"backup_external_history",before}});
    if(!allowed()||epoch!==historyEpoch)return;
    if(error||data?.success!==true||data.confirmation_history_status!=="available"||!Array.isArray(data.confirmation_history)||data.confirmation_history.some(row=>!Number.isSafeInteger(row?.artifact_id)||row.artifact_id>=before))throw Error("Histórico indisponível");
    renderExternalHistory(data,true);
   }catch{if(allowed()&&epoch===historyEpoch)setText("v590-external-history-status","Não foi possível carregar mais declarações. Tente novamente.");}
   finally{if(epoch===historyEpoch){historyBusy=false;button.disabled=false;}}
 }
 function renderPrivateConfirmation(result){
   renderExternalHistory(result);
   const el=$("v5715-vault-external");
   if(!el)return;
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
     resetPrivateOverview();renderPrivateHistory(v);const capacityAlert=renderPrivateStorage(v);
     const level=v.status==="available"?"normal":["not_private","no_recent_artifact","latest_failed"].includes(v.status)?"critical":"warning";
     privateSummary(level,labels[v.status]||"Estado privado desconhecido.");
     const a=v.artifact;
     if(["available","stale","latest_failed"].includes(v.status)&&Number.isSafeInteger(a?.id)&&a.id>0&&Number.isSafeInteger(a?.run_id)&&a.run_id>0&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>0&&Number.isFinite(Date.parse(a.created_at))&&Date.parse(a.expires_at)>Date.now()){
       privateArtifact={id:a.id,run_id:a.run_id};
       setText("v5716-private-date",date(a.created_at));setText("v5716-private-size",formatBytes(a.size_in_bytes));
       setText("v5716-integrity","Execução concluída · validar relatório no ZIP");
       setText("v5716-storage-projection","≈ "+formatBytes(a.size_in_bytes*4));
       pill("v5716-setup-badge","normal","Cópia validada");
       status.textContent+=" · "+date(a.created_at)+" · "+formatBytes(a.size_in_bytes)+(v.expires_soon?" · expira em breve.":"");
       link.href="https://github.com/toplinkagency/portal-backups/actions/runs/"+a.run_id+"/artifacts/"+a.id;
       link.hidden=false;
       privateConfirmAllowed=data.confirmation_status==="available";button.disabled=!privateConfirmAllowed||privateConfirmBusy;
     }else if(v.status==="available"){throw Error("Invalid private artifact metadata");}
     renderPrivateConfirmation(data);
     const ready=data.readiness;
     const readiness=$("v5715-vault-readiness");
     if(readiness)readiness.textContent=ready?("Cópias recentes: "+Math.min(2,Math.max(0,Number(ready.recent_copies)||0))+"/2 · "+(ready.scheduled_copy_verified?"execução automática confirmada":"execução automática por confirmar")+" · "+(ready.external_copy_confirmed?"cópia externa confirmada":"cópia externa por confirmar")):"Redundância não confirmada.";
     privateAlert=["stale","latest_failed","not_private","no_recent_artifact"].includes(v.status)?{level:v.status==="stale"?"warning":"critical",title:"Cofre privado · "+(labels[v.status]||"Estado desconhecido")}:null;
     if(v.status==="not_configured"||v.status==="unavailable"){privateDue=false;privateAlert={level:"warning",title:"Cofre privado · "+(labels[v.status]||"Estado desconhecido")};}
     if(!privateAlert&&capacityAlert)privateAlert=capacityAlert;
     const intelligenceAlert=renderIntelligence(data);if(!privateAlert&&intelligenceAlert)privateAlert=intelligenceAlert;
     window.dispatchEvent(new Event("tla:external-backup-confirmed"));
    }catch{
     if(allowed()&&generation===privateGeneration){status.textContent="Monitorização privada indisponível. Nenhum backup atual foi confirmado.";resetPrivateOverview();privateSummary("warning","Cofre indisponível");renderPrivateConfirmation(null);privateAlert={level:"warning",title:"Cofre privado · monitorização indisponível"};const r=$("v5715-vault-readiness");if(r)r.textContent="Redundância não confirmada.";window.dispatchEvent(new Event("tla:external-backup-confirmed"));}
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
 function lastLocal(){
   try{
     const value=JSON.parse(localStorage.getItem(LOCAL_KEY)||"null");
     if(!value||!/^[a-f0-9]{64}$/.test(value.sha256)||!Number.isFinite(value.when))return null;
     return value;
   }catch{return null;}
 }
 function renderLocal(){
   const value=lastLocal();
   const label=$("v411-local-status");
   if(!label)return;
   if(!value){label.textContent="Nenhuma cópia local verificada neste dispositivo.";return;}
   label.textContent="Última cópia local verificada: "+date(value.when)+
     (Date.now()-value.when>WEEK?" · Repetir esta semana.":" · Validação recente.");
 }
 async function refresh(force=false){
   if(!allowed()||privateRequest||(!force&&Date.now()-lastRefresh<15*60*1000))return;
   if(navigator.onLine===false){clearPrivate();privateSummary("warning","Sem ligação");setText("v580-health-reason","Sem ligação à rede; dados não confirmados.");return;}
   const generation=privateGeneration,button=$("v411-recovery-refresh");
   lastRefresh=Date.now();
   if(button)button.disabled=true;
   try{await refreshPrivateVault();}
   finally{if(generation===privateGeneration){if(button)button.disabled=false;renderLocal();renderNext();updateEstimate();}}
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
   initChecklist();
   window.addEventListener("offline",()=>{if(allowed()){clearPrivate();privateSummary("warning","Sem ligação");setText("v580-health-reason","Sem ligação à rede; dados não confirmados.");}});
   window.addEventListener("online",()=>{if(allowed())void refresh(true);});
   document.addEventListener("visibilitychange",()=>{if(!document.hidden&&allowed())void refresh();});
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
   $("v5715-vault-confirm")?.addEventListener("click",()=>void confirmPrivateExternal());
   $("v590-external-more")?.addEventListener("click",()=>void loadExternalHistory());
   section.addEventListener("toggle",()=>{if(section.open)void refresh();});
   const check=()=>{if(allowed()) {renderLocal();renderNext();updateEstimate();void refresh();}else {clearPrivate();section.open=false;section.querySelectorAll(".tla-backup-disclosure").forEach(d=>{d.open=false;});}};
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
