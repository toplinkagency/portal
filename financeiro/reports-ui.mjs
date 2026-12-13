import {foldPanel,foldFilters,bindDisclosure,openSection} from './layout-ui.mjs';
import {dateLabel} from './expense-domain.mjs';
import {report,display} from './report-domain.mjs';
import {reportWorkbook} from './report-export.mjs';
export function reportsUi({api,el,button,getState,notify,denied,guard,updateState}){
 let filters={},reportCache=null,reminders=null,stamp=0,reminderStamp=0,loading=false,mountPoint=null,failed=false;
 const options=(rows,key='name')=>[['','Todos'],...rows.map(x=>[x.id,x[key]])];
 function reset(){stamp++;reminderStamp++;filters={};reportCache=null;reminders=null;loading=false;mountPoint=null;failed=false}
 function invalidateReminders(){reminderStamp++;reminders=null;loading=false;failed=false}
 function refreshReminders(){if(mountPoint?.section.isConnected&&!loading)void loadReminders('read',null,mountPoint.section,mountPoint.rerender)}
 function render(root,rerender){
  const s=getState();if(filters.month===undefined)filters.month=s.today.slice(0,7);
  const head=el('div',undefined,'panel-head');head.append(el('h2','Dashboard e relatórios'),button('Exportar Excel .xlsx',async()=>{const token=++stamp;try{const fresh=await api.report(filters.month);if(token!==stamp||!guard()||!head.isConnected)return;if(!reportCache||JSON.stringify(fresh)!==JSON.stringify(reportCache.data)){reportCache={month:filters.month,revision:getState().revision,data:fresh};rerender();notify('Os dados mudaram. Confira os novos totais antes de exportar.');return}const r=report(fresh,filters);const data=reportWorkbook(r);const blob=new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='TLA-Financeiro-'+(filters.month||'todos')+'.xlsx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('Excel gerado com os filtros atuais.')}catch(e){if(token===stamp&&guard()&&!denied(e))notify(e.message||'Não foi possível gerar o Excel.')}},'primary'));root.append(head);
  const form=el('div',undefined,'expense-filters');root.append(form);
  const add=(key,label,type,opts)=>{const l=el('label',label),n=el(opts?'select':'input');if(opts){for(const [v,t] of opts){const o=el('option',t);o.value=v;n.append(o)}}else n.type=type;n.value=filters[key]??'';n.onchange=()=>{filters[key]=n.value;stamp++;rerender()};l.append(n);form.append(l)};
  add('month','Mês','month');add('beneficiary','Beneficiário','text',options(s.beneficiaries));add('category','Categoria','text',options(s.categories));add('method','Método','text',options(s.methods));add('event','Evento','text',options(s.financialEvents));add('partner','Parceiro financeiro','text',options(s.financialPartners||[]));add('sponsor','Patrocinador','text',options(s.financialEvents.flatMap(e=>(e.sponsors||[]).map(x=>({...x,name:e.name+' · '+x.name})))));add('status','Estado atual da obrigação','text',[['','Todos'],['not_due','Por avaliar'],['unpaid','Pendente'],['partial','Parcial'],['paid','Pago'],['closed','Encerrado']]);
  form.append(button('Limpar filtros · todos os meses',()=>{filters={month:''};stamp++;rerender()}));foldFilters(form,'report-filters','Filtros · '+(filters.month||'todos os meses'));
  const area=el('section');root.append(area);if(!reportCache||reportCache.month!==filters.month||reportCache.revision!==s.revision){area.append(el('p','Carregando relatório…','muted'));const ticket=++stamp;void api.report(filters.month).then(data=>{if(ticket!==stamp||!guard()||!area.isConnected)return;reportCache={month:filters.month,revision:s.revision,data};rerender()}).catch(e=>{if(ticket===stamp&&guard()&&area.isConnected&&!denied(e)){area.replaceChildren(el('p',e.message||'Não foi possível carregar.','danger'),button('Tentar novamente',rerender))}});return}
  const r=report(reportCache.data,filters),t=r.totals;
  function metrics(title,items){const section=el('section',undefined,'panel');section.append(el('h3',title));const grid=el('div',undefined,'expense-stats');for(const [label,k] of items){const p=el('section',undefined,'panel');p.append(el('small',label),el('strong',display(t[k])));grid.append(p)}section.append(grid);root.append(foldPanel(section,'report-'+items[0][1],'chart',{initialOpen:items[0][1]==='planned'||items[0][1]==='cashPaid'}))}
  metrics('Por mês de atividade · remunerações',[['Previsto','planned'],['Devido','due'],['Saldo aberto','balance'],['Pago acumulado','activityPaid']]);
  root.append(el('p',t.unknown+' valor(es) por definir · '+t.unassessed+' trabalho(s) por avaliar. Valores desconhecidos não contam como zero confirmado.','muted'));
  metrics('Por mês de pagamento efetivo · caixa',[['Remunerações pagas','cashPaid'],['Prêmios enviados TLA','sent'],['Patrocínio recebido','received'],['Outras receitas recebidas','incomeReceived'],['Saldo líquido realizado','cashFlowNet'],['Custo líquido TLA','net']]);
  metrics('Receitas independentes e recebimentos em aberto',[['Receitas previstas','incomeExpected'],['A receber no período','incomeOutstanding']]);
  metrics('Eventos por mês de atividade',[['Prêmio total','prize'],['Compromisso TLA','tlaPrize'],['Sponsor prometido','sponsorPromised'],['Sponsor pendente','sponsorOutstanding']]);
  root.append(el('p','Os valores de caixa incluem pagamentos de atividades de meses anteriores. Métodos previstos filtram atividade; métodos efetivos filtram caixa. Prêmios são separados e não duplicam apresentações. Filtros de beneficiário, categoria e estado limitam remunerações; filtro de patrocinador limita patrocínios/movimentos. Reversões anulam o registro, não comprovam reembolso.','muted'));
  for(const [key,title] of [['beneficiary','Por beneficiário'],['category','Por categoria'],['method','Por método']]){const p=el('details',undefined,'panel event-section');p.append(el('summary',title+' · '+r.groups[key].length));for(const g of r.groups[key]){const d=el('div',undefined,'item');d.append(el('strong',g.name),el('small','Previsto '+display(g.planned)+' · Devido '+display(g.due)+' · Saldo '+display(g.balance)+' · Pago efetivo '+display(g.cashPaid)));p.append(d)}if(!r.groups[key].length)p.append(el('p','Sem resultados.','muted'));root.append(bindDisclosure(p,'report-group-'+key,key==='beneficiary'?'users':key==='category'?'tag':'wallet'))}
  const details=el('details',undefined,'panel event-section');details.append(el('summary','Eventos e patrocinadores'));for(const e of r.prizeRows)details.append(el('p',e.name+' · Prêmio '+display(BigInt(0)+decimalFixed(e.prizeUsd))));for(const x of r.sponsorRows)details.append(el('p',x.eventName+' · '+x.name+' · Pendente '+display(decimalFixed(x.outstandingUsd))));root.append(bindDisclosure(details,'report-events','trophy'));
 }
 function decimalFixed(s){const [w,f='']=String(s??'0').split('.');return BigInt(w)*10n**18n+BigInt(f.padEnd(18,'0').slice(0,18))}
 async function loadReminders(action,id,root,rerender){
  if(loading)return;loading=true;const ticket=++reminderStamp;
  try{const data=await api.reminders(action,id);if(ticket!==reminderStamp||!guard()||!mountPoint?.section.isConnected)return;
   const changed=!reminders||JSON.stringify([reminders.items,reminders.history,reminders.rollover])!==JSON.stringify([data.items,data.history,data.rollover]);
   reminders=data;failed=false;if(changed)mountPoint.rerender();
  }catch(e){if(ticket===reminderStamp&&guard()&&mountPoint?.section.isConnected&&!denied(e)){failed=true;notify(e.message||'Não foi possível carregar lembretes.');mountPoint.rerender()}}
  finally{if(ticket===reminderStamp)loading=false}
 }
 function reminderView(root,rerender){
  const section=el('section',undefined,'panel event-section finance-reminders');root.append(section);mountPoint={section,rerender};const head=el('div',undefined,'panel-head');head.append(el('h3','Lembretes financeiros'),button('Atualizar',()=>void loadReminders('read',null,section,rerender)));section.append(head);foldPanel(section,'reminders','bell',{initialOpen:true});
  if(!reminders){section.append(el('p',failed?'Não foi possível carregar. Utilize Atualizar.':'Verificando prazos e viragem Poppo…','muted'));if(!failed)void loadReminders('read',null,section,rerender);return}
  section.append(el('p','Próxima viragem: '+dateLabel(reminders.rollover)+' às '+reminders.rollover.slice(11,16)+' BRT','muted'));
  const labels={assessment:'Avaliar trabalho',payment_pending:'Pagamento pendente',scheduled_payment:'Pagamento programado',payment_due:'Vencimento próximo',overdue:'Pagamento em atraso',rollover:'Antes da viragem Poppo'};
  for(const x of reminders.items){const row=el('div',undefined,'item'),d=el('div');d.append(el('strong',labels[x.kind]),el('small',x.name+' · '+x.purpose+' · '+dateLabel(x.kind==='scheduled_payment'?x.cycle:x.dueDate)));row.append(d);if(x.acknowledgedAt)row.append(el('small','Lido · obrigação pendente','muted'));else row.append(button('Marcar como lido',()=>void loadReminders('ack',x.id,section,rerender)));section.append(row)}
  if(!reminders.items.length)section.append(el('p','Nenhum lembrete ativo.','muted'));
  const history=el('details');history.append(el('summary','Histórico · últimos '+reminders.history.length));for(const x of reminders.history)history.append(el('p',labels[x.kind]+' · '+x.name+' · '+dateLabel(x.cycle)+(x.acknowledgedAt?' · Lido':''),'muted'));section.append(bindDisclosure(history,'reminder-history','clock'));
 }
 return {render,reminderView,reset,refreshReminders,invalidateReminders};
}
