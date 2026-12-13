import {foldPanel,foldFilters,bindDisclosure,openSection} from './layout-ui.mjs';
import {setFinanceDate} from './date-ui.mjs';
import {amountInput,rateInput,usd,original,positive,dateLabel,bindCoinsInput} from './expense-domain.mjs';
const types={received:'Patrocinador → TLA',direct:'Patrocinador → vencedor',delivered:'TLA → vencedor'};
const signedUsd=s=>String(s).startsWith('-')?'-'+usd(String(s).slice(1)):usd(s);
export function eventsUi({api,denied,el,button,field,fields,form,openDialog,choices,getState}){
 const make=(name,label,value,options,type)=>{field(name,label,value,options,type);return form.elements[name]};
 const optional=(...args)=>{const n=make(...args);n.required=false;return n};
 let selected=null,eventCache=null,eventToken=0;
 const ops=(items,key='name')=>[['','Selecione'],...items.map(x=>[x.id,x[key]])];
 function sponsorFields(s,movement){const partner=optional('partnerId','Parceiro financeiro (opcional)',movement?.partnerId||'',[['','Sem vínculo'],...(s.financialPartners||[]).filter(p=>p.active||p.id===movement?.partnerId).map(p=>[p.id,p.name])]);const name=make('name','Nome do patrocinador',movement?.name||'');const update=()=>{const p=(s.financialPartners||[]).find(x=>x.id===partner.value);if(p)name.value=p.name};partner.addEventListener('change',update);make('promisedUsd','Valor prometido · USD',movement?.promisedUsd||'');optional('cashTargetUsd','Parcela a receber pela TLA · USD',movement?.cashTargetUsd??'');optional('cashDueDate','Data prevista do recebimento',movement?.cashDueDate||'',null,'date');fields.append(el('p','Informe a parcela que entrará no caixa da TLA. Deixe vazia quando o tipo de entrega ainda não estiver definido. Use zero se toda a entrega for direta ao vencedor.','muted'))}
 function open(action,event=null,movement=null){
   const state=getState(),titles={create:'Novo evento financeiro',budget:'Alterar prêmio total',presentation:'Associar apresentação',sponsor:'Adicionar patrocinador',allocation:'Distribuir prêmio',movement:'Registrar movimentação',reverse:'Reverter movimentação',sponsor_edit:'Corrigir patrocínio',allocation_edit:'Corrigir distribuição',payout:'Definir pagamento pela TLA'};
   openDialog('event:'+action,event,titles[action],movement);
   function budget(){const curr=make('prizeCurrency','Moeda do prêmio',event?.prizeCurrency??'USD',[['USD','USD'],['COINS','Coins']]);const amount=make('prizeAmount','Montante total',event?.prizeCurrency==='COINS'?event.prizeAmount.split('.')[0]:event?.prizeAmount??event?.prizeUsd??'0');const rate=make('prizeRate','Taxa · 1 USD = X unidades',event?.prizeRate??'1');const format=bindCoinsInput(amount,()=>curr.value==='COINS');const refresh=reset=>{if(reset)rate.value=curr.value==='USD'?'1':state.settings.coinsPerUsd;rate.readOnly=curr.value==='USD';amount.inputMode=curr.value==='USD'?'decimal':'numeric';format()};curr.onchange=()=>refresh(true);refresh(false);fields.append(el('p','O orçamento conserva a moeda e taxa originais. Distribuições e compromissos são controlados em USD, arredondados a centavos.','muted'))}
   if(action==='create'){
     const used=new Set(state.financialEvents.map(x=>x.operationalId));
     const op=optional('operationalId','Evento existente no TLA Events','',[['','Evento independente'],...state.operationalEvents.filter(x=>!used.has(x.id)).map(x=>[x.id,dateLabel(x.activityDate)+' · '+x.name])]);
     const name=make('name','Nome do evento',''),date=make('activityDate','Data',state.today,null,'date');name.maxLength=200;
     const update=()=>{const found=state.operationalEvents.find(x=>x.id===op.value);name.readOnly=!!found;date.readOnly=!!found;if(found){name.value=found.name;setFinanceDate(date,found.activityDate)}};op.onchange=update;
     budget();
   }else if(action==='budget'){
     budget();make('reason','Motivo obrigatório','').maxLength=1000;
   }else if(action==='presentation'){
     const linked=new Set(state.financialEvents.flatMap(x=>x.presentationIds));
     const list=(eventCache?.id===event.id?eventCache.rows:[]).filter(x=>!linked.has(x.id)&&x.activityDate===event.activityDate);
     make('expenseId','Lançamento de apresentação existente','',[['','Selecione'],...list.map(x=>[x.id,x.beneficiaryName+' · '+x.purpose+' · '+usd(x.plannedUsd)])]);
     fields.append(el('p','Crie primeiro o lançamento de apresentação em Lançamentos. A associação não cria outra despesa.','muted'));
   }else if(action==='sponsor'){
     sponsorFields(state,null);
   }else if(action==='allocation'){
     make('winner','Nome do vencedor','').maxLength=150;optional('poppo','ID Poppo (opcional)','');make('allocatedUsd','Parcela do prêmio · USD','');
   }else if(action==='sponsor_edit'){
     sponsorFields(state,movement);make('reason','Motivo obrigatório','').maxLength=1000;
   }else if(action==='allocation_edit'){
     make('winner','Nome do vencedor',movement.winner).maxLength=150;optional('poppo','ID Poppo',movement.poppo??'');make('allocatedUsd','Parcela do prêmio · USD',movement.allocatedUsd);make('reason','Motivo obrigatório','').maxLength=1000;
   }else if(action==='payout'){
     const matches=state.beneficiaries.filter(b=>b.active&&movement.poppo&&b.poppo===movement.poppo);
     make('beneficiaryId','Beneficiário com o mesmo ID Poppo',movement.payBeneficiaryId??matches[0]?.id??'',ops(matches));make('methodId','Método monetário de recebimento',movement.payMethodId??'',ops(state.methods.filter(m=>m.active&&m.type==='money')));
     make('targetUsd','Parcela total sob responsabilidade de entrega da TLA · USD',movement.tlaTargetUsd??'');make('dueDate','Vencimento',movement.payDueDate??(event.activityDate>state.today?event.activityDate:state.today),null,'date');make('reason','Motivo obrigatório','').maxLength=1000;
     fields.append(el('p','Cadastre o vencedor como beneficiário com o mesmo ID Poppo e dados de recebimento. Informe somente a parcela que a TLA deve entregar (incluindo valores já entregues pela TLA), nunca a parte de entrega direta do patrocinador.','muted'));
   }else if(action==='movement'){
     const kind=make('kind','Tipo de movimentação','delivered',Object.entries(types));
     const sponsor=optional('sponsorId','Patrocinador','',ops(event.sponsors));
     const allocation=optional('allocationId','Vencedor / distribuição','',ops(event.allocations,'winner'));
     const method=make('methodId','Método utilizado','',choices('methods'));
     const currency=make('currency','Moeda','USD',[['USD','USD'],['BRL','BRL'],['EUR','EUR'],['COINS','Coins']]);
     const rate=make('rate','Taxa · 1 USD = X unidades','1');
     const amount=make('amount','Montante original',''),format=bindCoinsInput(amount,()=>currency.value==='COINS');make('allocatedUsd','Parcela em USD que confirma/entrega','');
     const day=make('date','Data efetiva',state.today,null,'date');day.max=state.today;
     const scope=()=>{sponsor.parentElement.hidden=kind.value==='delivered';sponsor.required=kind.value!=='delivered';if(!sponsor.required)sponsor.value='';allocation.parentElement.hidden=kind.value==='received';allocation.required=kind.value!=='received';if(!allocation.required)allocation.value=''};
     const money=(reset=false)=>{const coins=state.methods.find(x=>x.id===method.value)?.type==='coins';for(const o of currency.options)o.disabled=coins?o.value!=='COINS':o.value==='COINS';if(coins)currency.value='COINS';else if(currency.value==='COINS')currency.value='USD';if(reset)rate.value=currency.value==='USD'?'1':currency.value==='COINS'?state.settings.coinsPerUsd:'';rate.readOnly=currency.value==='USD';amount.inputMode=currency.value==='COINS'?'numeric':'decimal';format()};
     kind.onchange=scope;method.onchange=currency.onchange=()=>money(true);scope();money();
     fields.append(el('p','Registra uma operação já realizada. Não inicia transferências. O valor original e a parcela em USD permanecem separados.','muted'));
   }else{
     fields.append(el('p','Reverter '+types[movement.kind]+' · '+original(movement.amount,movement.currency),'muted'));make('reason','Motivo obrigatório','').maxLength=1000;
   }
 }
 function payload(action,item,movement,values){
   if(['create','budget'].includes(action)){values.prizeAmount=amountInput(values.prizeAmount,values.prizeCurrency);values.prizeRate=rateInput(values.prizeRate,values.prizeCurrency)}
   if(['sponsor','sponsor_edit'].includes(action)){values.promisedUsd=amountInput(values.promisedUsd,'USD');values.cashTargetUsd=amountInput(values.cashTargetUsd,'USD',true);if(values.cashTargetUsd!==null&&positive(values.cashTargetUsd)&&!values.cashDueDate)throw Error('Informe a data prevista do recebimento.');if(values.cashTargetUsd===null||!positive(values.cashTargetUsd))values.cashDueDate='';}if(action==='sponsor_edit')values.sponsorId=movement.id;
   if(['allocation','allocation_edit'].includes(action))values.allocatedUsd=amountInput(values.allocatedUsd,'USD');if(action==='allocation_edit')values.allocationId=movement.id;if(action==='payout'){values.allocationId=movement.id;values.targetUsd=amountInput(values.targetUsd,'USD')}
   if(action==='movement'){values.amount=amountInput(values.amount,values.currency);values.rate=rateInput(values.rate,values.currency);values.allocatedUsd=amountInput(values.allocatedUsd,'USD')}
   if(action==='reverse')return {movementId:movement.id,reason:values.reason};
   return values;
 }
 function metric(parent,name,value){const d=el('div',undefined,'panel');d.append(el('small',name),el('strong',signedUsd(value)));parent.append(d)}
 function group(parent,title,add,rows,renderRow){const p=el('section',undefined,'panel event-section'),h=el('div',undefined,'panel-head');h.append(el('h3',title));if(add)h.append(add);p.append(h);if(!rows.length)p.append(el('p','Nenhum registro.','muted'));for(const x of rows)p.append(renderRow(x));parent.append(foldPanel(p,'event-'+selected+'-'+title,({'Apresentadores':'users','Patrocinadores':'partner','Vencedores e distribuição':'trophy','Histórico de movimentações':'clock'})[title]||'receipt'))}
 function row(name,sub,value){const r=el('div',undefined,'item'),d=el('div');d.append(el('strong',name),el('small',sub));r.append(d,el('strong',value));return r}
 function render(root,rerender){
   const s=getState();if(!Array.isArray(s.financialEvents)){root.append(el('p','Gateway de eventos indisponível.','muted'));return}
   const head=el('div',undefined,'panel-head');head.append(el('h2','Eventos financeiros'),button('Novo evento',()=>open('create'),'primary'));root.append(head);
   const e=s.financialEvents.find(x=>x.id===selected);
   if(!e){if(!s.financialEvents.length)root.append(el('p','Nenhum evento financeiro.','muted'));for(const x of s.financialEvents){const p=el('section',undefined,'panel event-section');p.append(el('h3',x.name),el('small',dateLabel(x.activityDate)+' · '+(x.operationalId?'Associado ao Events':'Independente')),row('Custo previsto TLA','Apresentação + parcela própria do prêmio',usd(x.tlaTotalPlannedUsd)),button('Ver detalhe',()=>{selected=x.id;rerender()}));root.append(p)}return}
   root.append(button('Voltar à lista',()=>{selected=null;rerender()}),el('h2',e.name),el('p',dateLabel(e.activityDate)+' · '+(e.operationalId?'Associado ao Events':'Independente'),'muted'));
   const metrics=el('div',undefined,'expense-stats');for(const [n,k] of [['Apresentações previstas','presentationPlannedUsd'],['Prêmio total','prizeUsd'],['Financiamento próprio previsto','tlaPrizeCommitmentUsd'],['Custo TLA previsto','tlaTotalPlannedUsd'],['Falta distribuir','undistributedUsd'],['Falta entregar','undeliveredUsd'],['Patrocínio pendente','sponsorOutstandingUsd'],['Custo líquido efetivo TLA','tlaTotalNetCashUsd'],['Prêmios enviados pela TLA','tlaPrizeSentUsd'],['Patrocínio recebido pela TLA','sponsorReceivedUsd'],['Entregue direto pelo sponsor','sponsorDirectUsd']])metric(metrics,n,e[k]);const summary=el('section',undefined,'panel');summary.append(el('h3','Resumo financeiro do evento'),metrics);root.append(foldPanel(summary,'event-summary-'+e.id,'chart',{initialOpen:true}));if(e.prizeCurrency==='COINS')root.append(el('p','Orçamento original: '+original(e.prizeAmount,'COINS')+' · 1 USD = '+e.prizeRate+' Coins','muted'));
   const actions=el('div',undefined,'actions');actions.append(button('Alterar prêmio',()=>open('budget',e)),button('Registrar movimentação',()=>open('movement',e),'primary'));root.append(actions);
   if(!eventCache||eventCache.id!==e.id||eventCache.revision!==s.revision){const box=el('p','Carregando apresentações…','muted');root.append(box);const ticket=++eventToken;void api.eventExpenses(e.id).then(rows=>{if(ticket!==eventToken||!box.isConnected)return;eventCache={id:e.id,revision:s.revision,rows};rerender()}).catch(err=>{if(ticket===eventToken&&box.isConnected&&!denied(err)){box.textContent=err.message||'Não foi possível carregar apresentações.';root.append(button('Tentar novamente',rerender))}})}else group(root,'Apresentadores',button('Associar',()=>open('presentation',e)),eventCache.rows.filter(x=>e.presentationIds.includes(x.id)),x=>row(x.beneficiaryName,x.purpose+' · '+x.methodName,usd(x.plannedUsd)));
   group(root,'Patrocinadores',button('Adicionar',()=>open('sponsor',e)),e.sponsors,x=>{const p=row(x.name,'Prometido '+usd(x.promisedUsd)+' · Confirmado '+usd(x.confirmedUsd),'Falta '+usd(x.outstandingUsd));if(x.cashTargetUsd!=null)p.append(el('small','Parcela em caixa: '+usd(x.cashTargetUsd)+' · '+dateLabel(x.cashDueDate)));p.append(button('Corrigir',()=>open('sponsor_edit',e,x)));return p});
   group(root,'Vencedores e distribuição',button('Distribuir',()=>open('allocation',e)),e.allocations,x=>{const p=row(x.winner,'Distribuído '+usd(x.allocatedUsd)+' · Entregue '+usd(x.deliveredUsd),'Falta '+usd(x.balanceUsd));if(x.tlaTargetUsd!=null)p.append(el('small','Responsabilidade TLA '+usd(x.tlaTargetUsd)+' · '+dateLabel(x.payDueDate)));p.append(button('Corrigir',()=>open('allocation_edit',e,x)),button('Definir entrega TLA',()=>open('payout',e,x)));return p});
   group(root,'Histórico de movimentações',null,e.movements,x=>{const p=row(types[x.kind],x.methodName+' · '+dateLabel(x.date)+' · '+original(x.amount,x.currency),usd(x.allocatedUsd));if(x.reversal)p.append(el('small','Revertido · '+x.reversal,'danger'));else p.append(button('Reverter',()=>open('reverse',e,x)));return p});
 }
 return {render,payload,select:id=>{selected=id;eventCache=null;eventToken++},reset:()=>{selected=null;eventCache=null;eventToken++}};
}
