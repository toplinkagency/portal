/* TLA Events V4.9.8 — View-only enhancements. All mutations stay in existing RPC handlers. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const make=(tag,cls="",value)=>{const n=document.createElement(tag);n.className=cls;if(value!==undefined)n.textContent=value;return n};
const set=(el,text)=>{if(el&&el.textContent!==text)el.textContent=text};
const originalActions=new WeakMap();
function quick(card){
 const panel=card.querySelector(":scope > .v49-advanced-groups");
 const root=panel?.querySelector(".tla-v42-button-grid");if(!root)return;
 set(panel.querySelector(".event-section-title")||panel.querySelector(":scope > summary"),"Gestão rápida de inscrições e vagas");
 const own=originalActions.get(card)||card.querySelector(":scope > .actions");
 if(own&&!originalActions.has(card))originalActions.set(card,own);
 const loose=[...root.children].filter(x=>x.tagName==="BUTTON");
 let layout=root.querySelector(":scope > .v498-bulk-layout");
 if(!layout&&!loose.length)return;
 if(!layout){layout=make("div","v498-bulk-layout");root.prepend(layout)}
 const defs=[["general","Inscrições gerais"],["groups","Gestão de grupos e categorias"],
 ["event","Estado do evento"],["queue","Lista de espera"],["danger","Zona de risco"]];
 const blocks={};
 for(const [key,title] of defs){
   let section=layout.querySelector('[data-block="'+key+'"]');
   if(!section){section=make("section","v498-bulk-block");section.dataset.block=key;
     section.append(make("h4","",title),make("p","v498-block-status"),make("div","v498-block-actions"));
     layout.append(section)}
   blocks[key]=section;
 }
 const body=k=>blocks[k].querySelector(".v498-block-actions");
 for(const button of loose){
   const label=button.textContent;
   if(/inscrições gerais/i.test(label))body("general").append(button);
   else if(/todos os grupos|^(Abrir|Fechar) (TLA|Sponsor|Público)/i.test(label)){
     const key=/todos os grupos/i.test(label)?"all":/TLA/i.test(label)?"tla":
       /Sponsor/i.test(label)?"sponsor":"public";
     let item=body("groups").querySelector('[data-group="'+key+'"]');
     if(!item){item=make("div","v498-group-item");item.dataset.group=key;
       item.append(make("span","v498-group-label"),make("div","v498-group-button"));
       body("groups").append(item)}
     item.querySelector(".v498-group-button").append(button);
   }else if(/lista de espera/i.test(label))body("queue").append(button);
   else if(/Excluir evento/i.test(label))body("danger").append(button);
   else body("event").append(button);
 }
 const native=originalActions.get(card);
 if(native?.querySelector("button")&&native.parentElement!==body("event"))
   body("event").prepend(native);
 const hint=panel.querySelector(".v45-manage-summary");
 const summary=hint?.textContent||"";
 const count=pattern=>summary.match(pattern)?.[1]||"";
 const nums={all:count(/Grupos abertos:\s*(\d+\/\d+)/),tla:count(/\bTLA\s+(\d+\/\d+)/),
   sponsor:count(/Sponsor\s+(\d+\/\d+)/),public:count(/Público\s+(\d+\/\d+)/)};
 const labels={all:"Todos os grupos",tla:"TLA",sponsor:"Sponsor",public:"Público"};
 for(const [key,label] of Object.entries(labels)){
   const tile=body("groups").querySelector('[data-group="'+key+'"]');
   if(key==="sponsor"&&tile){const members=root.querySelector(":scope > .quick-sponsors");if(members)tile.append(members);}
   if(tile)set(tile.querySelector(".v498-group-label"),label+(nums[key]?" · "+nums[key]+" abertos":""));
 }
 if(hint)hint.classList.add("v498-silent");
 const state=panel.querySelector(".tla-v42-state");
 const content=state?.textContent||"";
 blocks.groups.dataset.blocked=String(!/Inscrições gerais:\s*ATIVAS/.test(content));
 if(state)state.classList.toggle("v498-silent",/^Estado:/.test(content));
 set(blocks.general.querySelector(".v498-block-status"),
   ({"ATIVAS":"Ativas","DESATIVADAS":"Inativas"})[/Inscrições gerais:\s*(ATIVAS|DESATIVADAS)/.exec(content)?.[1]]||"");
 set(blocks.event.querySelector(".v498-block-status"),
   /Estado:\s*([^·]+)/.exec(content)?.[1]?.trim()||"");
 set(blocks.queue.querySelector(".v498-block-status"),
   (/Lista de espera:\s*([^·]+)/.exec(content)?.[1]||"").replace("DESATIVADA","Inativa").replace("ATIVA","Ativa").trim());
 for(const section of [blocks.general,blocks.event,blocks.queue]){
   const badge=section.querySelector(".v498-block-status");
   badge.dataset.state=/^(Ativ|Aberto)/.test(badge.textContent)?"active":badge.textContent==="Pausado"?"paused":"inactive";
 }
 blocks.danger.hidden=!body("danger").querySelector("button");
}
function closeMenus(except){
 for(const menu of document.querySelectorAll(".v498-menu[open]"))
  if(menu!==except)menu.open=false;
}
function position(menu){
 if(!menu.open)return;
 const trigger=menu.querySelector("summary").getBoundingClientRect();
 const popup=menu.querySelector(".v498-popup");
 const width=Math.min(245,innerWidth-16),height=Math.min(popup.scrollHeight,innerHeight*.72);
 popup.style.left=Math.max(8,Math.min(innerWidth-width-8,trigger.right-width))+"px";
 popup.style.top=(innerHeight-trigger.bottom>=height+8?
   trigger.bottom+4:Math.max(8,trigger.top-height-4))+"px";
 popup.style.width=width+"px";
}
function account(card){
 if(card.dataset.v498Account)return;
 const folded=card.querySelector(":scope > details.v45-admin-folded");
 if(!folded)return;
 folded.replaceWith(...[...folded.children].filter(el=>el.tagName!=="SUMMARY"));
 const title=card.querySelector(":scope > h3"),ps=[...card.querySelectorAll(":scope > p")];
 if(!title||ps.length<3)return;
 const [username,role,state]=ps;
 const identity=make("div","v498-account-identity");
 username.textContent=username.textContent.replace(/^Username:\s*/,"@");
 role.textContent=role.textContent.replace(/^Permissão:\s*/,"");
 state.textContent=state.textContent.replace(/^Estado:\s*/,"")
   .replace("Pendente: alteração de palavra-passe","Alterar palavra-passe");
 identity.append(title,username,...ps.slice(3));
 const actions=[...card.querySelectorAll(":scope > button,:scope > .actions > button")];
 card.dataset.v498Account="1";card.classList.add("v498-account");
 if(actions.length){
   const menu=make("details","v498-menu"),trigger=make("summary","v498-menu-trigger","⋮");
   trigger.title="Ações administrativas";trigger.setAttribute("aria-label","Ações de "+title.textContent);
   const popup=make("div","v498-popup");
   for(const action of actions){
     action.classList.add("v498-menu-action");
     if(/Eliminar conta/i.test(action.textContent))action.classList.add("v498-danger");
     popup.append(action);
   }
   menu.append(trigger,popup);
   menu.addEventListener("toggle",()=>{if(menu.open){closeMenus(menu);requestAnimationFrame(()=>position(menu))}});
   popup.addEventListener("click",event=>{if(event.target.closest("button"))menu.open=false});
   card.replaceChildren(identity,role,state,menu);
 }else card.replaceChildren(identity,role,state);
}
function eventCard(card){
 if(card.dataset.v498Event)return;
 const toolbar=card.querySelector(":scope > .v481-event-toolbar");
 const heading=card.querySelector(":scope > h3");
 const ps=[...card.querySelectorAll(":scope > p")];
 if(!toolbar||!heading||ps.length<2)return;
 card.dataset.v498Event="1";card.classList.add("v498-event");
 if(!card.querySelector(".event-header-summary")){ps[0].classList.add("v498-event-meta");ps[1].classList.add("v498-event-stats");}
 toolbar.classList.add("v498-event-actions");
 const open=toolbar.querySelector(".v481-event-toggle");
 if(open)open.addEventListener("click",()=>queueMicrotask(()=>
   set(open,card.dataset.v481Collapsed==="true"?"Gerir evento":"Recolher")));
 const link=toolbar.querySelector(".public-event-link");
 if(link){set(link,"Página pública");link.setAttribute("aria-label","Ver página pública de "+heading.textContent)}
}
function filters(){
 const accounts=$("accounts-list"),events=$("admin-events");
 if(accounts&&!$("v498-account-filters")){
   const area=make("div","v498-filters");area.id="v498-account-filters";
   const search=make("input");search.type="search";search.placeholder="Pesquisar nome ou username";
   search.id="v498-account-search";search.setAttribute("aria-label","Pesquisar administradores");
   const state=make("select");state.id="v498-account-status";
   state.setAttribute("aria-label","Estado da conta");
   for(const name of ["Todos os estados","Ativo","Suspenso","Bloqueado","Alterar palavra-passe"])
     state.add(new Option(name,name==="Todos os estados"?"all":name));
   area.append(search,state);accounts.before(area);
   search.addEventListener("input",applyFilters);state.addEventListener("change",applyFilters);
 }
 if(events&&!$("v498-event-filters")){
   const area=make("div","v498-filters");area.id="v498-event-filters";
   const search=make("input");search.type="search";search.placeholder="Pesquisar evento";
   search.id="v498-event-search";search.setAttribute("aria-label","Pesquisar eventos pelo nome");
   const state=make("select");state.id="v498-event-status";
   state.setAttribute("aria-label","Estado do evento");
   for(const name of ["Todos os estados","Rascunho","Aberto","Pausado","Fechado","Concluído"])
     state.add(new Option(name,name==="Todos os estados"?"all":name));
   area.append(search,state);events.before(area);
   search.addEventListener("input",applyFilters);state.addEventListener("change",applyFilters);
 }
 set($("reload-events"),"Atualizar");set($("reload-accounts"),"Atualizar");
 $("create-admin-details")?.classList.add("v498-create-admin");
}
function applyFilters(){
 const accounts=$("accounts-list"),events=$("admin-events");
 const accountTerm=($("v498-account-search")?.value||"").toLocaleLowerCase();
 const accountStatus=$("v498-account-status")?.value||"all";
 for(const card of accounts?.querySelectorAll(":scope > .v498-account")||[]){
   const text=card.querySelector(".v498-account-identity")?.textContent.toLocaleLowerCase()||"";
   const status=card.querySelector(":scope > p:nth-child(3)")?.textContent||"";
   card.hidden=!(text.includes(accountTerm)&&(accountStatus==="all"||status.includes(accountStatus)));
 }
 const accountTotal=accounts?.querySelectorAll(":scope > .v498-account").length||0;
 const accountSummary=$("accounts-panel")?.querySelector(":scope > summary");
 const accountLabel=accountSummary?.querySelector(":scope > .tla-ds-title");
 if(accountLabel){
   // The V4.15 design system owns this summary's SVG icon and chevron.
   // Change the visible label and badge, never replace summary.textContent.
   set(accountLabel,"Gestão de administradores");
   window.TLA_V415_ADMIN_DESIGN?.counts?.accounts(accountTotal);
 }else{
   set(accountSummary,"Gestão de administradores ("+accountTotal+")");
 }
 if(window.TLA_V414_ADMIN_VIEWS?.apply){
   window.TLA_V414_ADMIN_VIEWS.apply();
   return;
 }
 const term=($("v498-event-search")?.value||"").toLocaleLowerCase();
 const state=$("v498-event-status")?.value||"all";
 for(const card of events?.querySelectorAll(":scope > .event-card[data-event-id]")||[]){
   const name=card.querySelector(":scope > h3")?.textContent.toLocaleLowerCase()||"";
   const meta=card.querySelector(".v498-event-meta")?.textContent||"";
   card.hidden=!(name.includes(term)&&(state==="all"||(card.dataset.statusLabel?card.dataset.statusLabel===state:meta.includes("Estado: "+state))));
 }
 const eventsSummary=$("events-section")?.querySelector(":scope > summary");
 const eventsLabel=eventsSummary?.querySelector(":scope > .tla-ds-title");
 set(eventsLabel||eventsSummary,
   "Gestão de eventos ("+(events?.querySelectorAll(":scope > .event-card[data-event-id]").length||0)+")");
}
function admin(){
 const events=$("admin-events"),accounts=$("accounts-list");
 if(!events)return;
 filters();
 let pending=false;
 const paint=()=>{
   pending=false;
   for(const item of accounts?.querySelectorAll(":scope > article[data-account-id]")||[])account(item);
   for(const item of events.querySelectorAll(":scope > article[data-event-id]")){
     eventCard(item);quick(item);
   }
   for(const header of document.querySelectorAll(".v491-overview-summary-title"))
     set(header,"Resumo de ocupação");
   applyFilters();
 };
 const schedule=()=>{if(!pending){pending=true;queueMicrotask(paint)}};
 const observer=new MutationObserver(schedule);
 observer.observe(events,{childList:true,subtree:true,characterData:true});
 if(accounts)observer.observe(accounts,{childList:true,subtree:true});
 schedule();
 document.addEventListener("pointerdown",e=>{if(!e.target.closest(".v498-menu"))closeMenus()});
 document.addEventListener("keydown",e=>{if(e.key==="Escape")closeMenus()});
 window.addEventListener("resize",()=>document.querySelectorAll(".v498-menu[open]").forEach(position));
 window.addEventListener("scroll",()=>document.querySelectorAll(".v498-menu[open]").forEach(position),true);
}
function times(){
 const rounds=$("rounds");if(!rounds)return;
 let pending=false;
 const paint=()=>{
   pending=false;
   let previous=$("event-date")?.textContent.trim()||"";
   for(const group of rounds.querySelectorAll(":scope > .v45-group")){
     const day=group.querySelector(".v494-round-date");
     if(day){
       const date=day.textContent.replace(/^🗓\s*/u,"").trim();
       day.hidden=date===previous;previous=date;
     }
     for(const [selector,label] of [
       [".v494-round-time-official","Brasília (BRT)"],
       [".v494-round-time-local","Na sua região"]
     ]){
       const span=group.querySelector(selector);
       if(!span||span.dataset.v498Time)return;
       const parts=span.textContent.split(" · ");
       span.dataset.v498Time="1";span.classList.add("v498-time");
       span.replaceChildren(make("span","v498-time-label",label),
         make("strong","v498-time-value",parts[1]||"—"));
       if(parts.length>2)span.append(make("small","v498-time-day",parts.slice(2).join(" · ")));
     }
   }
 };
 const schedule=()=>{if(!pending){pending=true;queueMicrotask(paint)}};
 new MutationObserver(schedule).observe(rounds,{childList:true});
 schedule();
}
if($("admin-events"))admin();
if($("rounds"))times();
})();
