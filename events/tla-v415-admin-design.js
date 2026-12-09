/* TLA Events V4.15 — single administrative SVG icon and accordion system.
 * Only presentation nodes are moved; authenticated permissions and APIs stay
 * with their original owners. No external runtime assets or dependencies.
 */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const NS="http://www.w3.org/2000/svg";
const I={
 "sliders":[["path",{d:"M3 6h18M3 18h18M8 3v6m8 6v6"}]],
 "chart":[["path",{d:"M3 21h18M6 17v-6m6 6V3m6 14V8"}]],
 "exchange":[["path",{d:"M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4"}]],
 "zap":[["path",{d:"M13 2 4 14h7l-1 8 10-13h-8z"}]],
 "image":[["rect",{x:3,y:3,width:18,height:18,rx:2}],["path",{d:"m3 17 6-6 4 4 3-3 5 5M15 8h.1"}]],
 "clipboard-check":[["rect",{x:4,y:4,width:16,height:18,rx:2}],["rect",{x:8,y:2,width:8,height:4,rx:1}],["path",{d:"m8 13 3 3 5-6"}]],
 "handshake":[["path",{d:"m2 12 4-7 4 1 4-2 4 2 4 6-3 3m-13-2 7 6q2 1 3-1m-6-5 6 5q2 0 2-2m-5-5 5 5q2 0 2-2l-6-6-3 2q-3 1-3-1l3-3M2 12l4 3"}]],
 "layers":[["path",{d:"m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"}]],
 "bell-off":[["path",{d:"M8.94 3.06A6 6 0 0 1 18 8c0 7 3 7 3 9H7M3 3l18 18M10 21h4"}]],
 "clock":[["circle",{cx:12,cy:12,r:10}],["path",{d:"M12 6v6l4 2"}]],
 "check-check":[["path",{d:"m18 6-7 7-4-4M22 10l-7 7-4-4M2 12l4 4"}]],
 "bell":[["path",{d:"M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"}],["path",{d:"M10 21h4"}]],
 "calendar-days":[["rect",{x:3,y:5,width:18,height:16,rx:2}],["path",{d:"M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"}]],
 "users-round":[["path",{d:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.13a4 4 0 0 1 0 7.75M22 21v-2a4 4 0 0 0-3-3.87"}],["circle",{cx:9,cy:7,r:4}]],
 "archive":[["rect",{x:3,y:4,width:18,height:4,rx:1}],["path",{d:"M5 8v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"}]],
 "palette":[["circle",{cx:13.5,cy:6.5,r:.5}],["circle",{cx:17.5,cy:10.5,r:.5}],["circle",{cx:8.5,cy:7.5,r:.5}],["circle",{cx:6.5,cy:12.5,r:.5}],["path",{d:"M12 22a10 10 0 1 1 10-10 4 4 0 0 1-4 4h-1.5a2.5 2.5 0 0 0-2.5 2.5A3.5 3.5 0 0 1 12 22Z"}]],
 "database":[["ellipse",{cx:12,cy:5,rx:9,ry:3}],["path",{d:"M3 5v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0"}]],
 "github":[["path",{d:"M9 19c-4.3 1.4-4.3-2.5-6-3m12 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"}]],
 "shield-check":[["path",{d:"M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"}],["path",{d:"m9 12 2 2 4-4"}]],
 "refresh-cw":[["path",{d:"M20 11a8 8 0 0 0-14.9-4M4 4v5h5M4 13a8 8 0 0 0 14.9 4M20 20v-5h-5"}]],
 "circle-user-round":[["circle",{cx:12,cy:12,r:10}],["circle",{cx:12,cy:10,r:4}],["path",{d:"M4.93 19.07a8 8 0 0 1 14.14 0"}]],
 "external-link":[["path",{d:"M15 3h6v6M10 14 21 3M21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6"}]],
 "chevron-down":[["path",{d:"m6 9 6 6 6-6"}]],
 "check-circle":[["circle",{cx:12,cy:12,r:10}],["path",{d:"m8 12 3 3 5-6"}]],
 "alert-circle":[["circle",{cx:12,cy:12,r:10}],["path",{d:"M12 8v4M12 16h.01"}]],
 "info":[["circle",{cx:12,cy:12,r:10}],["path",{d:"M12 11v5M12 8h.01"}]]
};
function icon(name,cls="tla-ds-icon"){
 const svg=document.createElementNS(NS,"svg");
 svg.setAttribute("class",cls);
 svg.setAttribute("viewBox","0 0 24 24");
 svg.setAttribute("width","19");
 svg.setAttribute("height","19");
 svg.setAttribute("fill","none");
 svg.setAttribute("stroke","currentColor");
 svg.setAttribute("stroke-width","1.8");
 svg.setAttribute("stroke-linecap","round");
 svg.setAttribute("stroke-linejoin","round");
 svg.setAttribute("aria-hidden","true");
 svg.setAttribute("focusable","false");
 for(const [tag,attrs] of I[name]||I.info){
   const el=document.createElementNS(NS,tag);
   for(const [attr,value] of Object.entries(attrs))el.setAttribute(attr,String(value));
   svg.append(el);
 }
 return svg;
}
// Event modules retain their forms, listeners and authorization checks.
function eventSection(panel,symbol,label,badge=null){
 const head=panel.querySelector(":scope > summary");
 const title=head.querySelector(".v491-overview-summary-title")||document.createElement("span");
 title.classList.add("event-section-title");
 title.textContent=label;
 const legacyToggle=head.querySelector(".v491-overview-summary-toggle");
 const parts=[icon(symbol),title];
 if(badge){badge.classList.add("event-section-state");parts.push(badge);}
 if(legacyToggle)parts.push(legacyToggle);
 parts.push(icon("chevron-down","tla-ds-chevron"));
 head.replaceChildren(...parts);
 panel.classList.add("event-section");
 if(panel.children.length===2 && head.nextElementSibling){
   const region=head.nextElementSibling;
   if(!region.id)region.id="event-panel-"+crypto.randomUUID();
   head.setAttribute("aria-controls",region.id);
 }
 head.setAttribute("aria-expanded",String(panel.open));
 panel.addEventListener("toggle",()=>head.setAttribute("aria-expanded",String(panel.open)));
}
function areaHeading(key,label){
 const h=document.createElement("h4");
 h.className="event-area-heading";h.dataset.eventArea=key;h.textContent=label;return h;
}
function metric(symbol,text){
 const row=document.createElement("span"), value=document.createElement("span");
 value.textContent=text;
 if(symbol)row.append(icon(symbol));else{const dot=document.createElement("i");dot.className="event-state-dot";row.append(dot);}
 row.append(value);return row;
}
window.TLAEventManagement=Object.freeze({section:eventSection,areaHeading,metric});
const SECTIONS=[
 {id:"v496-notifications-panel",title:"Notificações",icon:"bell",area:"operational"},
 {id:"events-section",title:"Gestão de eventos",icon:"calendar-days",area:"operational"},
 {id:"accounts-panel",title:"Gestão de administradores",icon:"users-round",area:"operational"},
 {id:"archive-section",title:"Arquivo",icon:"archive",area:"operational"},
 {selector:".v492-design-panel",title:"Aparência do portal",icon:"palette",area:"personalization"},
 {id:"v410-capacity-panel",title:"Capacidade Supabase",icon:"database",area:"infrastructure"},
 {id:"v416-github-panel",title:"Capacidade GitHub",icon:"github",area:"infrastructure"},
 {id:"v411-recovery-panel",title:"Backup e recuperação",icon:"shield-check",area:"infrastructure"},
 {id:"version-history-panel",title:"Histórico de versões",icon:"clock",area:"infrastructure"}
];
const areas=[
 ["operational","Gestão operacional"],
 ["personalization","Personalização"],
 ["infrastructure","Sistema e infraestrutura"]
];
let pending=false, rootObserver=null;
function panel(entry){
 return entry.id?$(entry.id):document.querySelector("#admin-panel "+entry.selector);
}
function makeArea(key,label){
 const section=document.createElement("section");
 section.className="tla-ds-area";
 section.dataset.area=key;
 section.setAttribute("aria-label",label);
 const heading=document.createElement("h2");
 heading.className="tla-ds-area-heading";
 heading.textContent=label;
 section.append(heading);
 return section;
}
function countTarget(summary){
 return summary.querySelector("#v496-notifications-badge, #archive-count, #tla-ds-admin-count");
}
function decorate(entry,node){
 const sum=node.querySelector(":scope > summary");
 if(!sum)return;
 if(sum.dataset.tlaDsReady==="true")return;
 // Existing IDs are moved, never cloned, so JS notification/capacity updates
 // continue to own the exact same elements.
 const stats=[...sum.querySelectorAll("#v496-notifications-badge, #v496-notifications-zero, #archive-count, #v410-capacity-summary-state, #v416-github-summary, #v411-recovery-state, #history-version")];
 let heading;
 if(entry.id==="events-section"){
   const previous=sum.textContent?.match(/\((\d+)\)/);
   heading=entry.title+(previous?" ("+previous[1]+")":"");
 }else heading=entry.title;
 const label=document.createElement("span");
 label.className="tla-ds-title";
 label.textContent=heading;
 const chevron=icon("chevron-down","tla-ds-chevron");
 node.classList.add("tla-ds-accordion");
 sum.classList.add("tla-ds-summary");
 sum.dataset.tlaDsReady="true";
 const elements=[icon(entry.icon),label];
 if(entry.id==="accounts-panel"){
   const count=document.createElement("span");
   count.id="tla-ds-admin-count";
   count.className="tla-ds-count";
   count.hidden=true;
   elements.push(count);
 }
 for(const stat of stats){
   stat.classList.add("tla-ds-state");
   elements.push(stat);
 }
 elements.push(chevron);
 sum.replaceChildren(...elements);
 const detail=sum.nextElementSibling;
 if(detail){
   if(!detail.id)detail.id="tla-ds-contents-"+(entry.id||"appearance");
   sum.setAttribute("aria-controls",detail.id);
 }
 sum.setAttribute("aria-expanded",String(node.open));
 node.addEventListener("toggle",()=>{
   sum.setAttribute("aria-expanded",String(node.open));
 });
}
function updateHeadIcons(){
 const trigger=$("admin-profile-trigger");
 if(trigger && !trigger.querySelector(".tla-ds-icon")){
   trigger.replaceChildren(icon("circle-user-round"),
     document.createTextNode("Definições de conta"));
 }
 const updates=$("tla-update-check");
 if(updates && !updates.querySelector(".tla-ds-icon")){
   updates.replaceChildren(icon("refresh-cw"),document.createTextNode("Atualizações"));
 }
 const publicLink=document.querySelector("body.admin-page>header .v47-topnav>a[href='./']");
 if(publicLink&&!publicLink.querySelector(".tla-ds-icon")){
   publicLink.prepend(icon("external-link"));
 }
 const menu=$("admin-profile-menu");
 const box=menu?.querySelector(".v47-profile-dropdown");
 if(box&&!box.querySelector("#tla-ds-mobile-tools")){
   const mobile=document.createElement("div");
   mobile.id="tla-ds-mobile-tools";
   const check=document.createElement("button");
   check.type="button";
   check.className="secondary";
   check.append(icon("refresh-cw"),document.createTextNode("Verificar atualizações"));
   check.addEventListener("click",()=>{
     menu.open=false;
     $("tla-update-check")?.click();
   });
   const link=document.createElement("a");
   link.href="./";
   link.append(icon("external-link"),document.createTextNode("Portal público"));
   mobile.append(check,link);
   const logout=$("logout-button");
   box.insertBefore(mobile,logout);
 }
 const brand=document.querySelector("body.admin-page>header .tla-wordmark");
 if(brand)brand.textContent="TLA EVENTS · ADMIN";
}
function decorateSecondary(){
 for(const selector of [
   "#create-admin-details","#own-account-details",
   "#v411-recovery-panel .v411-restore",
   "#v411-recovery-panel .v415-backup-help"
 ]){
   const details=document.querySelector(selector);
   const summary=details?.querySelector(":scope > summary");
   if(!summary||summary.dataset.tlaDsSecondary==="true")continue;
   const title=document.createElement("span");
   title.textContent=(summary.textContent||"").replace(/^\+\s*/,"").trim();
   const arrow=icon("chevron-down","tla-ds-chevron");
   summary.replaceChildren(title,arrow);
   summary.classList.add("tla-ds-sub-summary");
   details.classList.add("tla-ds-subaccordion");
   summary.dataset.tlaDsSecondary="true";
   const body=summary.nextElementSibling;
   if(body){
     if(!body.id)body.id="tla-ds-sub-body-"+(details.id||selector.replace(/[^a-z]+/gi,"-"));
     summary.setAttribute("aria-controls",body.id);
   }
   summary.setAttribute("aria-expanded",String(details.open));
   details.addEventListener("toggle",()=>{
     summary.setAttribute("aria-expanded",String(details.open));
   });
 }
}
function syncAreas(){
 const root=$("admin-panel");
 if(!root)return;
 let holder=$("tla-ds-sections");
 if(!holder){
   holder=document.createElement("div");
   holder.id="tla-ds-sections";
   for(const [key,label] of areas)holder.append(makeArea(key,label));
   const overview=$("v5-overview");
   if(overview)overview.after(holder);else root.prepend(holder);
 }
 for(const entry of SECTIONS){
   const node=panel(entry);
   if(!node)continue;
   const dest=holder.querySelector('[data-area="'+entry.area+'"]');
   if(node.parentElement!==dest)dest.append(node);
   decorate(entry,node);
 }
 for(const area of holder.children){
   if(!area.classList.contains("tla-ds-area"))continue;
   const panes=[...area.children].filter(e=>e.tagName==="DETAILS");
   const shouldHide=!panes.some(e=>!e.hidden);
   // Do not write an unchanged observed attribute: otherwise the
   // MutationObserver would reschedule itself indefinitely.
   if(area.hidden!==shouldHide)area.hidden=shouldHide;
 }
 const accounts=$("accounts-list");
 const loadedCount=accounts?.querySelectorAll(":scope > .event-card[data-account-id]").length||0;
 if(loadedCount>0){
   const counter=$("tla-ds-admin-count");
   if(counter?.textContent!=="("+loadedCount+")")adminCount(loadedCount);
 }
 decorateSecondary();
 updateHeadIcons();
}
function schedule(){
 if(pending)return;
 pending=true;
 queueMicrotask(()=>{pending=false;syncAreas();});
}
function adminCount(number){
 const target=$("tla-ds-admin-count");
 if(!target||!Number.isInteger(number)||number<0)return;
 target.hidden=false;
 target.textContent="("+number+")";
}
function init(){
 const root=$("admin-panel");
 if(!root)return;
 syncAreas();
 rootObserver=new MutationObserver(records=>{
   if(records.some(r=>r.type==="childList"||r.attributeName==="hidden"))schedule();
 });
 rootObserver.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden"]});
 const trigger=$("admin-profile-trigger");
 if(trigger)new MutationObserver(()=>{
   if(!trigger.querySelector(".tla-ds-icon"))schedule();
 }).observe(trigger,{childList:true});
 window.TLA_V415_ADMIN_DESIGN=Object.freeze({
   counts:Object.freeze({accounts:adminCount}),
   icon,
   refresh:schedule
 });
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
})();
