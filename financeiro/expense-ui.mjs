import {foldPanel,foldFilters,bindDisclosure,openSection} from './layout-ui.mjs';
import {setFinanceDate,enhanceFinanceDate} from './date-ui.mjs';
import {priorityRank} from './report-domain.mjs';
import {amountInput,rateInput,usd,sumUsd,original,previewUsd,priority,pendingExpenses,positive,addDays,dateLabel,bindCoinsInput,financeCurrencies,convertUsdToBrl,fetchPtaxQuote,enhanceFinanceSelect,syncFinanceSelect,addBeneficiarySearch,payableBalance,payableUsd} from './expense-domain.mjs';

const workLabels={fulfilled:'Cumpriu',partial:'Cumpriu parcialmente',no_payment:'Sem pagamento'};
export function expenseUi({reuseField=()=>{},api,el,button,field,fields,openDialog,choices,getState,notify,form,denied,openPlanning,removeExpense}){
 let query='',month='',beneficiary='',pageView='',pageState=null,cursors=[null],pageToken=0;
 function resetPage(){cursors=[null];pageToken++}
 const make=(name,label,value,options,type)=>{field(name,label,value,options,type);return form.elements[name]};
 const optional=(...args)=>{const x=make(...args);x.required=false;return x};
 const moneyFields=(item,method,initialCurrency,initialRate,initialAmount,amountName,caption,optionalAmount=false)=>{
   const state=getState(),settlement=amountName==='amount',methodItem=()=>state.methods.find(x=>x.id===method.value);
   const options=financeCurrencies(methodItem(),settlement),compatible=options.some(([v])=>v===initialCurrency);
   const cur=make('currency','Moeda',compatible?initialCurrency:options[0][0],options);
   const rate=make('rate','Taxa · 1 USD = X unidades',compatible?initialRate:'');
   const amount=(optionalAmount?optional:make)(amountName,caption,compatible?initialAmount:'');
   const note=el('p','','muted'),unit=el('small','','finance-amount-unit');amount.parentElement.append(unit);fields.append(note);
   const format=bindCoinsInput(amount,()=>cur.value==='COINS');let previous=cur.value,methodId=method.value;
   function refresh(reset=false){
     const valid=financeCurrencies(methodItem(),settlement);const next=valid.some(([v])=>v===cur.value)?cur.value:valid[0][0];
     if(methodId!==method.value){cur.replaceChildren(...valid.map(([v,t])=>{const o=el('option',t);o.value=v;return o}));cur.value=next;methodId=method.value}
     if(previous!==cur.value){amount.value='';rate.value=cur.value==='COINS'?state.settings.coinsPerUsd:cur.value==='USD'?'1':'';previous=cur.value}
     if(cur.value==='USD')rate.value='1';if(cur.value==='COINS'&&!rate.value)rate.value=state.settings.coinsPerUsd;
     rate.parentElement.hidden=cur.value==='USD';rate.readOnly=cur.value==='USD';rate.inputMode='decimal';amount.inputMode=cur.value==='COINS'?'numeric':'decimal';
     syncFinanceSelect(cur);unit.textContent=({COINS:'Coins Poppo',USD:'US$ · Dólares',BRL:'R$ · Reais',EUR:'€ · Euros'})[cur.value]||'';format();
     try{const a=amountInput(amount.value,cur.value,optionalAmount);note.textContent=a==null?'Valor por definir':original(a,cur.value)+' · Equivalente '+previewUsd(a,rateInput(rate.value,cur.value));}catch{note.textContent='Informe o valor e a taxa para calcular o equivalente em USD.'}
   }
   method.addEventListener('change',()=>refresh(true));cur.addEventListener('change',()=>refresh(true));rate.addEventListener('input',()=>refresh());amount.addEventListener('input',()=>refresh());refresh();return {cur,rate,amount,note,refresh};
 };
 function settlementQuote(item,method,money,allocated,paid){
   const state=getState(),box=el('section',undefined,'finance-fx-box'),status=el('p','','muted'),source=optional('fxSource','Fonte da taxa',''),quoteDay=optional('fxQuoteDate','Data da cotação','');
   for(const n of [source,quoteDay]){n.type='hidden';n.parentElement.hidden=true}
   const manualFields=el('div',undefined,'finance-fx-manual'),sl=el('label','Fonte da cotação manual'),choice=el('select'),dl=el('label','Data da cotação manual'),quoteInput=el('input');choice.setAttribute('aria-label','Fonte da cotação manual');for(const name of ['Manual / comprovante','Google Finance (manual)']){const o=el('option',name);o.value=name;choice.append(o)}sl.append(choice);quoteInput.type='date';quoteInput.value=paid.value;quoteInput.max=paid.value;dl.append(quoteInput);manualFields.append(sl,dl);enhanceFinanceDate(quoteInput);manualFields.hidden=true;
   let ticket=0,controller=null,manualAmount=false;
   const pix=()=>state.methods.find(x=>x.id===method.value)?.detailKind==='pix'&&money.cur.value==='BRL';
   const calculate=()=>{if(!pix()||manualAmount)return;try{money.amount.value=item.currency==='USD'?convertUsdToBrl(allocated.value,money.rate.value):item.currency==='BRL'?amountInput(allocated.value,'BRL'):money.amount.value;money.refresh()}catch{/* Invalid allocation/rate remains visible for correction. */}};
   const manual=()=>{ticket++;controller?.abort();manualFields.hidden=false;source.value=choice.value;quoteDay.value=quoteInput.validity.valid?quoteInput.value:'';status.textContent='Cotação manual. Informe a fonte e a data da cotação ou do comprovante.';calculate()};choice.addEventListener('change',manual);quoteInput.addEventListener('input',manual);quoteInput.addEventListener('change',manual);
   const lookup=async()=>{const stamp=++ticket;controller?.abort();source.value='';quoteDay.value='';manualFields.hidden=true;box.hidden=!pix();if(!pix())return;quoteInput.max=paid.value;setFinanceDate(quoteInput,paid.value);money.rate.value='';if(!manualAmount&&item.currency==='USD')money.amount.value='';money.refresh();status.textContent='Consultando PTAX…';
     controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),8000);
     try{const q=await fetchPtaxQuote(paid.value,controller.signal);if(stamp!==ticket||!box.isConnected||!pix())return;money.rate.value=q.rate;source.value=q.source;quoteDay.value=q.date;manualFields.hidden=true;status.textContent='PTAX venda · '+dateLabel(q.date)+(q.date!==paid.value?' · última cotação disponível, não é a data do pagamento.':' · cotação da data do pagamento.');calculate();money.refresh()}
     catch{if(stamp===ticket&&box.isConnected){status.textContent='Não foi possível obter a PTAX. Informe a taxa manualmente; nenhuma taxa anterior será reutilizada.';manualFields.hidden=false;money.refresh()}}
     finally{clearTimeout(timeout)}
   };
   const recalc=button('Consultar PTAX',()=>{manualAmount=false;void lookup()}),google=el('a','Consultar Google Finance');google.href='https://www.google.com/finance/quote/USD-BRL';google.target='_blank';google.rel='noopener noreferrer';
   box.append(status,recalc,google,manualFields);money.rate.parentElement.after(box);
   money.rate.addEventListener('input',()=>{if(pix())manual()});money.amount.addEventListener('input',()=>{manualAmount=true});allocated.addEventListener('input',calculate);
   const changed=()=>{manualAmount=false;void lookup()};paid.addEventListener('change',()=>void lookup());method.addEventListener('change',changed);money.cur.addEventListener('change',changed);
   if(pix())void lookup();else box.hidden=true;
 }
 function open(action,item=null,payment=null){
   const state=getState();
   const title={create:'Novo lançamento',edit:'Corrigir lançamento',evaluate:'Avaliar trabalho',pay:'Registrar pagamento',schedule:'Agendar pagamento',reverse:'Reverter pagamento'}[action];
   openDialog(action,item,title,payment);
   if(action==='create'||action==='edit'){
     const ben=make('beneficiaryId','Beneficiário',item?.beneficiaryId??'',choices('beneficiaries',item?.beneficiaryId));
     addBeneficiarySearch(ben,state.beneficiaries);
     const cat=make('categoryId','Categoria',item?.categoryId??'',choices('categories',item?.categoryId));
     const method=make('methodId','Método previsto',item?.methodId??'',choices('methods',item?.methodId));
     const task=make('purpose','Responsabilidade / Tarefa',item?.purpose??''),reference=optional('eventReference','Evento ou referência (opcional)',item?.eventReference??'');task.maxLength=reference.maxLength=200;reuseField(task,'purpose',item?.beneficiaryId);reuseField(reference,'eventReference',item?.beneficiaryId);
     const day=make('activityDate','Data da atividade',item?.activityDate??state.today,null,'date');
     const start=optional('payableDate','Primeiro dia pagável',item?.payableDate??addDays(state.today,state.settings.payableAfterDays),null,'date');
     const due=optional('dueDate','Vencimento',item?.dueDate??addDays(state.today,state.settings.dueAfterDays),null,'date');
     const updateDates=()=>{if(day.value){setFinanceDate(start,addDays(day.value,state.settings.payableAfterDays));setFinanceDate(due,addDays(day.value,state.settings.dueAfterDays))}};day.addEventListener('input',updateDates);day.addEventListener('change',updateDates);
     
     const initial=item?.currency??(state.methods.find(x=>x.id===method.value)?.type==='coins'?'COINS':'USD');
     const money=moneyFields(item,method,initial,item?.rate??(initial==='COINS'?state.settings.coinsPerUsd:'1'),item?.planned==null?'':item.currency==='COINS'?item.planned.split('.')[0]:item.planned,'planned','Salário atribuído',true);money.amount.parentElement.classList.add('finance-salary');method.parentElement.after(money.cur.parentElement,money.amount.parentElement,money.rate.parentElement,money.note);const advanced=el('details',undefined,'panel finance-advanced');advanced.append(el('summary','Configurações avançadas',undefined,'settings'),start.parentElement,due.parentElement);fields.append(advanced);
     const updateChoices=(keep=false)=>{const b=state.beneficiaries.find(x=>x.id===ben.value);if(!b)return;const fill=(node,kind,ids,selected)=>{node.replaceChildren();for(const [v,t] of choices(kind,selected).filter(([id])=>!id||ids.includes(id)||id===selected)){const o=el('option',t);o.value=v;node.append(o)}node.value=selected??'';syncFinanceSelect(node)};const ids=b.categoryIds||[b.categoryId],mids=b.methodIds||[b.methodId];const cats=state.categories.filter(x=>x.active&&ids.includes(x.id));fill(cat,'categories',ids,keep?item?.categoryId:cats.length===1?cats[0].id:'');fill(method,'methods',mids,keep?item?.methodId:mids.includes(b.methodId)&&state.methods.some(x=>x.id===b.methodId&&x.active)?b.methodId:'');if(!keep)method.dispatchEvent(new Event('change'))};ben.addEventListener('change',()=>updateChoices());if(item)updateChoices(true);
     if(item)make('reason','Motivo da correção','').maxLength=1000;for(const control of [cat,method,money.cur])enhanceFinanceSelect(control);
   }else if(action==='evaluate'){
     const select=make('workState','Resultado',item.workState==='pending'?'fulfilled':item.workState,[['fulfilled','Cumpriu'],['partial','Cumpriu parcialmente'],['no_payment','Sem pagamento · falta/outro motivo']]);
     const due=optional('due','Valor final devido · '+item.currency,item.due==null?'':item.currency==='COINS'?item.due.split('.')[0]:item.due);const reason=optional('reason','Motivo (opcional)',item.reason??'');reason.maxLength=1000;bindCoinsInput(due,()=>item.currency==='COINS');
     const update=()=>{due.parentElement.hidden=select.value!=='partial';due.required=select.value==='partial';reason.required=false};
     select.addEventListener('change',update);update();
     fields.prepend(el('p','Previsto: '+original(item.planned,item.currency)+' · '+usd(item.plannedUsd),'muted'));
   }else if(action==='schedule'){
     fields.append(el('p','Saldo a programar: '+original(payableBalance(item),item.currency),'muted'));const day=optional('scheduledPaymentDate','Data programada',item.scheduledPaymentDate||state.today,null,'date');day.min=state.today;fields.append(el('p','Programa o saldo restante, sem registrar pagamento efetivo. Deixe a data vazia para remover o agendamento.','muted'));
   }else if(action==='pay'){
     const balance=payableBalance(item);fields.append(el('p','Saldo: '+original(balance,item.currency)+' · '+usd(payableUsd(item)),'muted'));if(item.workState==='pending')fields.append(el('p','Pagamento antecipado: a atividade continuará por avaliar.','muted'));
     const method=make('methodId','Método efetivamente utilizado',getState().methods.find(x=>x.id===item.methodId&&x.active)?item.methodId:'',choices('methods'));
     const currency=item.currency;
     const money=moneyFields(item,method,currency,item.rate,currency==='COINS'?balance.split('.')[0]:balance,'amount','Valor efetivamente debitado');
     const allocated=make('allocated','Parcela que liquida a obrigação · '+item.currency,currency==='COINS'?balance.split('.')[0]:balance);bindCoinsInput(allocated,()=>item.currency==='COINS');
     const paid=make('paidDate','Data efetiva do pagamento',state.today,null,'date');paid.max=state.today;settlementQuote(item,method,money,allocated,paid);for(const control of [method,money.cur])enhanceFinanceSelect(control);
     fields.append(el('p','O valor debitado e a parcela da obrigação são guardados separadamente. Datas anteriores à atividade são permitidas. Para datas futuras, use Agendar pagamento. Esta ação não envia dinheiro nem Coins.','muted'));
   }else{
     fields.append(el('p','Reverter '+original(payment.amount,payment.currency)+' registrado em '+dateLabel(payment.paidDate)+'. O pagamento original permanece no histórico.','muted'));
     make('reason','Motivo da reversão','').maxLength=1000;
   }
 }
 function payload(action,item,payment,values){
   if(action==='create'||action==='edit'){
     if(!financeCurrencies(getState().methods.find(m=>m.id===values.methodId)).some(([v])=>v===values.currency))throw Error('Moeda incompatível com o método de pagamento.');values.planned=amountInput(values.planned,values.currency,true);values.rate=rateInput(values.rate,values.currency);
     return values;
   }
   if(action==='evaluate')return {workState:values.workState,due:values.workState==='partial'?amountInput(values.due,item.currency):null,reason:values.reason};
   if(action==='schedule')return {scheduledPaymentDate:values.scheduledPaymentDate||null};
   if(action==='pay'){
     const v={...values,amount:amountInput(values.amount,values.currency),rate:rateInput(values.rate,values.currency),allocated:amountInput(values.allocated,item.currency)};
     if(!positive(v.amount)||!positive(v.allocated))throw Error('Informe montantes positivos.');if(!financeCurrencies(getState().methods.find(m=>m.id===v.methodId),true).some(([x])=>x===v.currency))throw Error('Moeda incompatível com o pagamento.');
     if(getState().methods.find(m=>m.id===v.methodId)?.detailKind==='pix'){if(v.currency!=='BRL'||!v.fxSource||!v.fxQuoteDate||v.fxQuoteDate>v.paidDate)throw Error('Confirme a cotação do PIX para a data do pagamento.')}else{delete v.fxSource;delete v.fxQuoteDate;}
     return v;
   }
   return {paymentId:payment.id,reason:values.reason};
 }
 function card(e,today){
   const p=el('article',undefined,'panel expense-card'),head=el('div',undefined,'panel-head'),info=el('div'),value=el('div',undefined,'expense-value');
   info.append(el('h3',e.beneficiaryName+' · '+e.purpose),el('small',[e.categoryName,e.methodName,e.eventReference,dateLabel(e.activityDate)].filter(Boolean).join(' · ')));
   const state=priority(e,today);const klass=state==='Pago'?'paid':state==='Em atraso'||state==='Sem pagamento'||state==='Cancelado'?'danger':'attention';
   info.append(el('span',state,'expense-state '+klass));
   value.append(el('strong',usd(payableUsd(e))),el('small',original(payableBalance(e),e.currency)));head.append(info,value);p.append(head);
   const stats=el('div',undefined,'expense-stats');for(const [k,v] of [['Previsto',usd(e.plannedUsd)],['Devido',usd(e.dueUsd)],['Pago · custo real',usd(e.paidUsd)],['Vencimento',dateLabel(e.dueDate)]]){const n=el('div');n.append(el('small',k),el('strong',v));stats.append(n)}p.append(stats);
   if(e.reason)p.append(el('p','Motivo: '+e.reason,'muted'));if(e.scheduledPaymentDate&&positive(payableBalance(e)))p.append(el('p','Pagamento programado: '+dateLabel(e.scheduledPaymentDate),'muted'));
   const actions=el('div',undefined,'actions');
   if(e.workState==='pending'&&!e.payments.length)actions.append(button('Corrigir',()=>open('edit',e)));
   if(!e.reason?.startsWith('Cancelado ·')&&!e.payments.length&&(e.workState==='pending'||e.activityDate<=today))actions.append(button('Excluir lançamento',()=>removeExpense(e),'finance-danger-action'));
   if(e.activityDate<=today&&!e.reason?.startsWith('Cancelado ·'))actions.append(button(e.workState==='pending'?'Avaliar':'Reavaliar',()=>open('evaluate',e)));
   if(positive(payableBalance(e))){actions.append(button('Registrar pagamento',()=>open('pay',e),'primary'),button(e.scheduledPaymentDate?'Alterar agendamento':'Agendar pagamento',()=>open('schedule',e)))}
   p.append(actions);
   if(e.payments.length){const history=el('details');history.append(el('summary','Histórico · '+e.payments.length+' pagamento(s)'));
     for(const x of e.payments){const r=el('div',undefined,'item');const description=el('div');description.append(el('strong',original(x.amount,x.currency)+' · '+usd(x.usd)),el('small',x.methodName+' · '+dateLabel(x.paidDate)+' · Liquidação: '+original(x.allocated,e.currency)));if(x.currency!=='USD')description.append(el('small','Taxa registrada: 1 USD = '+x.rate+' '+x.currency+(x.fxSource?' · '+x.fxSource+' · '+dateLabel(x.fxQuoteDate):'')));
      if(x.reversal)description.append(el('span','Revertido · '+x.reversal.reason,'expense-state danger'));r.append(description);if(!x.reversal)r.append(button('Reverter',()=>open('reverse',e,x)));history.append(r)}p.append(bindDisclosure(history,'expense-history-'+e.id,'clock'))}
   return foldPanel(p,'expense-'+e.id,'receipt',{record:true});
 }
 function render(root,view,rerender){
   const state=getState(),all=state.expenses??[],today=state.today;
   if(!Array.isArray(state.expenses)||!today){root.append(el('p','Gateway de despesas indisponível. Atualize o ambiente isolado.','muted'));return}
   const head=el('div',undefined,'panel-head');head.append(el('h2',view==='payable'?'A pagar':view==='agenda'?'Agenda financeira':'Lançamentos'),button('Novo lançamento',()=>openPlanning(),'primary'));root.append(head);
   const rollover=state.nextRollover??'';
   const list=view==='payable'?pendingExpenses(all).sort((a,b)=>priorityRank(a,today,rollover,state.settings.reminderLeadDays)-priorityRank(b,today,rollover,state.settings.reminderLeadDays)||a.dueDate.localeCompare(b.dueDate)):view==='agenda'?all.filter(e=>e.activityDate>=today&&e.workState==='pending').sort((a,b)=>a.activityDate.localeCompare(b.activityDate)||a.id.localeCompare(b.id)):all;
   if(view==='expenses'||view==='agenda'){
     const filters=el('div',undefined,'expense-filters');
     const filter=(label,type,value,onChange,options)=>{const l=el('label',label),n=el(options?'select':'input');if(options){for(const [v,t] of options){const o=el('option',t);o.value=v;n.append(o)}}else n.type=type;n.value=value;n.addEventListener('change',()=>{onChange(n.value);resetPage();rerender()});l.append(n);filters.append(l)};
     filter('Pesquisar','search',query,v=>query=v);filter('Mês da atividade','month',month,v=>month=v);
     filter('Beneficiário','text',beneficiary,v=>beneficiary=v,[['','Todos'],...state.beneficiaries.map(b=>[b.id,b.name])]);root.append(foldFilters(filters,'expense-filters'));
   }
   const visible=view==='payable'?list:list.filter(e=>(!month||e.activityDate.startsWith(month))&&(!beneficiary||e.beneficiaryId===beneficiary)&&[e.beneficiaryName,e.purpose,e.poppo,e.eventReference].join(' ').toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR')));
   const metrics=el('div',undefined,'expense-stats metrics');for(const [name,key] of [['Previsto','plannedUsd'],['Devido','dueUsd'],['Pago · custo real','paidUsd'],['Saldo a pagar','balanceUsd']]){const n=el('div',undefined,'panel');n.dataset.metric=({plannedUsd:'planned',dueUsd:'due',paidUsd:'paid',balanceUsd:'balance'})[key];n.append(el('small',name),el('strong',sumUsd(visible,key)));metrics.append(n)}if(view==='payable')root.append(metrics);
   if(view==='payable'){
     const prizes=(state.financialEvents??[]).filter(e=>positive(e.undeliveredUsd)||positive(e.sponsorOutstandingUsd));
     if(prizes.length){const group=el('section',undefined,'panel');group.append(el('h3','Prêmios e patrocínios pendentes'));for(const e of prizes){const p=el('section',undefined,'panel event-section');p.append(el('h3',e.name),el('p','Falta entregar '+usd(e.undeliveredUsd)+' · Patrocínio por cumprir '+usd(e.sponsorOutstandingUsd),'muted'),el('p','Consulte Eventos para registrar a entrega. Valores separados das despesas de apresentação.','muted'));group.append(p)}root.append(foldPanel(group,'payable-prizes','trophy'))}
     const open=visible.filter(e=>e.workState!=='pending'),pending=visible.filter(e=>e.workState==='pending');
     for(const [name,items] of [['Obrigações em aberto',open],['Trabalho por avaliar / valor por definir',pending]]){const group=el('section',undefined,'finance-list');group.append(el('h3',name));if(!items.length)group.append(el('p',name==='Obrigações em aberto'?'Nenhuma obrigação em aberto.':'Nenhum trabalho por avaliar ou valor por definir.','panel finance-empty'));for(const x of items)group.append(card(x,today));root.append(foldPanel(group,'payable-'+(name==='Obrigações em aberto'?'open':'assessment'),name==='Obrigações em aberto'?'wallet':'clock',{initialOpen:name==='Obrigações em aberto'}))}
    }else{
     if(pageView!==view||pageState!==state){pageView=view;pageState=state;resetPage()}
     const section=el('section');root.append(section);section.append(el('p','Carregando lançamentos…','muted'));
     const ticket=++pageToken;
     void api.expensePage({view,month,beneficiary,query,cursor:cursors.at(-1),limit:40}).then(data=>{
       if(ticket!==pageToken||!section.isConnected||getState()!==state)return;
       section.replaceChildren();
       if(!Array.isArray(data?.items)){section.append(el('p','Resposta indisponível.','danger'),button('Tentar novamente',rerender));return}
       if(data.totals){const stats=el('div',undefined,'expense-stats metrics');for(const [name,key] of [['Previsto','plannedUsd'],['Devido','dueUsd'],['Pago · custo real','paidUsd'],['Saldo a pagar','balanceUsd']]){const n=el('div',undefined,'panel');n.append(el('small',name),el('strong',usd(data.totals[key])));stats.append(n)}section.append(stats,el('p',(data.totals.activeCount??data.totals.count)+' lançamento(s) no filtro'+(data.totals.cancelledCount?' · '+data.totals.cancelledCount+' cancelado(s) no histórico':''),'muted'))}
       if(!data.items.length)section.append(el('p','Nenhum lançamento encontrado.','muted'));
       const cancelled=data.items.filter(x=>x.reason?.startsWith('Cancelado ·')),active=data.items.filter(x=>!x.reason?.startsWith('Cancelado ·'));for(const x of active)section.append(card(x,today));if(cancelled.length){const history=el('details',undefined,'panel finance-cancelled-history');history.append(el('summary','Cancelados nesta página · '+cancelled.length));for(const x of cancelled)history.append(card(x,today));section.append(bindDisclosure(history,'cancelled-expenses','archive'));if(!active.length)section.prepend(el('p','Nenhum lançamento ativo nesta página.','muted'))}
       const controls=el('div',undefined,'actions'),back=button('Anterior',()=>{if(cursors.length>1){cursors.pop();rerender()}}),next=button('Próxima',()=>{if(data.next){cursors.push(data.next);rerender()}});
       back.disabled=cursors.length===1;next.disabled=!data.next;controls.append(back,el('span','Página '+cursors.length),next);section.append(controls);
     }).catch(e=>{if(ticket===pageToken&&section.isConnected&&getState()===state){section.replaceChildren(el('p','Não foi possível carregar a página.','danger'),button('Tentar novamente',rerender));if(denied(e))return}})
   }
 }
 return {open,payload,render,card,reset:()=>{query='';month='';beneficiary='';pageView='';pageState=null;resetPage()}};
}
