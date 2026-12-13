(() => {
  "use strict";
  const el = (tag, text) => {const node=document.createElement(tag); if(text!=null)node.textContent=text; return node;};
  const byId = id => document.getElementById(id);
  const date = value => new Intl.DateTimeFormat("pt-PT",{dateStyle:"short",timeStyle:"short"}).format(new Date(value));
  const denial = reason=>({idle:"A sua sessão terminou após 7 dias de inatividade.",absolute:"A sua sessão atingiu o período máximo de 30 dias.",blocked:"O acesso à sua conta encontra-se suspenso.",revoked:"Esta sessão foi terminada por motivos de segurança."}[reason]||"A sessão terminou.")+" Inicie sessão novamente para continuar.";
  const historyLabels={idle_expired:"Expiração por inatividade",absolute_expired:"Duração máxima atingida",verification_success:"Identidade confirmada",verification_failed:"Confirmação de identidade recusada",login:"Início de sessão",logout:"Sessão terminada",revoke_one:"Sessão revogada",revoke_others:"Outras sessões terminadas",revoke_all:"Todos os acessos terminados",account_changed:"Estado ou permissões alterados",account_deleted:"Conta eliminada",password_changed:"Palavra-passe alterada",verification_requested:"Confirmação de identidade solicitada"};
  let db, userId, generation=0, activityAt=0, timer, verifying=false, pendingActivity=false;
  const panels=new Set();
  Object.assign(historyLabels,{account_blocked:"Conta bloqueada",account_suspended:"Conta suspensa",
    account_activated:"Conta ativada",permissions_changed:"Permissões alteradas",password_reset:"Solicitada nova palavra-passe"});
  function button(text,action){const b=el("button",text);b.type="button";b.className="secondary";b.onclick=action;return b;}
  function device(){
    const ua=navigator.userAgent;
    return {p_browser:/Edg\//.test(ua)?"Edge":/Firefox|FxiOS/.test(ua)?"Firefox":/Chrome|CriOS/.test(ua)?"Chrome":/Safari/.test(ua)?"Safari":"Outro",
      p_platform:/Android/.test(ua)?"Android":/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1)?"iOS":/Windows/.test(ua)?"Windows":/Mac OS/.test(ua)?"macOS":/Linux/.test(ua)?"Linux":"Outro"};
  }
  async function check(active){
    if(!userId||document.hidden)return;
    if(verifying){if(active)pendingActivity=true;return;}
    const token=generation;
    verifying=true;
    try{
      const answer=await db.rpc("tla_session_touch",{p_activity:active,...device()});
      if(generation!==token)return;
      if(answer.data===false||answer.error?.code==="PT401"){
        window.tlaEndAdminSession(denial(answer.error?.details));return;
      }
      if(!answer.error && active)activityAt=Date.now();
      const status=byId("security-status");
      if(status && byId("security-sessions")?.open)status.textContent=answer.error?"Ligação temporariamente indisponível.":"";
    }catch{ /* A transport failure never revokes a session. */ }
    finally{
      if(token===generation){
        verifying=false;
        const retry=pendingActivity&&!active;
        pendingActivity=false;
        if(retry)void check(true);
      }
    }
  }
  function interaction(e){if(e.isTrusted&&!document.hidden&&Date.now()-activityAt>=300000)void check(true);}
  function visible(){if(!document.hidden)void check(false);}
  function stop(){
    generation++;clearInterval(timer);userId=null;verifying=false;pendingActivity=false;activityAt=0;
    if(byId("security-status"))byId("security-status").textContent="";
    for(const panel of panels){panel.ontoggle=null;panel.open=false;panel.querySelector(".security-content")?.replaceChildren();}
    panels.clear();
    document.removeEventListener("pointerdown",interaction,true);document.removeEventListener("keydown",interaction,true);
    document.removeEventListener("visibilitychange",visible);
    byId("security-dialog")?.close();
    window.TLAChangelog?.stop();
  }
  function start(client,id,isSuper){
    stop();db=client;userId=id;
    setupPanel(byId("security-sessions"),id,false);
    window.TLAChangelog.start(client,isSuper);
    document.addEventListener("pointerdown",interaction,true);document.addEventListener("keydown",interaction,true);
    document.addEventListener("visibilitychange",visible);timer=setInterval(visible,60000);
    void check(false);
  }
  const sessionAuthorizedOperations=new Set(["delete_event","reset_password","status_active","status_suspended","status_blocked","revoke_one","revoke_others","revoke_all","notes_export","notes_capacity","notes_purge"]);
  function sessionAuthorized(operation){return sessionAuthorizedOperations.has(operation)||/^(grant|revoke)_event_access:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(operation)}
  async function proof(operation,target,label,{requirePassword=false}={}){
    if(!requirePassword&&sessionAuthorized(operation)){if(!db||!userId)throw Error("Sessão indisponível.");return null;}
    const dialog=byId("security-dialog"),form=dialog.querySelector("form"),input=form.elements.password,submit=form.querySelector("[type=submit]");
    if(dialog.open)throw Error("Existe uma confirmação em curso.");
    dialog.querySelector("p").textContent=label;const message=dialog.querySelector("[role=status]");message.textContent="";input.value="";input.type="password";submit.disabled=true;
    const toggle=byId("security-show-password");toggle.textContent="Mostrar";toggle.setAttribute("aria-pressed","false");toggle.setAttribute("aria-label","Mostrar palavra-passe");
    toggle.onclick=()=>{const show=input.type==="password";input.type=show?"text":"password";toggle.textContent=show?"Ocultar":"Mostrar";toggle.setAttribute("aria-label",toggle.textContent+" palavra-passe");toggle.setAttribute("aria-pressed",String(show));};
    input.oninput=()=>{submit.disabled=!input.value;};
    const token=generation;let value=null,request=0;
    return new Promise((resolve,reject)=>{
      form.onsubmit=async e=>{
        e.preventDefault();if(!input.value||submit.disabled)return;
        submit.disabled=true;const attempt=++request;
        try{
          const answer=await db.functions.invoke("tla-security",{body:{action:"verify",operation,target,password:input.value}});
          if(!dialog.open||generation!==token||request!==attempt)return;
          if(answer.error||!answer.data?.proof){
            let reason;
            try{reason=(await answer.error?.context?.json())?.error;}catch{}
            throw Error(reason||"Não foi possível confirmar a palavra-passe.");
          }
          value=answer.data.proof;dialog.close();
        }catch(e){if(dialog.open&&request===attempt){input.value="";message.textContent=e.message;input.focus();}}
        finally{if(dialog.open&&request===attempt)submit.disabled=!input.value;}
      };
      dialog.onclose=()=>{request++;input.value="";form.onsubmit=null;dialog.onclose=null;value?resolve(value):reject(Error("Operação cancelada."));};
      try{
        dialog.showModal();
        if(!dialog.getClientRects().length||getComputedStyle(dialog).visibility==="hidden")throw Error("A janela de confirmação não está visível.");
        input.focus();
      }catch(error){dialog.onclose=null;form.onsubmit=null;input.value="";if(dialog.open)dialog.close();reject(error);}

    });
  }
  function account(card,id){
    const p=el("details");p.className="security-target";p.append(el("summary","Segurança e sessões"),el("div"));
    p.lastChild.className="security-content";card.append(p);setupPanel(p,id,true);
  }
  function setupPanel(panel,owner,other){
    for(const old of panels)if(!old.isConnected)panels.delete(old);
    panels.add(panel);
    const area=panel.querySelector(".security-content");let revision=0;
    async function render(){
      const seq=++revision,token=generation;
      const valid=()=>seq===revision&&token===generation&&panel.open&&panel.isConnected;
      area.replaceChildren(el("p","A consultar sessões…"));
      try{
        const {data,error}=await db.rpc("tla_security_sessions",{p_owner:owner});
        if(error||!data)throw Error("Não foi possível consultar as sessões.");
        if(!valid())return;
        const active=data.devices.filter(d=>d.status==="active");
        const note=el("p");note.setAttribute("role","status");
        const controls=el("div");controls.className="security-actions";
        const act=(op,target,label)=>button(label,async ev=>{
          const b=ev.currentTarget;b.disabled=true;
          try{
            if(!window.confirm(label+"?"))return;
            const grant=await proof(op,target,label);
            if(!valid())return;
            const result=await db.rpc("tla_security_revoke",{p_operation:op,p_target:target,p_proof:grant});
            if(result.error)throw Error("Não foi possível confirmar a revogação. Atualize as sessões.");
            await render();
          }catch(e){if(valid())note.textContent=e.message;}finally{b.disabled=false;}
        });
        controls.append(button("Atualizar",render));
        if(other&&active.length)controls.append(act("revoke_all",owner,"Terminar todos os acessos desta conta"));
        if(!other&&active.some(d=>!d.current))controls.append(act("revoke_others",owner,"Terminar todas as outras sessões"));
        area.replaceChildren(el("p",active.length===1?"1 sessão ativa":active.length+" sessões ativas"),controls,note);
        for(const d of data.devices){
          const row=el("div");row.className="security-device";
          row.append(el("strong",(d.browser||"Navegador desconhecido")+" · "+(d.platform||"Sistema desconhecido")+(d.current?" · Este dispositivo":"")),
            el("span",({active:"Ativa",revoked:"Terminada",expired:"Expirada"})[d.status]),
            el("small","Início "+date(d.started)+" · Última atividade "+date(d.activity)+" · Limite "+date(d.expires)));
          if(!d.current&&d.status==="active")row.append(act("revoke_one",d.id,"Terminar esta sessão"));
          area.append(row);
        }
        const history=el("details");history.append(el("summary","Histórico de segurança · 30 dias"));
        if(!data.history.length)history.append(el("p","Sem atividade de segurança registada."));
        else {
          const list=el("ul");history.append(list);
          function appendPage(items){
            for(const h of items.slice(0,50)){
              const label=historyLabels[h.event]||(h.event.startsWith("authorized_")?"Operação crítica autorizada":"Alteração de segurança");
              list.append(el("li",date(h.happened_at)+" · "+label));
            }
            if(items.length<=50)return;
            const last=items[49];
            const more=button("Ver registos anteriores",async()=>{
              more.disabled=true;
              try{
                const result=await db.rpc("tla_security_history",{p_owner:owner,p_before:last.happened_at,p_before_id:last.id});
                if(!valid())return;
                if(result.error)throw Error();
                more.remove();appendPage(result.data);note.textContent="";
              }catch{if(valid())note.textContent="Não foi possível carregar os registos anteriores. Tente novamente.";}
              finally{more.disabled=false;}
            });
            history.append(more);
          }
          appendPage(data.history);
        }
        area.append(history);
      }catch(e){if(valid())area.replaceChildren(el("p",e.message),button("Tentar novamente",render));}
    }
    panel.ontoggle=()=>{if(panel.open)void render();else{revision++;area.replaceChildren();}};
  }
  async function logout(){
    const r=await db.rpc("tla_security_revoke",{p_operation:"logout",p_target:userId});
    if(r.error&&r.error.code!=="PT401")throw Error("Não foi possível confirmar o fim da sessão. Verifique a ligação e tente novamente.");
  }
  window.TLASecurity={start,stop,proof,account,logout,denial};
})();
