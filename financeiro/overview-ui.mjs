import {foldPanel,foldFilters,bindDisclosure,openSection} from './layout-ui.mjs';

import {fixed,display,decimal,incomeRows,report} from './report-domain.mjs';
import {dateLabel,addDays,original,payableBalance,payableUsd} from './expense-domain.mjs';
const dateKey=(month,day)=>month+'-'+String(day).padStart(2,'0');
const daysIn=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).getUTCDate();
export function overviewRows(workbench,history,month,filters={},basis='payment'){
 const byId=new Map((history.expenses||[]).map(e=>[e.id,e]));const eventIds=new Map(),eventNames=new Map();for(const ev of workbench.financialEvents||[])for(const id of ev.presentationIds||[]){eventIds.set(id,ev.id);eventNames.set(id,ev.name)}for(const e of workbench.expenses||[])byId.set(e.id,e);
 const rows=[];for(const e of byId.values()){
  if(filters.beneficiary&&e.beneficiaryId!==filters.beneficiary||filters.category&&e.categoryId!==filters.category||filters.event&&eventIds.get(e.id)!==filters.event)continue;
  const planned=e.workState==='pending',remaining=payableUsd(e),open=fixed(remaining)>0n,obligationDate=basis==='activity'?e.activityDate:e.scheduledPaymentDate||e.dueDate;
  if(((planned&&remaining==null)||open)&&obligationDate?.startsWith(month)&&(!filters.method||e.methodId===filters.method))rows.push({id:e.id,expense:e,name:e.beneficiaryName,eventName:eventNames.get(e.id),date:obligationDate,activityDate:e.activityDate,dueDate:e.dueDate,kind:planned?'forecast':'due',currency:e.currency,originalAmount:payableBalance(e),value:remaining==null?null:fixed(remaining)});
  for(const p of e.payments||[]){const paidDate=basis==='activity'?e.activityDate:p.paidDate;if(!p.reversal&&paidDate?.startsWith(month)&&(!filters.method||p.methodId===filters.method))rows.push({id:p.id,expense:e,name:e.beneficiaryName,eventName:eventNames.get(e.id),date:paidDate,activityDate:e.activityDate,dueDate:e.dueDate,paymentDate:p.paidDate,kind:'paid',currency:p.currency,originalAmount:p.amount,value:fixed(p.usd)})}
 }
 return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'pt-BR'));
}
const sum=items=>items.reduce((a,r)=>a+(r.value??0n),0n);
const matches=(actual,expected)=>!expected||actual===expected;
// Prize obligations are independent of remuneration and direct sponsor delivery.
export function prizeRows(state,month,filters={},basis='payment'){
 if(filters.category)return [];
 const rows=[];
 for(const event of state.financialEvents||[]){
  if(!matches(event.id,filters.event))continue;
  for(const a of event.allocations||[]){
   if(!a.payDueDate||a.tlaTargetUsd==null||!matches(a.payBeneficiaryId,filters.beneficiary)||!matches(a.payMethodId,filters.method))continue;
   const delivered=(event.movements||[]).filter(m=>m.allocationId===a.id&&m.kind==='delivered'&&!m.reversal).reduce((n,m)=>n+fixed(m.allocatedUsd),0n);
   const balance=fixed(a.tlaTargetUsd)-delivered;
   const date=basis==='activity'?event.activityDate:a.payDueDate;
   if(balance>0n&&date?.startsWith(month))rows.push({id:'prize:'+a.id,eventId:event.id,name:a.winner,eventName:event.name,date,activityDate:event.activityDate,dueDate:a.payDueDate,kind:'due',currency:'USD',originalAmount:decimal(balance),value:balance});
  }
 }
 return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'pt-BR'));
}
export function annualOpenRows(rows,year){
 return Array.from({length:12},(_,i)=>{const month=year+'-'+String(i+1).padStart(2,'0'),items=rows.filter(r=>r.kind!=='paid'&&r.date.startsWith(month));return {month,due:sum(items.filter(r=>r.kind==='due')),forecast:sum(items.filter(r=>r.kind==='forecast')),unknown:items.filter(r=>r.value===null).length}});
}
function denominationTotals(rows){const values=new Map();for(const r of rows){if(!r.currency||r.originalAmount==null)continue;values.set(r.currency,(values.get(r.currency)||0n)+fixed(r.originalAmount))}return [...values.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([currency,value])=>original(decimal(value),currency)).join(' · ')||'—'}
const status={paid:'Pago',due:'Devido',forecast:'Previsto'};
const calendarLabels={paid:'Pago',due:'Devido',overdue:'Em atraso',forecast:'Previsto',received:'Recebido',receivable:'A receber',receivable_overdue:'Receita em atraso',settled:'Liquidado',mixed:'Misto',empty:'Sem lançamentos'};
const calendarKinds=['paid','due','overdue','forecast','received','receivable','receivable_overdue'];
export function calendarEntryLabel(row){return {name:String(row.name||'').trim(),reference:String(row.eventName||row.income?.purpose||row.expense?.eventReference||row.expense?.purpose||'').trim()}}
export function calendarKind(row,today){return row.kind==='due'&&(row.dueDate||row.date)<today?'overdue':row.kind==='receivable'&&(row.dueDate||row.date)<today?'receivable_overdue':row.kind}
export function calendarSummary(items,today){
 const kinds=[...new Set(items.map(r=>calendarKind(r,today)))];
 const kind=kinds.length===0?'empty':kinds.length===1?kinds[0]:kinds.every(k=>k==='paid'||k==='received')?'settled':'mixed';
 const urgent=kinds.includes('overdue')||kinds.includes('receivable_overdue')?'overdue':kinds.includes('due')?'due':null;
 return {kind,kinds,count:items.length,total:sum(items),unknown:items.filter(r=>r.value===null).length,urgent};
}
export function calendarWeekStart(day){return addDays(day,-((new Date(day+'T00:00:00Z').getUTCDay()+6)%7))}
export function calendarWeekMonths(day){const first=calendarWeekStart(day);return [...new Set([first.slice(0,7),addDays(first,6).slice(0,7)])]}
const monthName=m=>new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T00:00:00Z'));
const shiftMonth=(m,n)=>{const d=new Date(m+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,7)};
const amountLabel=items=>{if(items.some(r=>r.direction==='income')){const i=items.filter(r=>r.direction==='income'),o=items.filter(r=>r.direction!=='income');return '+'+display(sum(i))+(o.length?' / −'+display(sum(o))+(o.some(r=>r.value===null)?' + ?':''):'')}const unknown=items.filter(r=>r.value===null).length,known=items.length-unknown;return unknown?(known?display(sum(items))+' + ?':'A definir'):display(sum(items))};
// Compact mobile display only. Full exact USD values remain in the accessible label and details.
export function calendarCompactAmount(items){
 if(items.some(r=>r.direction==='income')&&items.some(r=>r.direction!=='income'))return '±';const prefix=items.some(r=>r.direction==='income')?'+':'';
 const unknown=items.some(r=>r.value===null),known=items.some(r=>r.value!==null);
 if(!known)return '?';
 const value=Number(decimal(sum(items))),abs=Math.abs(value);
 const unit=abs>=1e12?[1e12,'T']:abs>=1e9?[1e9,'B']:abs>=1e6?[1e6,'M']:abs>=1000?[1000,'k']:[1,''];
 const digits=unit[0]>1?1:abs>=100?0:2;
 const text=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:digits,useGrouping:false}).format(value/unit[0])+unit[1];
 return prefix+text+(unknown?'+?':'');
}

export function overviewUi({api,el,button,getState,denied,openExpense,openPlanning,openEvent,expenseCard,incomeCard,openIncome}){
 const preferenceKey='tla-finance-calendar-basis';let basis='activity';try{if(localStorage.getItem(preferenceKey)==='payment')basis='payment'}catch{/* storage unavailable */}
 let month='',filter={},cache=null,ticket=0,mode='month',selected='',failed=false,filtersOpen=false,dashboardFiltersOpen=false;
 function reset(){month='';filter={};cache=null;ticket++;mode='month';selected='';failed=false;filtersOpen=false;dashboardFiltersOpen=false}
 function render(root,view,rerender){
  const s=getState();if(!month)month=s.today.slice(0,7);const isCalendar=view==='calendar';if(isCalendar&&(!selected||!selected.startsWith(month)))selected=s.today.startsWith(month)?s.today:dateKey(month,1);const head=el('div',undefined,'panel-head');head.append(el('h2',view==='calendar'?'Calendário financeiro':'Dashboard financeiro'),button('Novo lançamento',()=>openPlanning({month}),'primary'));root.append(head);
  const controls=el('div',undefined,'expense-filters'),wrapper=el('details',undefined,'panel finance-calendar-filters');wrapper.open=isCalendar?filtersOpen:dashboardFiltersOpen;const active=Object.values(filter).filter(Boolean).length;wrapper.append(el('summary','Filtros'+(active?' · '+active+' ativos':'')+(!isCalendar?' · '+month.slice(5)+'/'+month.slice(0,4):'')),controls);wrapper.addEventListener('toggle',()=>{if(wrapper.isConnected){if(isCalendar)filtersOpen=wrapper.open;else dashboardFiltersOpen=wrapper.open}});root.append(bindDisclosure(wrapper,'overview-filters','filter',wrapper.open));
  const add=(label,value,opts,onChange,type='text')=>{const l=el('label',label),n=el(opts?'select':'input');n.setAttribute('aria-label',label);if(opts){for(const [v,t] of opts){const o=el('option',t);o.value=v;n.append(o)}}else n.type=type;n.value=value||'';n.addEventListener('change',()=>{if(isCalendar)filtersOpen=true;else dashboardFiltersOpen=true;onChange(n.value)});l.append(n);controls.append(l)};
  if(!isCalendar)add('Mês',month,null,v=>{if(v){month=v;selected='';cache=null;failed=false;rerender()}},'month');
  for(const [key,label,items] of [['beneficiary','Beneficiário',s.beneficiaries],['category','Categoria',s.categories],['method','Método',s.methods],['event','Evento',s.financialEvents||[]]])add(label,filter[key],[['','Todos'],...items.map(x=>[x.id,x.name])],v=>{filter[key]=v;rerender()});
  if(isCalendar){add('Movimento',filter.direction,[['','Todos'],['income','Entradas'],['expense','Saídas']],v=>{filter.direction=v;rerender()});add('Parceiro financeiro',filter.partner,[['','Todos'],...(s.financialPartners||[]).map(x=>[x.id,x.name])],v=>{filter.partner=v;rerender()})}else{delete filter.direction;delete filter.partner;if(['received','receivable'].includes(filter.kind))delete filter.kind}
  add('Estado',filter.kind,[['','Todos'],['paid','Pago'],['due','Devido'],['forecast','Previsto'],...(isCalendar?[['received','Recebido'],['receivable','A receber']]:[])],v=>{filter.kind=v;rerender()});
  controls.append(button('Limpar filtros',()=>{filter={};rerender()}));const body=el('div',undefined,'finance-overview');root.append(body);
  const months=isCalendar&&mode==='week'?calendarWeekMonths(selected):[month];const key=months.join(',')+'|'+(s.revision||'')+'|'+s.today;
  if(!cache||cache.key!==key){body.append(el('p',failed?'Não foi possível carregar o período.':'Carregando visão financeira…','muted'));if(failed){body.append(button('Tentar novamente',()=>{failed=false;rerender()}));return}const id=++ticket;void Promise.all(months.map(m=>api.report(m))).then(data=>{if(id!==ticket||!body.isConnected||getState()!==s)return;cache={key,data};rerender()}).catch(e=>{if(id!==ticket||!body.isConnected||denied(e))return;failed=true;rerender()});return}
  const rowBasis=isCalendar?basis:'payment';const incoming=months.flatMap((m,i)=>incomeRows(s,cache.data[i],m,filter,rowBasis)).filter(r=>!isCalendar||!filter.kind||r.kind===filter.kind);const all=months.flatMap((m,i)=>overviewRows(s,cache.data[i],m,filter,rowBasis)),rows=all.filter(r=>!filter.kind||r.kind===filter.kind),prizes=months.flatMap(m=>prizeRows(s,m,filter,rowBasis)).filter(r=>!filter.kind||r.kind===filter.kind);
  if(!isCalendar)body.append(el('p','Remunerações · vencimentos previstos e devidos; caixa pela data do pagamento efetivo. Prêmios com responsabilidade TLA atribuída são exibidos separadamente, sem duplicar apresentações.','muted'));
  if(view==='overview'){
   const kpis=el('div',undefined,'expense-stats metrics');for(const [kind,label] of [['forecast','Compromissos previstos'],['due','Saldo devido'],['paid','Pago no período']]){const n=el('section',undefined,'panel');n.dataset.metric=kind==='forecast'?'planned':kind;n.append(el('small',label),el('strong',display(sum(rows.filter(r=>r.kind===kind)))));kpis.append(n)}const unknown=el('section',undefined,'panel');unknown.append(el('small','Valores por definir'),el('strong',String(rows.filter(r=>r.value===null).length)));kpis.append(unknown);body.append(kpis);
   const flowRows=all,inflow=sum(incoming.filter(r=>r.kind==='received')),inOpen=sum(incoming.filter(r=>r.kind==='receivable')),outActual=sum(flowRows.filter(r=>r.kind==='paid'))+report(cache.data[0],{month,beneficiary:filter.beneficiary,category:filter.category,method:filter.method,event:filter.event}).totals.sent,outOpen=sum(flowRows.filter(r=>r.kind!=='paid'))+sum(prizeRows(s,month,filter)),net=inflow-outActual;const flow=el('section',undefined,'panel');flow.append(el('h3','Fluxo de caixa · '+month.slice(5)+'/'+month.slice(0,4)));const flowGrid=el('div',undefined,'expense-stats');for(const [label,amount] of [['Entradas recebidas',inflow],['Entradas a receber',inOpen],['Saídas pagas',outActual],['Saídas em aberto',outOpen],['Saldo líquido realizado',net],['Saldo projetado',net+inOpen-outOpen]]){const c=el('div',undefined,'panel');c.append(el('small',label),el('strong',display(amount)));flowGrid.append(c)}flow.append(flowGrid,el('p','Saldo projetado = realizado + entradas em aberto − saídas em aberto no período. Valores por definir não são incluídos. Não representa o saldo bancário.','muted'));body.append(foldPanel(flow,'cash-flow','chart',{initialOpen:true}));
   const originals=el('details',undefined,'panel');originals.append(el('summary','Valores nas moedas originais'));for(const [kind,label] of [['forecast','Previsto'],['due','Devido'],['paid','Pago']])originals.append(el('p',label+': '+denominationTotals(rows.filter(r=>r.kind===kind)),'muted'));originals.append(el('p','Moedas diferentes não são somadas entre si. O equivalente USD usa a taxa guardada em cada lançamento.','muted'));body.append(bindDisclosure(originals,'original-currencies','wallet'));
   const globalRows=overviewRows(s,{expenses:[]},'',filter).filter(r=>r.kind!=='paid'&&(!filter.kind||r.kind===filter.kind));
   const horizon=addDays(s.today,6),global=el('section',undefined,'panel');global.append(el('h3','Compromissos em aberto · todos os meses'));
   const metrics=el('div',undefined,'expense-stats metrics');
   for(const [label,items] of [['Vencidos (saldo devido)',globalRows.filter(r=>r.kind==='due'&&r.date<s.today)],['Próximos 7 dias',globalRows.filter(r=>r.date>=s.today&&r.date<=horizon)],['Previsão em aberto',globalRows.filter(r=>r.kind==='forecast')],['Saldo devido total',globalRows.filter(r=>r.kind==='due')]]){const card=el('section',undefined,'panel');card.append(el('small',label),el('strong',display(sum(items))+(items.some(r=>r.value===null)?' + ?':'')));metrics.append(card)}
   global.append(metrics,el('p','A previsão não avaliada não representa dívida confirmada. Os indicadores podem sobrepor-se; não devem ser somados.','muted'));body.append(foldPanel(global,'open-commitments','wallet'));
   const prizeGlobal=prizeRows(s,'',filter).filter(r=>!filter.kind||r.kind===filter.kind);
   const prizePanel=el('section',undefined,'panel');prizePanel.append(el('h3','Prêmios · compromissos TLA atribuídos'),el('p','Neste mês: '+display(sum(prizes))+' · Todos os vencimentos: '+display(sum(prizeGlobal)),'muted'),el('p','Não inclui compromissos de entrega direta dos patrocinadores nem orçamento ainda não distribuído.','muted'));
   for(const r of prizes){const item=el('div',undefined,'item');item.append(el('strong',r.eventName+' · '+r.name),el('small',dateLabel(r.date)+' · '+display(r.value)),button('Ver evento',()=>openEvent(r.eventId)));prizePanel.append(item)}if(!prizes.length)prizePanel.append(el('p','Nenhum prêmio com vencimento neste período.','muted'));body.append(foldPanel(prizePanel,'prizes','trophy'));
   const annual=el('details',undefined,'panel');annual.append(el('summary','Previsão anual · '+month.slice(0,4)),el('p','Somente obrigações em aberto e salários ainda previstos, não inclui pagamentos realizados.','muted'));
   const as=el('div',undefined,'finance-table-scroll'),at=el('table'),ah=el('tr');for(const h of ['Mês','Previsto','Devido','Prêmios TLA','Sem valor'])ah.append(el('th',h));at.append(ah);
   for(const a of annualOpenRows(globalRows,month.slice(0,4))){const tr=el('tr'),td=el('td');td.append(button(a.month.slice(5)+'/'+a.month.slice(0,4),()=>{month=a.month;selected='';cache=null;failed=false;rerender()}));tr.append(td,el('td',display(a.forecast)),el('td',display(a.due)),el('td',display(sum(prizeGlobal.filter(r=>r.date.startsWith(a.month))))),el('td',String(a.unknown)));at.append(tr)}as.append(at);annual.append(as);body.append(bindDisclosure(annual,'annual','calendar'));
   const weeks=Array.from({length:Math.ceil(daysIn(month)/7)},(_,i)=>({from:i*7+1,to:Math.min((i+1)*7,daysIn(month))})),bucket=(r,w)=>+r.date.slice(8)>=w.from&&+r.date.slice(8)<=w.to;
   const chart=el('section',undefined,'panel finance-week-chart');chart.append(el('h3','Previsão e caixa por período'));const top=weeks.reduce((a,w)=>{const b=sum(rows.filter(r=>bucket(r,w)));return a>b?a:b},1n);
   for(const w of weeks){const line=el('div',undefined,'finance-chart-row');line.append(el('small',String(w.from).padStart(2,'0')+'–'+String(w.to).padStart(2,'0')));const bar=el('div',undefined,'finance-chart-track');for(const kind of ['paid','due','forecast']){const amount=sum(rows.filter(r=>bucket(r,w)&&r.kind===kind));const part=el('span',undefined,'finance-bar '+kind);part.style.width=Number(amount*10000n/top)/100+'%';part.title=status[kind]+': '+display(amount);bar.append(part)}line.append(bar,el('small',display(sum(rows.filter(r=>bucket(r,w))))));chart.append(line)}chart.append(el('p','Verde: pago · âmbar: devido · roxo: previsto','muted'));body.append(foldPanel(chart,'weekly-chart','chart'));
   const matrix=el('section',undefined,'panel');matrix.append(el('h3','Matriz financeira por beneficiário'));const scroll=el('div',undefined,'finance-table-scroll'),table=el('table');scroll.append(table);matrix.append(scroll);const tr=el('tr');for(const title of ['Beneficiário',...weeks.map(w=>w.from+'–'+w.to),'Total'])tr.append(el('th',title));table.append(tr);
   const grouped=new Map();for(const r of rows){const id=r.expense.beneficiaryId;if(!grouped.has(id))grouped.set(id,{name:r.name,rows:[]});grouped.get(id).rows.push(r)}
   const details=el('section',undefined,'panel');details.append(el('h3','Detalhes da matriz'),el('p','Selecione uma célula para consultar os lançamentos.','muted'));
   const append=(name,items)=>{const tr=el('tr');tr.append(el('th',name));for(const w of weeks){const itemsHere=items.filter(r=>bucket(r,w));const td=el('td');if(itemsHere.length){const b=button(display(sum(itemsHere))+(itemsHere.some(r=>r.value===null)?' + ?':''),()=>{drawDetails(details,itemsHere);openSection(details)});const kinds=new Set(itemsHere.map(r=>r.kind));b.classList.add('finance-cell',kinds.size===1?[...kinds][0]:'mixed');b.title=Array.from(kinds).map(k=>status[k]).join(' / ');td.append(b)}else td.textContent='—';tr.append(td)}tr.append(el('td',display(sum(items))+(items.some(r=>r.value===null)?' + ?':'')));table.append(tr)};
   for(const g of [...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')))append(g.name,g.rows);append('Total',rows);body.append(foldPanel(matrix,'beneficiary-matrix','chart'),foldPanel(details,'matrix-details','receipt'));return
  }
  const first=mode==='week'?calendarWeekStart(selected):dateKey(month,1),last=addDays(first,mode==='week'?6:daysIn(month)-1);
  const calendarRows=[...(filter.direction==='income'||filter.partner?[]:[...rows,...prizes]),...(filter.direction==='expense'?[]:incoming)].filter(r=>r.date>=first&&r.date<=last).sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'pt-BR'));
  const byDay=new Map();for(const r of calendarRows){if(!byDay.has(r.date))byDay.set(r.date,[]);byDay.get(r.date).push(r)}
  const metrics=el('section',undefined,'finance-calendar-kpis');metrics.setAttribute('aria-label','Resumo financeiro do período');
  for(const kind of ['paid','received','due','overdue','forecast','receivable','receivable_overdue']){
   const items=calendarRows.filter(r=>calendarKind(r,s.today)===kind),card=el('div',undefined,'finance-calendar-kpi '+kind);
   const label=el('span',calendarLabels[kind],'finance-calendar-kpi-title');
   card.append(label,el('strong',amountLabel(items)),el('small',items.length+' registro(s)'));metrics.append(card);
  }
  const daysCard=el('div',undefined,'finance-calendar-kpi neutral');daysCard.append(el('span','Dias com movimento','finance-calendar-kpi-title'),el('strong',String(byDay.size)),el('small',calendarRows.length+' registro(s)'));metrics.append(daysCard);body.append(metrics);
  const cal=el('section',undefined,'panel finance-calendar-panel');body.append(cal);
  const basisControls=el('div',undefined,'finance-calendar-basis');basisControls.setAttribute('role','group');basisControls.setAttribute('aria-label','Data de referência do calendário');
  for(const [key,label] of [['activity','Atividades'],['payment','Pagamentos']]){const b=button(label,()=>{basis=key;try{localStorage.setItem(preferenceKey,key)}catch{/* storage unavailable */}rerender()});b.setAttribute('aria-pressed',String(basis===key));basisControls.append(b)}cal.append(basisControls);
  cal.append(el('p',basis==='activity'?'Atividades pela data em que acontecem. Os atrasos continuam a considerar o vencimento.':'Compromissos pelo vencimento e pagamentos pela data efetiva.','finance-calendar-note'));
  const toolbar=el('div',undefined,'finance-calendar-toolbar'),modes=el('div',undefined,'finance-calendar-modes');modes.setAttribute('role','group');modes.setAttribute('aria-label','Visualização do calendário');
  for(const [key,label] of [['month','Mensal'],['week','Semanal'],['list','Lista']]){const b=button(label,()=>{mode=key;failed=false;rerender()},'finance-mode');b.setAttribute('aria-pressed',String(mode===key));modes.append(b)}
  const navigation=el('div',undefined,'finance-calendar-navigation');const changePeriod=n=>{if(mode==='week'){selected=addDays(selected,n*7);month=selected.slice(0,7)}else{month=shiftMonth(month,n);selected=dateKey(month,1)}failed=false;rerender()};
  const previous=el('button','‹','finance-period-arrow'),next=el('button','›','finance-period-arrow');for(const [b,n,label] of [[previous,-1,mode==='week'?'Semana anterior':'Mês anterior'],[next,1,mode==='week'?'Próxima semana':'Próximo mês']]){b.type='button';b.setAttribute('aria-label',label);b.addEventListener('click',()=>changePeriod(n))}
  const period=el('h3',mode==='week'?dateLabel(first)+' – '+dateLabel(last):monthName(month),'finance-calendar-period');navigation.append(previous,period,next);
  const todayButton=button('Hoje',()=>{selected=s.today;month=s.today.slice(0,7);failed=false;rerender()},'finance-today-button');
  toolbar.append(modes,navigation,todayButton);cal.append(toolbar);
  const jump=el('div',undefined,'finance-calendar-jump');const ml=el('label','Mês'),ms=el('select');ms.setAttribute('aria-label','Mês');for(let i=1;i<=12;i++){const m=String(i).padStart(2,'0'),o=el('option',new Intl.DateTimeFormat('pt-BR',{month:'long',timeZone:'UTC'}).format(new Date('2026-'+m+'-01T00:00:00Z')));o.value=m;ms.append(o)}ms.value=month.slice(5);ml.append(ms);
  const yl=el('label','Ano'),ys=el('select');ys.setAttribute('aria-label','Ano');const year=+month.slice(0,4),currentYear=+s.today.slice(0,4);for(let y=Math.min(year,currentYear-5);y<=Math.max(year,currentYear+10);y++){const o=el('option',String(y));o.value=String(y);ys.append(o)}ys.value=String(year);yl.append(ys);for(const n of [ms,ys])n.addEventListener('change',()=>{month=ys.value+'-'+ms.value;selected=dateKey(month,1);failed=false;rerender()});jump.append(ml,yl);cal.append(jump);
  const legend=el('div',undefined,'finance-calendar-legend');legend.setAttribute('aria-label','Legenda de estados');for(const kind of [...calendarKinds,'settled','mixed'])legend.append(el('span',calendarLabels[kind],'finance-calendar-legend-item '+kind));cal.append(legend);
  if(mode!=='list'){
   const grid=el('div',undefined,'finance-calendar-grid finance-calendar-display'+(mode==='week'?' is-week':''));grid.setAttribute('aria-label','Dias do período');
   for(const w of ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'])grid.append(el('span',w,'finance-calendar-weekday'));
   const offset=mode==='week'?0:(new Date(first+'T00:00:00Z').getUTCDay()+6)%7;
   const cellCount=mode==='week'?7:Math.ceil((offset+daysIn(month))/7)*7;
   for(let i=0;i<cellCount;i++){
    const day=addDays(first,i-offset);
    if(mode==='month'&&!day.startsWith(month)){const blank=el('div',undefined,'finance-calendar-blank');blank.setAttribute('aria-hidden','true');grid.append(blank);continue}
    const items=byDay.get(day)||[],summary=calendarSummary(items,s.today),b=el('button',undefined,'finance-calendar-day '+summary.kind);b.type='button';b.dataset.date=day;b.dataset.kind=summary.kind;if(summary.urgent&&summary.kind==='mixed')b.dataset.attention=summary.urgent;b.setAttribute('aria-pressed',String(selected===day));if(day===s.today)b.setAttribute('aria-current','date');
    const labels=items.map(calendarEntryLabel);b.setAttribute('aria-label',dateLabel(day)+' · '+calendarLabels[summary.kind]+(items.length?' · '+items.length+' registro(s) · '+amountLabel(items)+' · '+[labels[0].name,labels[0].reference].filter(Boolean).join(' · ')+(items.length>1?' · Mais '+(items.length-1)+' lançamento(s)':''):''));
    const top=el('span',undefined,'finance-calendar-day-top');top.append(el('span',String(+day.slice(8)),'finance-calendar-number'));if(items.length)top.append(el('span',String(items.length),'finance-calendar-count'));b.append(top);
    if(items.length){const indicators=el('span',undefined,'finance-calendar-indicators');for(const kind of summary.kinds){const dot=el('span',undefined,'finance-calendar-dot '+kind);dot.setAttribute('aria-hidden','true');indicators.append(dot)}indicators.append(el('span',calendarLabels[summary.kind],'finance-calendar-state-text'));const amount=el('span',undefined,'finance-calendar-amount');const full=el('span',undefined,'finance-calendar-amount-full');const incoming=items.filter(r=>r.direction==='income'),outgoing=items.filter(r=>r.direction!=='income');for(const [group,direction,sign] of [[incoming,'income','+'],[outgoing,'expense','−']]){if(!group.length)continue;const line=el('span',undefined,'finance-calendar-value-line '+direction);line.append(el('span',sign,'finance-calendar-value-sign'),el('span',amountLabel(group).replace(/^\+/,'')));full.append(line)}const compact=el('span',undefined,'finance-calendar-amount-compact');if(incoming.length&&outgoing.length){compact.append(el('span',calendarCompactAmount(incoming)),el('span','−'+calendarCompactAmount(outgoing)))}else compact.textContent=(outgoing.length?'−':'')+calendarCompactAmount(items);amount.append(full,compact);b.append(indicators,amount);const preview=el('span',undefined,'finance-calendar-entry-preview'),name=el('span',labels[0].name,'finance-calendar-entry-name'),reference=el('span',labels[0].reference,'finance-calendar-entry-reference');name.title=labels[0].name;reference.title=labels[0].reference;preview.append(name);if(labels[0].reference)preview.append(reference);if(items.length>1)preview.append(el('span','+'+(items.length-1),'finance-calendar-entry-more'));preview.setAttribute('aria-hidden','true');b.append(preview)}
    if(day===s.today)b.classList.add('is-today');
    b.addEventListener('click',()=>{selected=day;if(!day.startsWith(month))month=day.slice(0,7);failed=false;rerender();root.querySelector('[data-date="'+day+'"]')?.focus({preventScroll:true})});grid.append(b);
   }cal.append(grid);
  }else cal.append(el('p',calendarRows.length?'Lançamentos agrupados por data, do primeiro ao último dia.':'Nenhum lançamento neste período.','finance-calendar-list-note'));
  const details=el('section',undefined,'panel finance-calendar-details');body.append(details);
  const visible=mode==='list'?calendarRows:byDay.get(selected)||[];
  const detailHead=el('div',undefined,'finance-calendar-detail-head');detailHead.append(el('h3',mode==='list'?'Lançamentos do período selecionado':'Lançamentos · '+dateLabel(selected)),el('span',visible.length+' registro(s)','muted'));if(mode!=='list'&&basis==='activity')detailHead.append(button('Novo lançamento neste dia',()=>openPlanning({month:selected.slice(0,7),day:selected,beneficiary:filter.beneficiary||''})));if(mode!=='list'&&basis==='payment')detailHead.append(button('Nova entrada neste dia',()=>openIncome({day:selected})));details.append(detailHead);
  if(!visible.length){details.append(el('p','Nenhum lançamento nesta seleção.','finance-empty'));return}
  const groups=new Map();for(const r of visible){if(!groups.has(r.date))groups.set(r.date,[]);groups.get(r.date).push(r)}
  for(const [day,items] of groups){const group=el('section',undefined,'finance-calendar-detail-group');if(mode==='list')group.append(el('h4',dateLabel(day)+' · '+items.length+' registro(s)','finance-calendar-date-heading'));
   for(const r of items){const kind=calendarKind(r,s.today),line=el('article',undefined,'finance-calendar-detail '+kind);line.dataset.kind=kind;const top=el('div',undefined,'finance-calendar-detail-top'),identity=el('div',undefined,'finance-calendar-identity');
    identity.append(el('strong',r.name),el('span',r.income?r.income.purpose:r.direction==='income'?'Patrocínio · '+r.eventName:r.expense?r.expense.purpose:'Prêmio · '+r.eventName,'finance-calendar-purpose'),el('small',[r.eventName||r.expense?.eventReference,r.expense?.categoryName,r.expense?.methodName].filter(Boolean).join(' · ')),el('small',[r.activityDate?'Atividade: '+dateLabel(r.activityDate):'',r.dueDate?'Vencimento: '+dateLabel(r.dueDate):'',r.paymentDate?'Pagamento: '+dateLabel(r.paymentDate):''].filter(Boolean).join(' · ')));
    const values=el('div',undefined,'finance-calendar-values');values.append(el('span',calendarLabels[kind],'finance-calendar-status '+kind),el('strong',r.value===null?'A definir':(r.direction==='income'?'+':'−')+display(r.value)+' USD'));if(r.originalAmount!=null&&r.currency)values.append(el('small',original(r.originalAmount,r.currency)));top.append(identity,values);line.append(top);
    if(r.income){const disclosure=el('details',undefined,'finance-calendar-disclosure');disclosure.append(el('summary','Ver receita'),incomeCard(r.income));line.append(bindDisclosure(disclosure,'calendar-income-'+r.id,'income'))}else if(r.expense){const disclosure=el('details',undefined,'finance-calendar-disclosure');disclosure.append(el('summary','Ver lançamento'),expenseCard(r.expense));line.append(bindDisclosure(disclosure,'calendar-expense-'+r.id,'receipt'))}else line.append(button('Ver evento',()=>openEvent(r.eventId),'finance-calendar-event-action'));group.append(line);
   }details.append(group)}
  cal.append(el('p','Valores em USD. No celular, os valores podem aparecer abreviados (k = mil, M = milhão); consulte o dia para o valor exato. Atividades e pagamentos são duas visões dos mesmos registros; não some os totais entre elas. Prêmios TLA atribuídos incluídos sem duplicar apresentações.','finance-calendar-note'));
  function drawDetails(target,items){target.replaceChildren(el('h3','Lançamentos do período selecionado'));for(const r of items){const line=el('div',undefined,'item');const text=el('div');text.append(el('strong',r.expense?r.name+' · '+r.expense.purpose:r.eventName+' · '+r.name+' · Prêmio'),el('small',dateLabel(r.date)+' · '+status[r.kind]+' · '+(r.value===null?'Por definir':display(r.value))+(r.originalAmount!=null&&r.currency!=='USD'?' · '+original(r.originalAmount,r.currency):'')));line.append(text);if(r.expense){const detail=el('details');detail.append(el('summary','Ver lançamento'),expenseCard(r.expense));line.append(detail)}else line.append(button('Ver evento',()=>openEvent(r.eventId)));target.append(line)}if(!items.length)target.append(el('p','Nenhum compromisso nesta seleção.','muted'))}
 }
 return {render,reset};
}
