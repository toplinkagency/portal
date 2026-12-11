
import {fixed,display} from './report-domain.mjs';
import {dateLabel,addDays} from './expense-domain.mjs';
const dateKey=(month,day)=>month+'-'+String(day).padStart(2,'0');
const daysIn=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).getUTCDate();
export function overviewRows(workbench,history,month,filters={}){
 const byId=new Map((history.expenses||[]).map(e=>[e.id,e]));for(const e of workbench.expenses||[])byId.set(e.id,e);
 const rows=[];for(const e of byId.values()){
  if(filters.beneficiary&&e.beneficiaryId!==filters.beneficiary||filters.category&&e.categoryId!==filters.category)continue;
  const planned=e.workState==='pending',open=fixed(e.balanceUsd)>0n;
  if((planned||open)&&e.dueDate?.startsWith(month)&&(!filters.method||e.methodId===filters.method))rows.push({id:e.id,expense:e,name:e.beneficiaryName,date:e.dueDate,kind:planned?'forecast':'due',value:planned?(e.planned==null?null:fixed(e.plannedUsd)):fixed(e.balanceUsd)});
  for(const p of e.payments||[])if(!p.reversal&&p.paidDate?.startsWith(month)&&(!filters.method||p.methodId===filters.method))rows.push({id:p.id,expense:e,name:e.beneficiaryName,date:p.paidDate,kind:'paid',value:fixed(p.usd)});
 }
 return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'pt-BR'));
}
const sum=items=>items.reduce((a,r)=>a+(r.value??0n),0n);
const status={paid:'Pago',due:'Devido',forecast:'Previsto'};
export function overviewUi({api,el,button,getState,denied,openExpense,openPlanning}){
 let month='',filter={},cache=null,ticket=0,mode='month',selected='',failed=false;
 function reset(){month='';filter={};cache=null;ticket++;mode='month';selected='';failed=false}
 function render(root,view,rerender){
  const s=getState();if(!month)month=s.today.slice(0,7);const head=el('div',undefined,'panel-head');head.append(el('h2',view==='calendar'?'Calendário financeiro':'Dashboard financeiro'),button('Novo lançamento',()=>openPlanning({month}),'primary'));root.append(head);
  const controls=el('div',undefined,'expense-filters');root.append(controls);
  const add=(label,value,opts,onChange,type='text')=>{const l=el('label',label),n=el(opts?'select':'input');if(opts){for(const [v,t] of opts){const o=el('option',t);o.value=v;n.append(o)}}else n.type=type;n.value=value||'';n.addEventListener('change',()=>onChange(n.value));l.append(n);controls.append(l)};
  add('Mês',month,null,v=>{if(v){month=v;selected='';cache=null;failed=false;rerender()}},'month');
  for(const [key,label,items] of [['beneficiary','Beneficiário',s.beneficiaries],['category','Categoria',s.categories],['method','Método',s.methods]])add(label,filter[key],[['','Todos'],...items.map(x=>[x.id,x.name])],v=>{filter[key]=v;rerender()});
  add('Estado',filter.kind,[['','Todos'],['paid','Pago'],['due','Devido'],['forecast','Previsto']],v=>{filter.kind=v;rerender()});
  const body=el('div',undefined,'finance-overview');root.append(body);
  const key=month+'|'+(s.revision||'')+'|'+s.today;
  if(!cache||cache.key!==key){body.append(el('p',failed?'Não foi possível carregar o período.':'Carregando visão financeira…','muted'));if(failed){body.append(button('Tentar novamente',()=>{failed=false;rerender()}));return}const id=++ticket;void api.report(month).then(data=>{if(id!==ticket||!body.isConnected||getState()!==s)return;cache={key,data};rerender()}).catch(e=>{if(id!==ticket||!body.isConnected||denied(e))return;failed=true;rerender()});return}
  const all=overviewRows(s,cache.data,month,filter),rows=all.filter(r=>!filter.kind||r.kind===filter.kind);
  body.append(el('p','Remunerações · vencimentos previstos e devidos; caixa pelo dia do pagamento efetivo. Prêmios e patrocínios permanecem separados em Eventos.','muted'));
  if(view==='overview'){
   const kpis=el('div',undefined,'expense-stats metrics');for(const [kind,label] of [['forecast','Compromissos previstos'],['due','Saldo devido'],['paid','Pago no período']]){const n=el('section',undefined,'panel');n.dataset.metric=kind==='forecast'?'planned':kind;n.append(el('small',label),el('strong',display(sum(rows.filter(r=>r.kind===kind)))));kpis.append(n)}const unknown=el('section',undefined,'panel');unknown.append(el('small','Valores por definir'),el('strong',String(rows.filter(r=>r.value===null).length)));kpis.append(unknown);body.append(kpis);
   const globalRows=overviewRows(s,{expenses:[]},'',filter).filter(r=>r.kind!=='paid'&&(!filter.kind||r.kind===filter.kind));
   const horizon=addDays(s.today,6),global=el('section',undefined,'panel');global.append(el('h3','Compromissos em aberto · todos os meses'));
   const metrics=el('div',undefined,'expense-stats metrics');
   for(const [label,items] of [['Vencidos (saldo devido)',globalRows.filter(r=>r.kind==='due'&&r.date<s.today)],['Próximos 7 dias',globalRows.filter(r=>r.date>=s.today&&r.date<=horizon)],['Previsão em aberto',globalRows.filter(r=>r.kind==='forecast')],['Saldo devido total',globalRows.filter(r=>r.kind==='due')]]){const card=el('section',undefined,'panel');card.append(el('small',label),el('strong',display(sum(items))+(items.some(r=>r.value===null)?' + ?':'')));metrics.append(card)}
   global.append(metrics,el('p','A previsão não avaliada não representa dívida confirmada. Os indicadores podem sobrepor-se; não devem ser somados.','muted'));body.append(global);
   const weeks=Array.from({length:Math.ceil(daysIn(month)/7)},(_,i)=>({from:i*7+1,to:Math.min((i+1)*7,daysIn(month))})),bucket=(r,w)=>+r.date.slice(8)>=w.from&&+r.date.slice(8)<=w.to;
   const chart=el('section',undefined,'panel finance-week-chart');chart.append(el('h3','Previsão e caixa por período'));const top=weeks.reduce((a,w)=>{const b=sum(rows.filter(r=>bucket(r,w)));return a>b?a:b},1n);
   for(const w of weeks){const line=el('div',undefined,'finance-chart-row');line.append(el('small',String(w.from).padStart(2,'0')+'–'+String(w.to).padStart(2,'0')));const bar=el('div',undefined,'finance-chart-track');for(const kind of ['paid','due','forecast']){const amount=sum(rows.filter(r=>bucket(r,w)&&r.kind===kind));const part=el('span',undefined,'finance-bar '+kind);part.style.width=Number(amount*10000n/top)/100+'%';part.title=status[kind]+': '+display(amount);bar.append(part)}line.append(bar,el('small',display(sum(rows.filter(r=>bucket(r,w))))));chart.append(line)}chart.append(el('p','Verde: pago · âmbar: devido · roxo: previsto','muted'));body.append(chart);
   const matrix=el('section',undefined,'panel');matrix.append(el('h3','Matriz financeira por beneficiário'));const scroll=el('div',undefined,'finance-table-scroll'),table=el('table');scroll.append(table);matrix.append(scroll);const tr=el('tr');for(const title of ['Beneficiário',...weeks.map(w=>w.from+'–'+w.to),'Total'])tr.append(el('th',title));table.append(tr);
   const grouped=new Map();for(const r of rows){const id=r.expense.beneficiaryId;if(!grouped.has(id))grouped.set(id,{name:r.name,rows:[]});grouped.get(id).rows.push(r)}
   const details=el('section',undefined,'panel');details.append(el('h3','Detalhes da matriz'),el('p','Selecione uma célula para consultar os lançamentos.','muted'));
   const append=(name,items)=>{const tr=el('tr');tr.append(el('th',name));for(const w of weeks){const itemsHere=items.filter(r=>bucket(r,w));const td=el('td');if(itemsHere.length){const b=button(display(sum(itemsHere))+(itemsHere.some(r=>r.value===null)?' + ?':''),()=>{drawDetails(details,itemsHere)});td.append(b)}else td.textContent='—';tr.append(td)}tr.append(el('td',display(sum(items))+(items.some(r=>r.value===null)?' + ?':'')));table.append(tr)};
   for(const g of [...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')))append(g.name,g.rows);append('Total',rows);body.append(matrix,details);return
  }
  const cal=el('section',undefined,'panel');const actions=el('div',undefined,'actions');actions.append(button('Mensal',()=>{mode='month';rerender()}),button('Semanal',()=>{mode='week';selected=selected||dateKey(month,1);rerender()}),button('Lista',()=>{mode='list';rerender()}));cal.append(actions);body.append(cal);
  const grid=el('div',undefined,'finance-calendar-grid');const details=el('section',undefined,'panel');if(mode!=='list'){
   for(const w of ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'])grid.append(el('small',w));const first=mode==='week'?addDays(selected||dateKey(month,1),-((new Date((selected||dateKey(month,1))+'T00:00:00Z').getUTCDay()+6)%7)):dateKey(month,1);
   if(mode==='month')for(let i=0;i<(new Date(first+'T00:00:00Z').getUTCDay()+6)%7;i++)grid.append(el('span'));
   for(let i=0;i<(mode==='week'?7:daysIn(month));i++){const day=addDays(first,i),items=rows.filter(r=>r.date===day);const b=button(String(+day.slice(8)),()=>{selected=day;if(!day.startsWith(month)){month=day.slice(0,7);cache=null}rerender()});b.setAttribute('aria-label',dateLabel(day));b.setAttribute('aria-pressed',String(selected===day));if(items.length)b.append(el('small',display(sum(items))+(items.some(r=>r.value===null)?' + ?':'')));if(!day.startsWith(month))b.classList.add('finance-other-month');grid.append(b)}cal.append(grid);
   if(mode==='week'){actions.append(button('Semana anterior',()=>{const d=addDays(selected||dateKey(month,1),-7);month=d.slice(0,7);selected=d;rerender()}),button('Próxima semana',()=>{const d=addDays(selected||dateKey(month,1),7);month=d.slice(0,7);selected=d;rerender()}));cal.append(el('p','Os valores exibidos correspondem ao mês de referência. Selecione um dia de outro mês para consultar esse período.','muted'))}
  }
  const visible=mode==='list'?rows:rows.filter(r=>r.date===(selected||dateKey(month,1)));drawDetails(details,visible);body.append(details);
  function drawDetails(target,items){target.replaceChildren(el('h3','Lançamentos do período selecionado'));for(const r of items){const line=el('div',undefined,'item');const text=el('div');text.append(el('strong',r.name+' · '+r.expense.purpose),el('small',dateLabel(r.date)+' · '+status[r.kind]+' · '+(r.value===null?'Por definir':display(r.value))));line.append(text);if(r.expense.workState==='pending'&&r.expense.activityDate>=s.today)line.append(button('Editar lançamento',()=>openExpense(r.expense)));target.append(line)}if(!items.length)target.append(el('p','Nenhum compromisso nesta seleção.','muted'))}
 }
 return {render,reset};
}
