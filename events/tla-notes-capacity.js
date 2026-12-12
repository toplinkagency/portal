/* Aggregate-only capacity dashboard; no document titles or owner identifiers. */
const mib=n=>(Number(n)/1048576).toLocaleString("pt-PT",{maximumFractionDigits:2})+" MiB";
const number=n=>Number(n).toLocaleString("pt-PT");
const element=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
export function createNotesCapacity(client,section,owner,onChanged){
 const body=section.querySelector("[data-notes-capacity-body]"),summary=section.querySelector("[data-notes-capacity-summary]");
 let active=true,seq=0,busy=false,notice="";
 const withIcon=(n,name)=>{const icon=window.TLA_V415_ADMIN_DESIGN?.icon?.(name);if(icon)n.prepend(icon);return n;};
 const paint=(label,level)=>{summary.textContent=label;summary.dataset.level=level;};
 const rpc=async(name,args={})=>{const {data,error}=await client.rpc("tla_notes_"+name,args);if(error)throw error;return data;};
 const refresh=async()=>{
  if(!active||!section.open||busy)return;const gen=++seq;body.replaceChildren(element("p","A consultar capacidade…",{role:"status"}));
  try{
   const data=await rpc("capacity");if(!active||gen!==seq||!section.open)return;
   const s=data.settings;paint(s.enabled?"Ativo":s.release_ready?"Desativado":"Aguardando publicação",s.enabled?"normal":"neutral");
   const totals=element("div",undefined,{class:"v410-capacity-meters notes-capacity-metrics"});
   for(const [label,value] of [["Notas",number(data.documents)],["Cadernos",number(data.notebooks)],["Versões",number(data.versions)],["Anexos",number(data.attachments)],["Administradores com notas",number(data.owners_with_notes)],["Base de dados das notas",mib(data.database_bytes)],["Anexos contabilizados",mib(data.charged_bytes)],["Anexos removidos",mib(data.removed_bytes)],["Reservas e operações",mib(data.reserved_bytes)]]){
    const card=element("section",undefined,{class:"v410-capacity-meter notes-capacity-metric"});const kind={"Notas":"notebook","Cadernos":"folder","Versões":"clock","Anexos":"paperclip","Administradores com notas":"users-round","Base de dados das notas":"database","Anexos contabilizados":"paperclip","Anexos removidos":"trash","Reservas e operações":"layers"}[label];card.append(withIcon(element("strong",label),kind),element("p",value));totals.append(card);
   }
   const alerts=element("div",undefined,{class:"v410-capacity-meter notes-capacity-alerts"});
   alerts.append(element("strong","Alertas por quota (contagens cumulativas)"),element("p",number(data.owners_at_80)+" a partir de 80% · "+number(data.owners_at_90)+" a partir de 90% · "+number(data.owners_at_100)+" a partir de 100%"));
   const retention=element("details",undefined,{class:"tla-ds-subaccordion"});const retentionSummary=element("summary",undefined,{class:"tla-ds-sub-summary","aria-expanded":"false"});retentionSummary.append(element("span","Inventário de recuperação e retenção"));const arrow=window.TLA_V415_ADMIN_DESIGN?.icon?.("chevron-down","tla-ds-chevron");if(arrow)retentionSummary.append(arrow);retention.append(retentionSummary);retention.addEventListener("toggle",()=>retentionSummary.setAttribute("aria-expanded",String(retention.open)));
   for(const [key,label] of [["expired_versions","Versões expiradas"],["expired_trashed_notes","Notas na lixeira além do prazo"],["expired_removed_attachments","Anexos removidos além do prazo"],["stale_uploads","Uploads interrompidos"],["unreferenced_objects","Objetos sem referência"],["missing_ready_objects","Objetos em falta"],["pending_physical_cleanup","Limpeza física pendente"]])retention.append(element("p",label+": "+number(data.retention[key])));
   const verified=Date.parse(s.backup_verified_at||"");const retentionActive=s.enabled&&s.release_ready&&s.retention_enabled&&Number.isFinite(verified)&&verified<=Date.now()&&verified>Date.now()-7*86400000;
   retention.append(element("p",retentionActive?"Retenção de histórico e notas sem anexos: ativa.":"Retenção automática: suspensa até validação de backup e autorização operacional."),element("p","A limpeza física utiliza um processo separado, com backup recente e referências protegidas."));
   const form=element("form",undefined,{class:"notes-capacity-form"}),file=element("input",undefined,{type:"number",min:1,max:15,step:1,required:"","aria-label":"Limite por ficheiro em MiB"}),quota=element("input",undefined,{type:"number",min:1,max:100,step:1,required:"","aria-label":"Limite por administrador em MiB"}),enabled=element("input",undefined,{type:"checkbox","aria-label":"Ativar Minhas notas"}),feedback=element("p",notice,{role:"status","aria-live":"polite"}),save=element("button","Guardar definições",{type:"submit"}),reload=element("button","Atualizar capacidade",{type:"button",class:"secondary"});
   file.value=String(Number(s.attachment_max_bytes)/1048576);quota.value=String(Number(s.owner_max_bytes)/1048576);enabled.checked=s.enabled;enabled.disabled=!s.release_ready&&!s.enabled;
   const label=(title,input)=>{const l=element("label",undefined,{class:"notes-capacity-field"});l.append(element("span",title),input);return l;};
   const switchLabel=element("label",undefined,{class:"notes-capacity-switch"});switchLabel.append(enabled,element("strong","Ativar Minhas notas"));
   const actions=element("div",undefined,{class:"notes-capacity-actions"});actions.append(withIcon(save,"save"),withIcon(reload,"refresh-cw"));
   form.append(element("h3","Definições globais"),label("Limite por ficheiro (1–15 MiB)",file),label("Limite por administrador (até 100 MiB)",quota),switchLabel,element("p","Desativar bloqueia o módulo e os lembretes sem apagar dados. Reduzir limites não elimina ficheiros existentes."),element("p","Retenção prevista: "+s.trash_days+" dias na lixeira e "+s.history_days+" dias de histórico. A aplicação depende do estado de retenção acima."),actions,feedback);
   reload.addEventListener("click",()=>void refresh());
   form.addEventListener("submit",async e=>{
    e.preventDefault();if(!active||busy)return;const f=Number(file.value),q=Number(quota.value),wanted=enabled.checked;
    if(!Number.isInteger(f)||!Number.isInteger(q)||f<1||f>15||q<f||q>100){feedback.textContent="Verifique os limites.";return;}
    if(!wanted&&s.enabled&&!confirm("Desativar Minhas notas para todos? Os dados serão preservados."))return;
    if(!window.TLASecurity?.proof){feedback.textContent="Confirmação indisponível.";return;}
    busy=true;save.disabled=true;notice="";
    try{const proof=await window.TLASecurity.proof("notes_capacity",owner,"Confirmar alteração da capacidade e disponibilidade das notas");if(!active||gen!==seq||!section.open)return;
     const r=await rpc("capacity_update",{p_expected:s.revision,p_file_mib:f,p_owner_mib:q,p_enabled:wanted,p_proof:proof});
     if(!active)return;if(r.status!=="saved"){feedback.textContent="As definições mudaram. Atualize e tente novamente.";return;}
     paint(wanted?"Ativo":"Desativado",wanted?"normal":"neutral");notice="Definições guardadas.";feedback.textContent=notice;await onChanged();
    }catch{if(active)feedback.textContent="Não foi possível guardar. Confirme a sessão e a palavra-passe.";}finally{busy=false;save.disabled=false;if(active&&notice&&section.open)await refresh();}
   });
   body.replaceChildren(totals,alerts,retention,form,element("p","Recolhido: "+new Date(data.collected_at).toLocaleString("pt-PT"),{class:"notes-capacity-collected"}));
  }catch{if(active&&gen===seq){paint("Indisponível","warning");body.replaceChildren(element("p","Não foi possível consultar a capacidade.",{role:"status"}));}}
 };
 const toggle=()=>{if(section.open)void refresh();else{seq++;body.replaceChildren();}};
 section.addEventListener("toggle",toggle);section.hidden=false;
 return Object.freeze({destroy(){active=false;seq++;section.removeEventListener("toggle",toggle);section.open=false;section.hidden=true;body.replaceChildren();paint("A verificar…","neutral");}});
}
export function capacityText(data){const used=Number(data.used_bytes),limit=Number(data.max_bytes),pct=limit>0?Math.floor(used*100/limit):0;return mib(used)+" de "+mib(limit)+" · "+pct+"%"+(pct>=100?" · Limite atingido":pct>=90?" · Capacidade crítica":pct>=80?" · Limite próximo":"");}
