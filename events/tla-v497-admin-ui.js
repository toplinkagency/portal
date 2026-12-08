/* TLA Events V4.9.7 — semantic participant table and responsive card layout.
 * Pure DOM presentation: original RPCs, actions, dialogs and exports are preserved.
 */
(() => {
 "use strict";
 const node=(tag,cls,content)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(content!==undefined)el.textContent=content;
  return el;
 };
 const cell=(cls,label)=>{
  const el=node("div","v497-cell "+cls);
  el.setAttribute("role","cell");
  if(label)el.dataset.label=label;
  return el;
 };
 function decorateItem(item,registration){
  if(item.dataset.v497Decorated==="1")return;
  item.dataset.v497Decorated="1";
  item.classList.add("v497-participant-row");
  item.setAttribute("role","row");
  const name=item.querySelector(":scope > h4");
  const cat=item.querySelector(":scope > .v45-participant-category");
  item.dataset.v497EventFee=(registration.current_public_fee_coins!=null||
    registration.public_fee_coins_at_registration!=null)?"1":"0";
  const state=item.querySelector(":scope > .v45-status");
  const payment=item.querySelector(":scope > .v472-payment-control");
  const warning=[...item.querySelectorAll(":scope > p")].find(p=>p.textContent.includes("sinalizada"));
  const approval=item.querySelector(":scope > .actions");
  const tools=item.querySelector(":scope > .v471-participant-actions");
  const dialogs=[...item.querySelectorAll(":scope > dialog")];
  const person=cell("v497-person-cell","Participante");
  const id=node("span","v497-poppo-id","ID "+registration.poppo_id);
  if(name)person.append(name);
  person.append(id);
  const requirement=item.querySelector(":scope > .req-indicator");
  if(requirement)person.append(requirement);
  const category=cell("v497-category-cell","Categoria");
  if(cat)category.append(cat);
  const schedule=cell("v497-schedule-cell","Grupo / Horário");
  schedule.append(node("strong","", "Grupo "+registration.round_number));
  if(registration.round_start_time) {
   const stamp=window.TLA_V471_EXPORT?.formatTime(registration.round_start_time)||"";
   schedule.append(node("span","", " · "+stamp));
  }
  const position=cell("v497-position-cell","Posição");
  position.append(node("span","",String(registration.position)));
  const status=cell("v497-status-cell","Inscrição");
  const stateName={pending:"Pendente",confirmed:"Confirmada"};
  if(state)status.append(state);
  else status.append(node("span","v45-status",stateName[registration.status]||registration.status));
  if(warning)status.append(warning);
  if(approval){approval.classList.add("v497-approval");status.append(approval);}
  const paid=cell("v497-payment-cell","Pagamento");
  if(payment)paid.append(payment);
  else paid.append(node("span","v497-payment-empty","—"));
  const actions=cell("v497-operations-cell","Ações");
  if(tools)actions.append(tools);
  else{
    actions.hidden=true;
    item.classList.add("v419-no-actions");
  }
  item.replaceChildren(person,category,schedule,position,status,paid,actions,...dialogs);
 }
 function decorateTable(area){
  if(area.querySelector(":scope > .v497-participant-table"))return;
  const rows=[...area.querySelectorAll(":scope > article.v497-participant-row")];
  if(!rows.length)return;
  const table=node("div","v497-participant-table");
  table.setAttribute("role","table");
  table.setAttribute("aria-label","Participantes ativos do evento");
  const hasFees=rows.some(row=>row.dataset.v497EventFee==="1"||
    row.querySelector(".v472-payment-control"));
  table.classList.toggle("v497-has-fees",hasFees);
  const head=node("div","v497-participant-table-head");
  head.setAttribute("role","row");
  for(const label of ["Participante","Categoria","Grupo / Horário","Posição","Inscrição",
     ...(hasFees?["Pagamento"]:[]),"Ações"]){
    const header=node("span","",label);
    header.setAttribute("role","columnheader");
    head.append(header);
  }
  table.append(head);
  for(const row of rows){
    if(!hasFees)row.querySelector(".v497-payment-cell")?.remove();
    table.append(row);
  }
  area.append(table);
 }
 window.TLA_V497_PARTICIPANTS=Object.freeze({decorateItem,decorateTable});
})();
