/* TLA Events V4.7 — public waiting list with existing Turnstile protection.
 * Participants declare TLA, Sponsor or Public; declaration is not verified membership.
 * An entry is not a confirmed event registration and reserves no event slot.
 */
(() => {
  "use strict";
  const API="https://zuhozwndujsnnxkrcopk.supabase.co/functions/v1/super-task";
  const SITE_KEY="0x4AAAAAAFryZbTtLGzNVwh4";
  const SCRIPT_URL="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  const $=id=>document.getElementById(id);
  const el=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  };
  let eventData=null, widgetId=null, token="",verifiedAt=0,scriptTask=null;
  let receiptEvent=null, lastWaitlistEventId=null;
  let captchaStarting=false;
  const peopleInQueue=count=>count+" "+(count===1?"pessoa na fila":"pessoas na fila");
  const widget=()=>window.turnstile;
  function message(text,kind="neutral"){
    const node=$("v47-waitlist-message");
    if(node){node.textContent=text;node.dataset.kind=kind;}
  }
  function invalidate(){
    token="";verifiedAt=0;
    const submit=$("v47-waitlist-submit");
    if(submit)submit.disabled=true;
  }
  async function loadCaptcha(){
    if(widget()?.render)return widget();
    if(scriptTask)return scriptTask;
    scriptTask=new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src=SCRIPT_URL;script.async=true;
      const limit=setTimeout(()=>reject(new Error("Tempo limite da verificação.")),15000);
      script.onload=()=>{
        clearTimeout(limit);
        if(widget()?.render)resolve(widget());
        else reject(new Error("Verificação não carregou."));
      };
      script.onerror=()=>{
        clearTimeout(limit);script.remove();
        reject(new Error("Não foi possível carregar a proteção contra bots."));
      };
      document.head.append(script);
    }).catch(error=>{scriptTask=null;throw error;});
    return scriptTask;
  }
  function destroyWidget(){
    if(widgetId!==null){try{widget()?.remove?.(widgetId)}catch{}widgetId=null;}
    $("v47-waitlist-widget")?.replaceChildren();
    invalidate();
  }
  async function initCaptcha(){
    if(captchaStarting)return;
    captchaStarting=true;
    invalidate();
    destroyWidget();
    message("Carregando a verificação de segurança...");
    try{
      const cf=await loadCaptcha();
      const container=$("v47-waitlist-widget");
      if(!container||!$("v47-waitlist-details")?.open)return;
      widgetId=cf.render(container,{
        sitekey:SITE_KEY,action:"tla_register",theme:"dark",size:"flexible",
        callback:value=>{
          token=typeof value==="string"?value:"";verifiedAt=Date.now();
          $("v47-waitlist-submit").disabled=!token;
          message(token?"Verificação concluída. Pode entrar na lista de espera.":"Verificação inválida.");
        },
        "expired-callback":()=>{
          invalidate();message("A verificação expirou. Tente novamente.","error");
        },
        "error-callback":()=>{
          invalidate();message("Erro de segurança. Verifique a conexão e tente novamente.","error");
          return true;
        },
        "timeout-callback":()=>{
          invalidate();message("Tempo de verificação esgotado. Tente novamente.","error");
        },
      });
    }catch(error){
      invalidate();
      message("A verificação não carregou. Verifique a conexão ou desative bloqueadores e tente novamente.","error");
    }finally{
      captchaStarting=false;
    }
  }
  function install(){
    const anchor=$("v47-waitlist-section");
    if(!anchor||anchor.dataset.ready)return;
    anchor.dataset.ready="1";
    anchor.className="v47-waitlist-section";
    const title=el("h2","⏳ Lista de espera");
    title.append(el("span","ABERTA","v471-waitlist-badge"));
    const state=el("p","","v47-waitlist-overview");
    state.id="v47-waitlist-overview";
    const details=el("details");details.id="v47-waitlist-details";
    const summary=el("summary","Quero entrar na fila");
    const warning=el("p",
      "⚠️ IMPORTANTE: A lista de espera respeita a ordem de inscrição, mas participantes TLA e patrocinadores (Sponsors) têm prioridade na atribuição das vagas!",
      "v47-waitlist-warning");
    const explanation=el("p",
      "A entrada não garante vaga no evento. O grupo escolhido é apenas uma preferência.",
      "v47-waitlist-info");
    const form=el("form");form.id="v47-waitlist-form";
    const help=el("p",undefined,"v412-id-help");
    const helpButton=el("button",undefined,"v412-help-trigger");
    helpButton.type="button";
    helpButton.setAttribute("data-poppo-help","");
    helpButton.setAttribute("aria-haspopup","dialog");
    helpButton.setAttribute("aria-controls","v412-poppo-help-dialog");
    const icon=el("span","?","v412-help-icon");
    icon.setAttribute("aria-hidden","true");
    helpButton.append(icon,document.createTextNode("Onde encontro o meu Nome e ID Poppo?"));
    help.append(helpButton);
    const nameLabel=el("label","Nome (Poppo Live)");
    const name=el("input");name.id="v47-waitlist-name";
    name.required=true;name.minLength=2;name.maxLength=100;
    name.autocomplete="name";name.placeholder="Seu nome na Poppo Live";
    nameLabel.append(name);
    const idLabel=el("label","Poppo ID");
    const poppo=el("input");poppo.id="v47-waitlist-poppo";
    poppo.required=true;poppo.inputMode="numeric";poppo.pattern="[0-9]{1,30}";
    poppo.placeholder="Ex.: 12345678";
    idLabel.append(poppo);
    const groupLabel=el("label","Grupo e horário de preferência (opcional)");
    const group=el("select");group.id="v47-waitlist-group";
    groupLabel.append(group);
    const categoryLabel=el("label","Categoria (declarada)");
    const category=el("select");category.id="v47-waitlist-category";
    category.required=true;
    for(const [value,title] of [
      ["tla","TLA"],["sponsor","Sponsor (Patrocinador)"],["public","Público"]
    ])category.add(new Option(title,value));
    category.value="public";
    categoryLabel.append(category);
    const accepted=el("label",undefined,"v47-waitlist-consent");
    const checked=el("input");checked.id="v47-waitlist-consent";
    checked.type="checkbox";checked.required=true;
    const terms=el("span","Li e concordo com o regulamento e entendo que a lista de espera não garante uma vaga.");
    const link=el("a"," Ler regulamento");link.href="#event-rules";
    link.addEventListener("click",event=>{
      const rules=$("event-rules");
      if(!rules)return;
      event.preventDefault();
      rules.open=true;
      rules.scrollIntoView({behavior:"smooth",block:"start"});
      rules.querySelector("summary")?.focus({preventScroll:true});
    });
    terms.append(link);accepted.append(checked,terms);
    const security=el("div",undefined,"v47-waitlist-security");
    security.append(el("strong","Verificação de segurança"));
    const widgetContainer=el("div");widgetContainer.id="v47-waitlist-widget";
    const status=el("p","A verificação de segurança começa quando você preenche o formulário.");
    status.id="v47-waitlist-message";status.setAttribute("role","status");
    const retry=el("button","Tentar verificação novamente");
    retry.id="v47-waitlist-retry";retry.type="button";retry.className="secondary";
    retry.addEventListener("click",initCaptcha);
    security.append(widgetContainer,status,retry);
    const updated=el("section");updated.className="req-body";updated.hidden=true;
    const submit=el("button","Confirmar entrada");
    submit.id="v47-waitlist-submit";submit.type="submit";submit.disabled=true;
    const contact=window.TLAWaitlistContact.create();
    form.append(help,nameLabel,idLabel,categoryLabel,groupLabel,contact.field,accepted,updated,security,window.TLAResult.soundSwitch(),submit);
    details.append(summary,warning,explanation,form);
    const receipt=el("div",undefined,"v47-waitlist-receipt");
    receipt.id="v47-waitlist-receipt";receipt.hidden=true;
    anchor.append(title,state,details,receipt);
    // Opening the disclosure never focuses a text field or starts a
    // third-party CAPTCHA iframe. The iframe is loaded on the first deliberate
    // interaction with a field, so it cannot steal focus on Android.
    details.addEventListener("toggle",()=>{
      if(details.open) void contact.prepare();
      if(!details.open){
        destroyWidget();
        message("A verificação de segurança começa quando você preenche o formulário.");
      }
    });
    form.addEventListener("focusin",event=>{
      if(!details.open||widgetId!==null||captchaStarting)return;
      if(event.target.matches('input:not([type="checkbox"]),select,textarea'))
        void initCaptcha();
    });
    category.addEventListener("change",()=>{updated.hidden=true;});
    let submitting=false;
    form.addEventListener("submit",async e=>{
      e.preventDefault();
      if(submitting||!eventData?.id||!form.reportValidity())return;
      if(!token||Date.now()-verifiedAt>240000||
         widget()?.getResponse?.(widgetId)!==token){
        invalidate();message("A verificação expirou. Tente novamente.","error");return;
      }
      const body={
        registration_type:"waitlist",event_id:eventData.id,category:category.selectedOptions[0].dataset.category,
        sponsor_id:category.selectedOptions[0].dataset.sponsor || null,
        name:name.value.trim(),poppo_id:poppo.value.trim(),
        preferred_round_id:group.value||null,rules_accepted:checked.checked,
        ...contact.data(),turnstile_token:token
      };
      submitting=true; submit.disabled=true;
      updated.hidden=true;
      const requirement=eventData.participation_requirement;
      if(window.TLARequirement?.applies(requirement,body.category,body.sponsor_id)){
        let agreed;
        try{agreed=await window.TLARequirement.confirm(requirement);}
        finally{submitting=false;submit.disabled=!token;}
        if(!agreed){submit.focus({preventScroll:true});return;}
        if(!token || Date.now()-verifiedAt>240000 || widget()?.getResponse?.(widgetId)!==token){
          invalidate();message("A verificação expirou. Tente novamente.","error");return;
        }
        body.requirement_version=requirement.id;body.requirement_confirmed=true;body.turnstile_token=token;
        submitting=true;submit.disabled=true;
      }
      const finishSound=window.TLAResult.submission();
      const categoryLabel=category.selectedOptions[0].textContent;
      const groupUrl=eventData.whatsapp_url;
      message("Confirmando a posição na lista de espera...");
      try {
        const response=await fetch(API,{
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify(body)
        });
        const data=await response.json().catch(()=>({}));
        if(response.status!==201||data.success!==true||!Number.isSafeInteger(data.position)||data.position<1){
          if(data.code==="REQUIREMENT_CHANGED"){
            eventData.participation_requirement=data.requirement;
            if(window.TLARequirement?.applies(data.requirement,body.category,body.sponsor_id)){
              updated.replaceChildren(el("strong",window.TLARequirement.title),window.TLARequirement.formatted(data.requirement.body));updated.hidden=false;
            }
            throw new Error(window.TLARequirement.changed);
          }
          if(response.status===409)throw new Error(
            String(data.error||"").includes("Poppo")
              ?"Este ID Poppo já está inscrito ou está na lista de espera."
              :"Lista de espera indisponível. Atualize o evento.");
          if(response.status===403)throw new Error("Verificação de segurança rejeitada. Tente novamente.");
          if(response.status===429)throw new Error("Muitas tentativas. Tente novamente mais tarde.");
          throw new Error("Não foi possível verificar o resultado. Consulte sua inscrição antes de tentar novamente.");
        }
        receiptEvent=eventData.id;
        window.TLAResult.present(receipt,"waiting",{name:body.name,poppoId:body.poppo_id,category:categoryLabel,
          position:data.position,contact:Boolean(body.whatsapp && body.whatsapp_consent),groupUrl});
        finishSound("waiting");
        form.reset();
        details.open=false;
        details.hidden=true;
        state.textContent=peopleInQueue(Number(data.waiting_count)||0);
        receipt.scrollIntoView({behavior:"smooth",block:"center"});
      }catch(error){
        message(error instanceof TypeError ? "Falha na conexão. Consulte sua inscrição antes de tentar novamente." : error.message,"error");
        finishSound("error");
        invalidate();
        try{widget()?.reset?.(widgetId)}catch{}
      }finally{submitting=false;}
    });
  }
  function update(event){
    eventData=event;
    install();
    const area=$("v47-waitlist-section");
    if(!area)return;
    const enabled=event?.waitlist_enabled===true && event.status==="open";
    area.hidden=!enabled;
    if(!enabled)return;
    const count=Number(event.waitlist_count)||0;
    // The waitlist must expose ONLY categories that have configured slots
    // in this event, even when the groups are currently closed or full.
    const choices=TLASponsors.options(event).filter(row=>(event.rounds||[]).some(round=>
      TLASponsors.rows(event,round).some(c=>TLASponsors.key(c)===TLASponsors.key(row)&&Number(c.total)>0)));
    const availableCategories=choices.map(row=>row.category);
    const category=$("v47-waitlist-category");
    const previousCategory=category.value;
    category.replaceChildren();
    for(const row of choices){
      const opt=new Option(TLASponsors.label(row),TLASponsors.key(row));
      opt.dataset.category=row.category;if(row.sponsor_id)opt.dataset.sponsor=row.sponsor_id;
      category.add(opt);
    }
    category.disabled=!choices.length;
    if(choices.some(row=>TLASponsors.key(row)===previousCategory))category.value=previousCategory;
    const anyAvailable=(event.rounds||[]).some(round=>
      round.status==="open" && TLASponsors.rows(event,round).some(item=>
        availableCategories.includes(item.category) && item.registration_open===true &&
        Number(item.available)>0
      )
    );
    const message=anyAvailable
      ?"🟡 Entrada antecipada aberta · "+peopleInQueue(count)
      :"🔴 VAGAS ESGOTADAS · "+peopleInQueue(count);
    $("v47-waitlist-overview").textContent=availableCategories.length
      ?message
      :"Nenhuma categoria com vagas configuradas neste evento.";
    $("v47-waitlist-details").hidden=availableCategories.length===0 || receiptEvent===event.id;
    const group=$("v47-waitlist-group");
    const previous=group.value;
    group.replaceChildren();
    group.add(new Option("Sem preferência de grupo",""));
    for(const entry of event.rounds||[]){
      let time="Horário a definir";
      try{time=new Intl.DateTimeFormat("pt-BR",{
        timeZone:"America/Sao_Paulo",hour:"2-digit",
        minute:"2-digit",hourCycle:"h23"
      }).format(new Date(entry.start_time))+" BRT";}catch{}
      group.add(new Option("Grupo "+entry.number+" · "+time,entry.id));
    }
    if([...group.options].some(option=>option.value===previous))group.value=previous;
    const rules=$("event-rules");
    const registration=$("registration-panel");
    if(rules&&registration){
      if(rules.nextElementSibling!==area)rules.after(area);
      if(area.nextElementSibling!==registration)area.after(registration);
    }
    const details=$("v47-waitlist-details");
    const changedEvent=lastWaitlistEventId!==event.id;
    lastWaitlistEventId=event.id;
    if(receiptEvent!==event.id){
      $("v47-waitlist-receipt").hidden=true;
      details.hidden=false;
      // Preserve an open waitlist form and CAPTCHA during availability refresh.
      if(changedEvent)details.open=false;
    }
  }
  window.TLA_V47_WAITLIST=Object.freeze({update});
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",install,{once:true});
  else install();
})();