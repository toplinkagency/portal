import {foldPanel,foldFilters,bindDisclosure,openSection} from './layout-ui.mjs';
// Private receivables UI. No financial storage in the browser.
import {amountInput,rateInput,usd,original,positive,dateLabel,bindCoinsInput,financeCurrencies,enhanceFinanceSelect,syncFinanceSelect,convertUsdToBrl} from './expense-domain.mjs';
import {eventCashReceivables} from './report-domain.mjs';
const types={sponsor:'Patrocinador',supplier:'Fornecedor',partner:'Parceiro',other:'Outro'};
const titles={partner_create:'Novo parceiro financeiro',partner_edit:'Editar parceiro',partner_archive:'Arquivar parceiro',partner_restore:'Reativar parceiro',partner_delete:'Excluir parceiro',category_create:'Nova categoria de receita',category_edit:'Editar categoria de receita',category_archive:'Arquivar categoria',category_restore:'Reativar categoria',category_delete:'Excluir categoria',create:'Nova entrada financeira',edit:'Corrigir entrada',receive:'Registrar recebimento',reverse:'Reverter recebimento',cancel:'Cancelar entrada'};
const inputAmount=(value,currency)=>value==null?'':currency==='COINS'?String(value).split('.')[0]:String(value);
export function incomeUi({el,button,field,fields,form,openDialog,getState,openEvent,openEvents,notify}){
 const make=(name,label,value,options,type)=>{field(name,label,value,options,type);return form.elements[name]};
 const optional=(...args)=>{const n=make(...args);n.required=false;return n};
 const opts=(items,current)=>[['','Selecione'],...items.filter(x=>x.active||x.id===current).map(x=>[x.id,x.name+(x.active?'':' (arquivado)')])];
 function open(action,item=null,receipt=null,initial={}){
  const s=getState();openDialog('income:'+action,item,titles[action],receipt);
  if(action==='partner_create'||action==='partner_edit'){
   make('name','Nome',item?.name||'').maxLength=100;make('kind','Tipo',item?.kind||'sponsor',Object.entries(types));
   optional('contact','Contato (opcional)',item?.contact||'').maxLength=300;optional('details','Detalhes e observações (opcional)',item?.details||'').maxLength=1000;
  }else if(action==='category_create'||action==='category_edit'){
   make('name','Nome da categoria',item?.name||'').maxLength=100;
  }else if(action==='create'||action==='edit'){
   const partners=s.financialPartners||[],categories=s.incomeCategories||[];
   if(!partners.some(x=>x.active)||!categories.some(x=>x.active)){fields.append(el('p','Cadastre um parceiro financeiro e uma categoria de receita em Configurações.','muted'));return}
   const partner=make('partnerId','Parceiro financeiro',item?.partnerId||(partners.filter(x=>x.active).length===1?partners.find(x=>x.active).id:''),opts(partners,item?.partnerId));
   const cat=make('categoryId','Categoria de receita',item?.categoryId||'',opts(categories,item?.categoryId));
   const event=optional('eventId','Evento associado (opcional)',item?.eventId||'',[['','Sem evento'],...(s.financialEvents||[]).map(x=>[x.id,dateLabel(x.activityDate)+' · '+x.name])]);
   make('purpose','Finalidade',item?.purpose||'').maxLength=200;
   const defaultDay=initial.day||(initial.month&&!s.today.startsWith(initial.month)?initial.month+'-01':s.today);
   make('activityDate','Data de referência',item?.activityDate||defaultDay,null,'date');
   make('dueDate','Data prevista de recebimento',item?.dueDate||defaultDay,null,'date');
   const note=el('p','','muted');fields.append(note);
   const check=()=>{const p=partners.find(x=>x.id===partner.value),c=categories.find(x=>x.id===cat.value);const sponsor=p?.kind==='sponsor'||c?.name?.toLowerCase()==='patrocínio';event.disabled=sponsor;if(sponsor)event.value='';note.textContent=sponsor?'Para patrocínios de um evento, utilize Eventos → Patrocinadores. O registro de dinheiro recebido será contabilizado uma única vez. Esta entrada é independente.':''};partner.addEventListener('change',check);cat.addEventListener('change',check);check();
   money(s,item,false);enhanceFinanceSelect(partner);enhanceFinanceSelect(cat);
  }else if(action==='receive'){
   fields.append(el('p',item.partnerName+' · '+item.purpose+' · Saldo: '+original(item.balance,item.currency),'muted'));
   const controls=money(s,item,true);
   const allocated=make('allocated','Parcela que liquida a receita · '+item.currency,inputAmount(item.balance,item.currency));allocated.inputMode=item.currency==='COINS'?'numeric':'decimal';bindCoinsInput(allocated,()=>item.currency==='COINS');
   const date=make('date','Data efetiva do recebimento',s.today,null,'date');date.max=s.today;
   fields.append(button('Calcular valor em BRL',()=>{try{if(item.currency!=='USD'||controls.currency.value!=='BRL')throw Error('Use este cálculo apenas para obrigação USD recebida em BRL.');controls.amount.value=convertUsdToBrl(allocated.value,controls.rate.value)}catch(e){notify(e.message)}}),el('p','Registre o valor efetivamente recebido e a taxa do comprovante. Nenhuma transferência será enviada.','muted'));
  }else if(action==='reverse'||action==='cancel'){
   fields.append(el('p',item.partnerName+' · '+item.purpose+(receipt?' · '+original(receipt.amount,receipt.currency):''),'muted'),el('p',action==='reverse'?'A reversão preserva o recebimento original. Não comprova devolução de dinheiro.':'O cancelamento preserva o histórico e exige saldo recebido igual a zero.','muted'));
   make('reason','Motivo obrigatório','').maxLength=1000;
  }else fields.append(el('p',titles[action]+' · '+item.name),el('p',action.endsWith('_delete')?'Apenas registros sem referências podem ser excluídos.':'O histórico financeiro será preservado.','muted'));
 }
 function money(s,item,settlement){
  const active=s.methods.filter(x=>x.active),selected=active.find(x=>x.id===item?.methodId)?.id||'';
  const method=make('methodId',settlement?'Método utilizado':'Método previsto',selected,opts(s.methods,item?.methodId));
  const options=()=>financeCurrencies(s.methods.find(x=>x.id===method.value),settlement);
  const initial=options().some(([v])=>v===item?.currency)?item.currency:options()[0][0];
  const currency=make('currency','Moeda',initial,options());
  const rate=make('rate','Taxa · 1 USD = X unidades',initial==='USD'?'1':initial===item?.currency?item.rate:initial==='COINS'?s.settings.coinsPerUsd:'');
  const amount=make('amount',settlement?'Valor efetivamente recebido':'Valor previsto',initial===item?.currency?inputAmount(settlement?item.balance:item.amount,initial):'');
  amount.maxLength=40;rate.inputMode='decimal';const format=bindCoinsInput(amount,()=>currency.value==='COINS');let prev=initial;
  function refresh(){if(prev!==currency.value){amount.value='';rate.value=currency.value==='USD'?'1':currency.value==='COINS'?s.settings.coinsPerUsd:'';prev=currency.value}
   if(currency.value==='USD')rate.value='1';rate.readOnly=currency.value==='USD';rate.parentElement.hidden=currency.value==='USD';amount.inputMode=currency.value==='COINS'?'numeric':'decimal';format();syncFinanceSelect(currency)}
  method.addEventListener('change',()=>{const valid=options(),next=valid.some(([v])=>v===currency.value)?currency.value:valid[0][0];currency.replaceChildren(...valid.map(([v,t])=>{const o=el('option',t);o.value=v;return o}));currency.value=next;refresh()});currency.addEventListener('change',refresh);refresh();enhanceFinanceSelect(method);enhanceFinanceSelect(currency);
  return {method,currency,rate,amount};
 }
 function payload(action,item,receipt,values){
  if(action==='create'||action==='edit'||action==='receive'){
   if(!values.methodId||!financeCurrencies(getState().methods.find(m=>m.id===values.methodId),action==='receive').some(([v])=>v===values.currency))throw Error('Selecione método e moeda compatíveis.');
   const v={...values,amount:amountInput(values.amount,values.currency),rate:rateInput(values.rate,values.currency)};
   if(!positive(v.amount))throw Error('Informe um valor positivo.');
   if(action==='receive'){v.allocated=amountInput(v.allocated,item.currency);if(!positive(v.allocated))throw Error('Informe a parcela liquidada.')}
   return v;
  }
  if(action==='reverse')return {receiptId:receipt.id,reason:values.reason};
  return values;
 }
 function catalog(root){
  const s=getState();for(const [prefix,label,items] of [['partner','Parceiros financeiros',s.financialPartners||[]],['category','Categorias de receita',s.incomeCategories||[]]]){
   const panel=el('section',undefined,'panel');panel.append(el('h3',label+' · '+items.length),button('Adicionar',()=>open(prefix+'_create'),'primary'));
   for(const x of items){const row=el('div',undefined,'item'),info=el('div'),actions=el('div',undefined,'actions');info.append(el('strong',x.name),el('small',[types[x.kind],x.active?'Ativo':'Arquivado',x.contact,x.usage?x.usage+' referência(s)':''].filter(Boolean).join(' · ')));
    actions.append(button('Editar',()=>open(prefix+'_edit',x)),button(x.active?'Arquivar':'Reativar',()=>open(prefix+(x.active?'_archive':'_restore'),x)));if(!x.usage)actions.append(button('Excluir',()=>open(prefix+'_delete',x),'finance-danger-action'));row.append(info,actions);panel.append(row)}
   if(!items.length)panel.append(el('p','Nenhum registro cadastrado.','muted'));root.append(foldPanel(panel,'settings-'+prefix,prefix==='partner'?'partner':'tag'));
  }
 }
 function card(e,today){
  const panel=el('article',undefined,'panel finance-income-card'),head=el('div',undefined,'panel-head'),info=el('div');
  const status=e.status==='cancelled'?'Cancelado':e.status==='received'?'Recebido':e.dueDate<today?'Em atraso':e.status==='partial'?'Parcialmente recebido':e.dueDate>today?'Previsto':'A receber';
  info.append(el('h3',e.partnerName+' · '+e.purpose),el('small',[e.categoryName,e.methodName,e.eventName,dateLabel(e.dueDate)].filter(Boolean).join(' · ')),el('span',status,'expense-state '+(status==='Recebido'?'paid':status==='Em atraso'||status==='Cancelado'?'danger':'attention')));
  head.append(info,el('strong','+'+usd(e.status==='received'?e.receivedUsd:e.balanceUsd),'finance-income-value'));panel.append(head,el('p','Previsto: '+original(e.amount,e.currency)+' · Recebido: '+usd(e.receivedUsd)+' USD · Saldo: '+original(e.balance,e.currency),'muted'));
  const actions=el('div',undefined,'actions');
  if(e.status!=='cancelled'){if(!e.receipts.length)actions.append(button('Corrigir',()=>open('edit',e)));if(positive(e.balance))actions.append(button('Registrar recebimento',()=>open('receive',e),'primary'));if(!positive(e.allocated))actions.append(button('Cancelar entrada',()=>open('cancel',e),'finance-danger-action'))}
  panel.append(actions);
  if(e.receipts.length){const history=el('details');history.append(el('summary','Histórico · '+e.receipts.length+' recebimento(s)'));for(const r of e.receipts){const row=el('div',undefined,'item'),d=el('div');d.append(el('strong',original(r.amount,r.currency)+' · '+usd(r.usd)),el('small',r.methodName+' · '+dateLabel(r.date)+' · Taxa '+r.rate+' · Liquidado '+original(r.allocated,e.currency)));row.append(d);if(r.reversedAt)d.append(el('span','Revertido · '+r.reversalReason,'danger'));else if(e.status!=='cancelled')row.append(button('Reverter',()=>open('reverse',e,r)));history.append(row)}panel.append(bindDisclosure(history,'income-history-'+e.id,'clock'))}
  return foldPanel(panel,'income-'+e.id,'income',{record:true});
 }
 function render(root){
  const s=getState(),head=el('div',undefined,'panel-head');const actions=el('div',undefined,'actions');actions.append(button('Nova entrada',()=>open('create'),'primary','plus'),button('Patrocínio de evento',openEvents,undefined,'trophy'));head.append(el('h2','A receber'),actions);root.append(head);
  const list=s.incomeEntries||[],active=list.filter(e=>e.status!=='cancelled'&&positive(e.balance)),events=eventCashReceivables(s);
  root.append(el('p','Receitas independentes e compromissos de patrocínio em dinheiro. Entregas diretas aos vencedores não são entradas de caixa.','muted'));
  const pending=el('section',undefined,'panel');pending.append(el('h3','Recebimentos pendentes · '+active.length));for(const e of active.sort((a,b)=>a.dueDate.localeCompare(b.dueDate)))pending.append(card(e,s.today));if(!active.length)pending.append(el('p','Nenhuma receita independente pendente.','muted'));root.append(foldPanel(pending,'income-pending','income',{initialOpen:true}));
  const sponsors=el('section',undefined,'panel');sponsors.append(el('h3','Patrocínios de eventos'));for(const e of events.filter(x=>positive(x.balanceUsd)||x.unclassified)){const row=el('div',undefined,'item');row.append(el('strong',e.name+' · '+e.eventName),el('small',e.unclassified?'Parcela em dinheiro ainda não definida.':'A receber: '+usd(e.balanceUsd)+' · '+dateLabel(e.dueDate)),button('Ver evento',()=>openEvent(e.eventId)));sponsors.append(row)}if(!events.some(x=>positive(x.balanceUsd)||x.unclassified))sponsors.append(el('p','Nenhum patrocínio pendente.','muted'));root.append(foldPanel(sponsors,'income-sponsors','partner'));
  const history=el('details',undefined,'panel');history.append(el('summary','Receitas encerradas · últimos 90 dias'));for(const e of list.filter(x=>x.status==='cancelled'||x.status==='received'))history.append(card(e,s.today));history.append(el('p','Consulte Relatórios para o histórico por período.','muted'));root.append(bindDisclosure(history,'income-closed','archive'));
 }
 return {open,payload,catalog,render,card};
}
