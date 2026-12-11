
import {fixed,display,decimal} from './report-domain.mjs';
import {dateLabel,addDays,original} from './expense-domain.mjs';
const dateKey=(month,day)=>month+'-'+String(day).padStart(2,'0');
const daysIn=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).getUTCDate();
export function overviewRows(workbench,history,month,filters={}){
 const byId=new Map((history.expenses||[]).map(e=>[e.id,e]));const eventIds=new Map();for(const ev of workbench.financialEvents||[])for(const id of ev.presentationIds||[])eventIds.set(id,ev.id);for(const e of workbench.expenses||[])byId.set(e.id,e);
 const rows=[];for(const e of byId.values()){
  if(filters.beneficiary&&e.beneficiaryId!==filters.beneficiary||filters.category&&e.categoryId!==filters.category||filters.event&&eventIds.get(e.id)!==filters.event)continue;
  const planned=e.workState==='pending',open=fixed(e.balanceUsd)>0n;
  if((planned||open)&&e.dueDate?.startsWith(month)&&(!filters.method||e.methodId===filters.method))rows.push({id:e.id,expense:e,name:e.beneficiaryName,date:e.dueDate,kind:planned?'forecast':'due',currency:e.currency,originalAmount:planned?e.planned:e.balance,value:planned?(e.planned==null?null:fixed(e.plannedUsd)):fixed(e.balanceUsd)});
  for(const p of e.payments||[])if(!p.reversal&&p.paidDate?.startsWith(month)&&(!filters.method||p.methodId===filters.method))rows.push({id:p.id,expense:e,name:e.beneficiaryName,date:p.paidDate,kind:'paid',currency:p.currency,originalAmount:p.amount,value:fixed(p.usd)});
 }
 return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'pt-BR'));
}
const sum=items=>items.reduce((a,r)=>a+(r.value??0n),0n);
const matches=(actual,expected)=>!expected||actual===expected;
// Prize obligations are independent of remuneration and direct sponsor delivery.
export function prizeRows(state,month,filters={}){
 if(filters.category)return [];
 const rows=[];
 for(const event of state.financialEvents||[]){
  if(!matches(event.id,filters.event))continue;
  for(const a of event.allocations||[]){
   if(!a.payDueDate||a.tlaTargetUsd==null||!matches(a.payBeneficiaryId,filters.beneficiary)||!matches(a.payMethodId,filters.method))continue;
   const delivered=(event.movements||[]).filter(m=>m.allocationId===a.id&&m.kind==='delivered'&&!m.reversal).reduce((n,m)=>n+fixed(m.allocatedUsd),0n);
   const balance=fixed(a.tlaTargetUsd)-delivered;
   if(balance>0n&&a.payDueDate.startsWith(month))rows.push({id:'prize:'+a.id,eventId:event.id,name:a.winner,eventName:event.name,date:a.payDueDate,kind:'due',currency:'USD',originalAmount:decimal(balance),value:balance});
  }
 }
 return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'pt-BR'));
}
export function annualOpenRows(rows,year){
 return Array.from({length:12},(_,i)=>{const month=year+'-'+String(i+1).padStart(2,'0'),items=rows.filter(r=>r.kind!=='paid'&&r.date.startsWith(month));return {month,due:sum(items.filter(r=>r.kind==='due')),forecast:sum(items.filter(r=>r.kind==='forecast')),unknown:items.filter(r=>r.value===null).length}});
}
function denominationTotals(rows){const values=new Map();for(const r of rows){if(!r.currency||r.originalAmount==null)continue;values.set(r.currency,(values.get(r.currency)||0n)+fixed(r.originalAmount))}return [...values.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([currency,value])=>original(decimal(value),currency)).join(' · ')||'—'}
const status={paid:'Pago',due:'Devido',forecast:'Previsto'};
export function overviewUi({api,el,button,getState,denied,openExpense,openPlanning,openEvent,expenseCard}){
 let month='',filter={},cache=null,ticket=0,mode='month',selected='',failed=false;
 function reset(){month='';filter={};cache=null;ticket++;mode='month';selected='';failed=false}
 function render(root,view,rerender){
  const s=getState();if(!month)month=s.today.slice(0,7);const head=el('div',undefined,'panel-head');head.append(el('h2',view==='calendar'?'Calendário financeiro':'Dashboard financeiro'),button('Novo lançamento',()=>openPlanning({month}),'primary'));root.append(head);
  const controls=el('div',undefined,'expense-filters');root.append(controls);
  const add=(label,value,opts,onChange,type='text')=>{const l=el('label',label),n=el(opts?'select':'input');if(opts){for(const [v,t] of opts){const o=el('option',t);o.value=v;n.append(o)}}else n.type=type;n.value=value||'';n.addEventListener('change',()=>onChange(n.value));l.append(n);controls.append(l)};
  add('Mês',month,null,v=>{if(v){month=v;selected='';cache=null;failed=false;rerender()}},'month');
  for(const [key,label,items] of [['beneficiary','Beneficiário',s.beneficiaries],['category','Categoria',s.categories],['method','Método',s.methods],['event','Evento',s.financialEvents||[]]])add(label,filter[key],[['','Todos'],...items.map(x=>[x.id,x.name])],v=>{filter[key]=v;rerender()});
  add('Estado',filter.kind,[['','Todos'],['paid','Pago'],['due','Devido'],['forecast','Previsto']],v=>{filter.kind=v;rerender()});
  const body=el('div',undefined,'finance-overview');root.append(body);
  const key=month+'|'+(s.revision||'')+'|'+s.today;
  if(!cache||cache.key!==key){body.append(el('p',failed?'Não foi possível carregar o período.':'Carregando visão financeira…','muted'));if(failed){body.append(button('Tentar novamente',()=>{failed=false;rerender()}));return}const id=++ticket;void api.report(month).then(data=>{if(id!==ticket||!body.isConnected||getState()!==s)return;cache={key,data};rerender()}).catch(e=>{if(id!==ticket||!body.isConnected||denied(e))return;failed=true;rerender()});return}
  const all=overviewRows(s,cache.data,month,filter),rows=all.filter(r=>!filter.kind||r.kind===filter.kind),prizes=prizeRows(s,month,filter).filter(r=>!filter.kind||r.kind===filter.kind);
  body.append(el('p','Remunerações · vencimentos previstos e devidos; caixa pela data do pagamento efetivo. Prêmios com responsabilidade TLA atribuída são exibidos separadamente, sem duplicar apresentações.','muted'));
  if(view==='overview'){
   const kpis=el('div',undefined,'expense-stats metrics');for(const [kind,label] of [['forecast','Compromissos previstos'],['due','Saldo devido'],['paid','Pago no período']]){const n=el('section',undefined,'panel');n.dataset.metric=kind==='forecast'?'planned':kind;n.append(el('small',label),el('strong',display(sum(rows.filter(r=>r.kind===kind)))));kpis.append(n)}const unknown=el('section',undefined,'panel');unknown.append(el('small','Valores por definir'),el('strong',String(rows.filter(r=>r.value===null).length)));kpis.append(unknown);body.append(kpis);
   const originals=el('details',undefined,'panel');originals.append(el('summary','Valores nas moedas originais'));for(const [kind,label] of [['forecast','Previsto'],['due','Devido'],['paid','Pago']])originals.append(el('p',label+': '+denominationTotals(rows.filter(r=>r.kind===kind)),'muted'));originals.append(el('p','Moedas diferentes não são somadas entre si. O equivalente USD usa a taxa guardada em cada lançamento.','muted'));body.append(originals);
   const globalRows=overviewRows(s,{expenses:[]},'',filter).filter(r=>r.kind!=='paid'&&(!filter.kind||r.kind===filter.kind));
   const horizon=addDays(s.today,6),global=el('section',undefined,'panel');global.append(el('h3','Compromissos em aberto · todos os meses'));
   const metrics=el('div',undefined,'expense-stats metrics');
   for(const [label,items] of [['Vencidos (saldo devido)',globalRows.filter(r=>r.kind==='due'&&r.date<s.today)],['Próximos 7 dias',globalRows.filter(r=>r.date>=s.today&&r.date<=horizon)],['Previsão em aberto',globalRows.filter(r=>r.kind==='forecast')],['Saldo devido total',globalRows.filter(r=>r.kind==='due')]]){const card=el('section',undefined,'panel');card.append(el('small',label),el('strong',display(sum(items))+(items.some(r=>r.value===null)?' + ?':'')));metrics.append(card)}
   global.append(metrics,el('p','A previsão não avaliada não representa dívida confirmada. Os indicadores podem sobrepor-se; não devem ser somados.','muted'));body.append(global);
   const prizeGlobal=prizeRows(s,'',filter).filter(r=>!filter.kind||r.kind===filter.kind);
   const prizePanel=el('section',undefined,'panel');prizePanel.append(el('h3','Prêmios · compromissos TLA atribuídos'),el('p','Neste mês: '+display(sum(prizes))+' · Todos os vencimentos: '+display(sum(prizeGlobal)),'muted'),el('p','Não inclui compromissos de entrega direta dos patrocinadores nem orçamento ainda não distribuído.','muted'));
   for(const r of prizes){const item=el('div',undefined,'item');item.append(el('strong',r.eventName+' · '+r.name),el('small',dateLabel(r.date)+' · '+display(r.value)),button('Ver evento',()=>openEvent(r.eventId)));prizePanel.append(item)}if(!prizes.length)prizePanel.append(el('p','Nenhum prêmio com vencimento neste período.','muted'));body.append(prizePanel);
   const annual=el('details',undefined,'panel');annual.append(el('summary','Previsão anual · '+month.slice(0,4)),el('p','Somente obrigações em aberto e salários ainda previstos, não inclui pagamentos realizados.','muted'));
   const as=el('div',undefined,'finance-table-scroll'),at=el('table'),ah=el('tr');for(const h of ['Mês','Previsto','Devido','Prêmios TLA','Sem valor'])ah.append(el('th',h));at.append(ah);
   for(const a of annualOpenRows(globalRows,month.slice(0,4))){const tr=el('tr'),td=el('td');td.append(button(a.month.slice(5)+'/'+a.month.slice(0,4),()=>{month=a.month;selected='';cache=null;failed=false;rerender()}));tr.append(td,el('td',display(a.forecast)),el('td',display(a.due)),el('td',display(sum(prizeGlobal.filter(r=>r.date.startsWith(a.month))))),el('td',String(a.unknown)));at.append(tr)}as.append(at);annual.append(as);body.append(annual);
   const weeks=Array.from({length:Math.ceil(daysIn(month)/7)},(_,i)=>({from:i*7+1,to:Math.min((i+1)*7,daysIn(month))})),bucket=(r,w)=>+r.date.slice(8)>=w.from&&+r.date.slice(8)<=w.to;
   const chart=el('section',undefined,'panel finance-week-chart');chart.append(el('h3','Previsão e caixa por período'));const top=weeks.reduce((a,w)=>{const b=sum(rows.filter(r=>bucket(r,w)));return a>b?a:b},1n);
   for(const w of weeks){const line=el('div',undefined,'finance-chart-row');line.append(el('small',String(w.from).padStart(2,'0')+'–'+String(w.to).padStart(2,'0')));const bar=el('div',undefined,'finance-chart-track');for(const kind of ['paid','due','forecast']){const amount=sum(rows.filter(r=>bucket(r,w)&&r.kind===kind));const part=el('span',undefined,'finance-bar '+kind);part.style.width=Number(amount*10000n/top)/100+'%';part.title=status[kind]+': '+display(amount);bar.append(part)}line.append(bar,el('small',display(sum(rows.filter(r=>bucket(r,w))))));chart.append(line)}chart.append(el('p','Verde: pago · âmbar: devido · roxo: previsto','muted'));body.append(chart);
   const matrix=el('section',undefined,'panel');matrix.append(el('h3','Matriz financeira por beneficiário'));const scroll=el('div',undefined,'finance-table-scroll'),table=el('table');scroll.append(table);matrix.append(scroll);const tr=el('tr');for(const title of ['Beneficiário',...weeks.map(w=>w.from+'–'+w.to),'Total'])tr.append(el('th',title));table.append(tr);
   const grouped=new Map();for(const r of rows){const id=r.expense.beneficiaryId;if(!grouped.has(id))grouped.set(id,{name:r.name,rows:[]});grouped.get(id).rows.push(r)}
   const details=el('section',undefined,'panel');details.append(el('h3','Detalhes da matriz'),el('p','Selecione uma célula para consultar os lançamentos.','muted'));
   const append=(name,items)=>{const tr=el('tr');tr.append(el('th',name));for(const w of weeks){const itemsHere=items.filter(r=>bucket(r,w));const td=el('td');if(itemsHere.length){const b=button(display(sum(itemsHere))+(itemsHere.some(r=>r.value===null)?' + ?':''),()=>{drawDetails(details,itemsHere)});const kinds=new Set(itemsHere.map(r=>r.kind));b.classList.add('finance-cell',kinds.size===1?[...kinds][0]:'mixed');b.title=Array.from(kinds).map(k=>status[k]).join(' / ');td.append(b)}else td.textContent='—';tr.append(td)}tr.append(el('td',display(sum(items))+(items.some(r=>r.value===null)?' + ?':'')));table.append(tr)};
   for(const g of [...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')))append(g.name,g.rows);append('Total',rows);body.append(matrix,details);return
  }
  const cal=el('section',undefined,'panel');const actions=el('div',undefined,'actions');actions.append(button('Mensal',()=>{mode='month';rerender()}),button('Semanal',()=>{mode='week';selected=selected||dateKey(month,1);rerender()}),button('Lista',()=>{mode='list';rerender()}));cal.append(actions);body.append(cal);
  const grid=el('div',undefined,'finance-calendar-grid');const details=el('section',undefined,'panel');if(mode!=='list'){
   for(const w of ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'])grid.append(el('small',w));const first=mode==='week'?addDays(selected||dateKey(month,1),-((new Date((selected||dateKey(month,1))+'T00:00:00Z').getUTCDay()+6)%7)):dateKey(month,1);
   if(mode==='month')for(let i=0;i<(new Date(first+'T00:00:00Z').getUTCDay()+6)%7;i++)grid.append(el('span'));
   for(let i=0;i<(mode==='week'?7:daysIn(month));i++){const day=addDays(first,i),items=[...rows,...prizes].filter(r=>r.date===day);const b=button(String(+day.slice(8)),()=>{selected=day;if(!day.startsWith(month)){month=day.slice(0,7);cache=null}rerender()});b.setAttribute('aria-label',dateLabel(day));b.setAttribute('aria-pressed',String(selected===day));if(items.length)b.append(el('small',display(sum(items))+(items.some(r=>r.value===null)?' + ?':'')));if(!day.startsWith(month))b.classList.add('finance-other-month');grid.append(b)}cal.append(grid);
   if(mode==='week'){actions.append(button('Semana anterior',()=>{const d=addDays(selected||dateKey(month,1),-7);month=d.slice(0,7);selected=d;rerender()}),button('Próxima semana',()=>{const d=addDays(selected||dateKey(month,1),7);month=d.slice(0,7);selected=d;rerender()}));cal.append(el('p','Os valores exibidos correspondem ao mês de referência. Selecione um dia de outro mês para consultar esse período.','muted'))}
  }
  const calendarRows=[...rows,...prizes].sort((a,b)=>a.date.localeCompare(b.date));const visible=mode==='list'?calendarRows:calendarRows.filter(r=>r.date===(selected||dateKey(month,1)));drawDetails(details,visible);body.append(details);
  function drawDetails(target,items){target.replaceChildren(el('h3','Lançamentos do período selecionado'));for(const r of items){const line=el('div',undefined,'item');const text=el('div');text.append(el('strong',r.expense?r.name+' · '+r.expense.purpose:r.eventName+' · '+r.name+' · Prêmio'),el('small',dateLabel(r.date)+' · '+status[r.kind]+' · '+(r.value===null?'Por definir':display(r.value))+(r.originalAmount!=null&&r.currency!=='USD'?' · '+original(r.originalAmount,r.currency):'')));line.append(text);if(r.expense){const detail=el('details');detail.append(el('summary','Ver lançamento'),expenseCard(r.expense));line.append(detail)}else line.append(button('Ver evento',()=>openEvent(r.eventId)));target.append(line)}if(!items.length)target.append(el('p','Nenhum compromisso nesta seleção.','muted'))}
 }
 return {render,reset};
}
