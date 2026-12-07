/* The catalog and the slideshow receive the same public response. Only dates
 * from public group details are retained, and only while a calendar is open. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const ns="http://www.w3.org/2000/svg";
function icon(name){
  const svg=document.createElementNS(ns,"svg"),use=document.createElementNS(ns,"use");
  svg.setAttribute("class","public-icon");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");
  svg.setAttribute("viewBox","0 0 24 24");use.setAttribute("href","./tla-public-icons.svg#"+name);
  svg.append(use);return svg;
}
function el(tag,text,className){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(className)node.className=className;
  return node;
}
function button(label,action,glyph){
  const node=el("button",label,"public-tool");node.type="button";
  if(glyph)node.prepend(icon(glyph));node.addEventListener("click",action);return node;
}
const fold=value=>String(value??"").normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase("pt").trim();
const dayFormatter=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"});
const monthFormatter=new Intl.DateTimeFormat("pt-BR",{timeZone:"UTC",month:"long",year:"numeric"});
const longDate=new Intl.DateTimeFormat("pt-BR",{timeZone:"UTC",day:"numeric",month:"long",year:"numeric"});
function day(value){
  if(typeof value==="string"&&/^\d{4}-\d\d-\d\d$/.test(value))return value;
  const instant=new Date(value);
  return value!=null&&Number.isFinite(+instant)?dayFormatter.format(instant):"";
}
function canRegister(event){
  const openCount=event.open_free;
  return event.status==="open" && event.registration_enabled===true &&
    openCount!=null && Number(openCount)>0;
}
const views={grid:["Grelha","grid"],list:["Lista","list"],calendar:["Calendário","calendar-days"]};
const filters={all:"Todos",open:"Inscrições abertas",soon:"Em breve",wait:"Lista de espera"};
const viewKey="tla.events.public.view";
let view="grid",filter="all",items=[],makeCard,detailUrl,loaded=false;
let selected=day(new Date()),month=selected.slice(0,7),controller=null,unavailable=false;
const daysByEvent=new Map();
function readView(){try{return localStorage.getItem(viewKey);}catch{return null;}}
function visibleEvents(){
  const q=fold($("event-search").value),today=day(new Date());
  return items.filter(e=>fold(e.name).includes(q)).filter(e=>{
    if(filter==="open")return canRegister(e);
    if(filter==="wait")return e.status==="open"&&e.waitlist_enabled===true;
    if(filter==="soon")return e.status==="open"&&e.registration_enabled!==true&&day(e.event_date)>=today;
    return true;
  });
}
function dateFor(key){return new Date(key+"T12:00:00Z");}
function selectDay(key){
  selected=key;month=key.slice(0,7);render();
}
function moveMonth(offset){
  const d=dateFor(month+"-01");d.setUTCMonth(d.getUTCMonth()+offset);
  selectDay(d.toISOString().slice(0,10));
}
function drawCalendar(events){
  const root=$("event-calendar"),first=dateFor(month+"-01"),last=new Date(first);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  const title=el("h3",monthFormatter.format(first));
  const controls=el("div",undefined,"month-tools");
  for(const [label,action,glyph] of [["Mês anterior",()=>moveMonth(-1),"left"],["Mês atual",()=>selectDay(day(new Date()))],["Mês seguinte",()=>moveMonth(1),"right"]]){
    const b=button(label,action,glyph);
    if(glyph){b.setAttribute("aria-label",label);b.replaceChildren(icon(glyph));}
    controls.append(b);
  }
  const header=el("div",undefined,"calendar-heading");header.append(title,controls);
  const grid=el("div",undefined,"month-days");
  const dates=new Map();
  for(const event of events){
    const keys=new Set([day(event.event_date),...(daysByEvent.get(event.slug)||[])]);
    for(const key of keys)if(key){if(!dates.has(key))dates.set(key,[]);dates.get(key).push(event);}
  }
  for(const name of ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"])grid.append(el("span",name,"weekday"));
  for(let i=0;i<first.getUTCDay();i++)grid.append(el("span"));
  for(let i=1;i<=last.getUTCDate();i++){
    const key=month+"-"+String(i).padStart(2,"0"),num=dates.get(key)?.length||0;
    const b=button(String(i),()=>selectDay(key));b.dataset.day=key;
    b.setAttribute("aria-label",longDate.format(dateFor(key))+" · "+num+" evento(s)");
    b.setAttribute("aria-pressed",String(key===selected));
    if(num)b.classList.add("has-event");if(key===day(new Date()))b.setAttribute("aria-current","date");
    grid.append(b);
  }
  const result=el("div",undefined,"agenda-day");
  result.append(el("h3",longDate.format(dateFor(selected))));
  const schedule=dates.get(selected)||[];
  for(const event of schedule){
    const a=el("a",event.name,"agenda-event");a.href="./?slug="+encodeURIComponent(event.slug);a.append(icon("right"));result.append(a);
  }
  if(!schedule.length)result.append(el("p","Nenhum evento para este dia."));
  if(unavailable)result.append(el("small","Alguns horários dos grupos estão indisponíveis. Atualize os eventos para tentar novamente."));
  const focus=root.contains(document.activeElement)?(document.activeElement.dataset.day||document.activeElement.getAttribute("aria-label")||document.activeElement.textContent):null;
  root.replaceChildren(header,grid,result);
  if(focus){const target=[...root.querySelectorAll("button")].find(b=>[b.dataset.day,b.getAttribute("aria-label"),b.textContent].includes(focus));target?.focus({preventScroll:true});}
}
async function loadGroupDays(){
  if(view!=="calendar"||controller||!navigator.onLine)return;
  const queue=items.filter(e=>Number(e.rounds_count)>0&&!daysByEvent.has(e.slug));
  if(!queue.length)return;
  const task=new AbortController();controller=task;unavailable=false;
  async function worker(){
    while(queue.length&&!task.signal.aborted){
      const event=queue.shift(),url=new URL(detailUrl);url.searchParams.set("slug",event.slug);
      try{
        const r=await fetch(url,{cache:"no-store",credentials:"omit",signal:task.signal});
        if(!r.ok)throw Error("group dates");const detail=await r.json();
        if(!Array.isArray(detail.rounds)||task.signal.aborted)continue;
        daysByEvent.set(event.slug,[...new Set(detail.rounds.map(g=>day(g.start_time)).filter(Boolean))]);
      }catch{if(!task.signal.aborted)unavailable=true;}
    }
  }
  await Promise.all(Array.from({length:Math.min(3,queue.length)},worker));
  if(controller===task){controller=null;if(view==="calendar")drawCalendar(visibleEvents());}
}
function render(){
  const list=$("catalog-cards"),cal=$("event-calendar"),events=visibleEvents(),calendar=view==="calendar";
  $("catalog").dataset.view=view;
  list.hidden=calendar;cal.hidden=!calendar;
  for(const b of $("view-switch").children)b.setAttribute("aria-pressed",String(b.dataset.view===view));
  for(const b of $("event-filters").children)b.setAttribute("aria-pressed",String(b.dataset.filter===filter));
  $("clear-search").hidden=!$("event-search").value;
  $("catalog-result").textContent=loaded&&!events.length?(items.length?"Nenhum evento corresponde à pesquisa ou ao filtro.":"Ainda não existem próximos eventos públicos disponíveis."):"";
  list.replaceChildren();if(calendar){drawCalendar(events);}else{cal.replaceChildren();list.append(...events.map(makeCard));}
  const dock=$("mobile-agenda");dock.toggleAttribute("aria-current",calendar);
  if(calendar)dock.setAttribute("aria-current","page");
  $("mobile-home").toggleAttribute("aria-current",!calendar);
  if(!calendar)$("mobile-home").setAttribute("aria-current","page");
}
function setView(value,save=true){
  if(!Object.hasOwn(views,value))return;
  view=value;
  if(save){try{localStorage.setItem(viewKey,value);}catch{}}
  if(view!=="calendar"){controller?.abort();controller=null;}
  render();if(view==="calendar")void loadGroupDays();
}
function update(events){
  controller?.abort();controller=null;daysByEvent.clear();unavailable=false;
  items=events.filter(e=>typeof e?.slug==="string"&&e.slug&&e.archived_at==null&&!["draft","archived","deleted"].includes(e.status));
  loaded=true;
  render();if(view==="calendar")void loadGroupDays();
}
function connect(card,api){
  makeCard=card;detailUrl=api;
  if(new URLSearchParams(location.search).has("slug"))return;
  for(const [key,[label,glyph]] of Object.entries(views)){const b=button(label,()=>setView(key),glyph);b.dataset.view=key;$("view-switch").append(b);}
  for(const [key,label] of Object.entries(filters)){const b=button(label,()=>{filter=key;render();});b.dataset.filter=key;$("event-filters").append(b);}
  $("event-search").addEventListener("input",render);
  $("clear-search").append(icon("x"));$("clear-search").addEventListener("click",()=>{$("event-search").value="";render();$("event-search").focus();});
  $("mobile-agenda").addEventListener("click",e=>{e.preventDefault();setView("calendar");$("catalog").scrollIntoView();});
  $("mobile-home").addEventListener("click",e=>{e.preventDefault();setView("grid");window.scrollTo(0,0);});
  setView(location.hash==="#agenda"?"calendar":(Object.hasOwn(views,readView())?readView():"grid"),false);
}
window.TLAPublicCatalog=Object.freeze({icon,el,button,canRegister,connect,update,events:()=>items.slice()});
})();
