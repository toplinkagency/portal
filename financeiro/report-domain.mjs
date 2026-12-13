// Reports are derived from the same authorized snapshot. Fixed-point decimal at 18 places.
const SCALE=10n**18n;
export function fixed(s){const t=String(s??'0'),negative=t.startsWith('-'),[w,f='']=t.replace(/^-/,'').split('.');const n=BigInt(w)*SCALE+BigInt(f.padEnd(18,'0').slice(0,18));return negative?-n:n}
export function decimal(n){const a=n<0n?-n:n;return (n<0n?'-':'')+(a/SCALE)+'.'+(a%SCALE).toString().padStart(18,'0')}
export function rounded(n){const a=n<0n?-n:n,c=(a+SCALE/200n)/(SCALE/100n);return (n<0n&&c!==0n?'-':'')+(c/100n)+'.'+(c%100n).toString().padStart(2,'0')}
export function display(n){const s=rounded(n),[w,f]=s.split('.');return (w.startsWith('-')?'-':'')+'$'+BigInt(w.replace('-','')).toLocaleString('pt-BR')+','+f}
function sum(items,key){return items.reduce((s,x)=>s+fixed(x[key]),0n)}
function convert(a,r){const n=fixed(a),d=fixed(r);if(d<=0n)throw Error('Taxa histórica inválida.');return decimal((n*SCALE+d/2n)/d)}
const inMonth=(d,m)=>!m||String(d??'').startsWith(m);
const matches=(v,f)=>!f||v===f;
export function report(state,filters={}){
 const {month='',beneficiary='',category='',method='',event='',sponsor='',status='',partner=''}=filters;
 const expenses=state.expenses??[],events=state.financialEvents??[],byExpense=new Map();
 for(const ev of events)for(const id of (ev.presentationIds||[]))byExpense.set(id,ev);
 const base=expenses.filter(e=>matches(e.beneficiaryId,beneficiary)&&matches(e.categoryId,category)&&matches(e.methodId,method)&&matches(byExpense.get(e.id)?.id,event)&&matches(e.paymentState,status)&&!sponsor&&!partner);
 const activity=base.filter(e=>inMonth(e.activityDate,month)&&!e.reason?.startsWith('Cancelado ·'));
 // Cash uses actual payment method, not planned method. Beneficiary/category/event still constrain source expense.
 const cashBase=expenses.filter(e=>matches(e.beneficiaryId,beneficiary)&&matches(e.categoryId,category)&&matches(byExpense.get(e.id)?.id,event)&&matches(e.paymentState,status)&&!sponsor&&!partner);
 const payments=cashBase.flatMap(e=>e.payments.filter(p=>inMonth(p.paidDate,month)&&matches(p.methodId,method)).map(p=>({...p,expenseId:e.id,beneficiaryId:e.beneficiaryId,beneficiaryName:e.beneficiaryName,poppo:e.poppo,categoryId:e.categoryId,categoryName:e.categoryName,eventId:byExpense.get(e.id)?.id??'',eventName:byExpense.get(e.id)?.name??'',activityDate:e.activityDate,obligationCurrency:e.currency})));
 // Prizes are a separate ledger. Beneficiary/category/status filters apply only to remuneration.
 const eventBase=events.filter(e=>matches(e.id,event)&&!beneficiary&&!category&&!status);
 const activityEvents=eventBase.filter(e=>inMonth(e.activityDate,month)&&!method);
 const sponsorRows=activityEvents.flatMap(e=>(e.sponsors||[]).filter(s=>matches(s.id,sponsor)&&matches(s.partnerId,partner)).map(s=>({...s,eventId:e.id,eventName:e.name,activityDate:e.activityDate})));
 const prizeRows=activityEvents.filter(e=>!sponsor&&!partner);
 const movements=eventBase.flatMap(e=>(e.movements||[]).filter(m=>inMonth(m.date,month)&&matches(m.sponsorId,sponsor)&&(!partner||(e.sponsors||[]).some(s=>s.id===m.sponsorId&&s.partnerId===partner))&&(!method||m.methodId===method)).map(m=>({...m,eventId:e.id,eventName:e.name,activityDate:e.activityDate,sponsorName:(e.sponsors||[]).find(s=>s.id===m.sponsorId)?.name??'',winner:(e.allocations||[]).find(a=>a.id===m.allocationId)?.winner??'',usd:convert(m.amount,m.rate)})));
 const actual=payments.filter(p=>!p.reversal),active=movements.filter(m=>!m.reversal);
 const incomeBase=(state.incomeEntries||[]).filter(e=>!beneficiary&&!category&&!sponsor&&!status&&matches(e.eventId,event)&&matches(e.partnerId,partner));
 const incomeEntries=incomeBase.filter(e=>(inMonth(e.activityDate,month)||inMonth(e.dueDate,month))&&matches(e.methodId,method)),incomeReceipts=incomeBase.flatMap(e=>(e.receipts||[]).filter(p=>inMonth(p.date,month)&&matches(p.methodId,method)).map(p=>({...p,incomeId:e.id,partnerName:e.partnerName,categoryName:e.categoryName,eventName:e.eventName,obligationCurrency:e.currency})));const independentReceived=sum(incomeReceipts.filter(p=>!p.reversedAt),'usd');const cashForecast=incomeRows({},state,month,{beneficiary,category,method,event,partner,sponsor,status},'payment').filter(x=>x.kind==='receivable');
 const sent=sum(active.filter(m=>m.kind==='delivered'),'usd'),received=sum(active.filter(m=>m.kind==='received'),'usd'),direct=sum(active.filter(m=>m.kind==='direct'),'usd');
 const totals={planned:sum(activity,'plannedUsd'),due:sum(activity,'dueUsd'),balance:sum(activity,'balanceUsd'),activityPaid:sum(activity,'paidUsd'),cashPaid:sum(actual,'usd'),prize:sum(prizeRows,'prizeUsd'),tlaPrize:sum(prizeRows,'tlaPrizeCommitmentUsd'),sponsorPromised:sum(sponsorRows,'promisedUsd'),sponsorOutstanding:sum(sponsorRows,'outstandingUsd'),sent,received,direct,incomeExpected:sum(incomeEntries.filter(e=>e.status!=='cancelled'&&inMonth(e.activityDate,month)),'amountUsd'),incomeReceived:independentReceived,incomeOutstanding:cashForecast.reduce((a,x)=>a+x.value,0n),cashFlowNet:received+independentReceived-sum(actual,'usd')-sent,net:sum(actual,'usd')+sent-received-independentReceived,unknown:activity.filter(x=>x.planned==null).length,unassessed:activity.filter(x=>x.due==null).length};
 const group=(dimension)=>{
   const map=new Map();
   const add=(id,name,key,v)=>{if(!map.has(id))map.set(id,{name,planned:0n,due:0n,balance:0n,cashPaid:0n});map.get(id)[key]+=fixed(v)};
   for(const e of activity){const id=dimension==='beneficiary'?e.beneficiaryId:dimension==='category'?e.categoryId:e.methodId,name=dimension==='beneficiary'?e.beneficiaryName:dimension==='category'?e.categoryName:e.methodName;for(const [k,v] of [['planned',e.plannedUsd],['due',e.dueUsd],['balance',e.balanceUsd]])add(id,name,k,v)}
   for(const p of actual){const id=dimension==='beneficiary'?p.beneficiaryId:dimension==='category'?p.categoryId:p.methodId,name=dimension==='beneficiary'?p.beneficiaryName:dimension==='category'?p.categoryName:p.methodName;add(id,name,'cashPaid',p.usd)}
   return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
 };
 return {filters,activity,payments,prizeRows,sponsorRows,movements,incomeEntries,incomeReceipts,totals,groups:{beneficiary:group('beneficiary'),category:group('category'),method:group('method')}};
}
export function priorityRank(e,today,rollover,leadDays=1){
 if(e.workState==='pending')return e.activityDate<=today?3:6;
 if(e.payableDate>today)return 5;
 if(e.dueDate<today)return 0;
 if(e.dueDate===today)return 1;
 if(rollover&&e.currency==='COINS'&&e.payableDate<=today){const delta=(Date.parse(rollover.slice(0,10)+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000;if(delta>=0&&delta<=leadDays)return 2;}
 return 4;
}


// Event sponsor cash is distinct from direct prize delivery. Null target is unclassified, not a forecast.
export function eventCashReceivables(state){
 return (state.financialEvents||[]).flatMap(e=>(e.sponsors||[]).map(s=>{
  const received=(e.movements||[]).filter(m=>m.kind==='received'&&m.sponsorId===s.id&&!m.reversal).reduce((a,m)=>a+fixed(m.allocatedUsd),0n);
  const target=s.cashTargetUsd==null?null:fixed(s.cashTargetUsd),balance=target===null?0n:target>received?target-received:0n;
  return {id:s.id,eventId:e.id,eventName:e.name,name:s.name,partnerId:s.partnerId,activityDate:e.activityDate,dueDate:s.cashDueDate,amountUsd:s.cashTargetUsd,balanceUsd:decimal(balance),receivedAllocatedUsd:decimal(received),unclassified:target===null&&fixed(s.outstandingUsd)>0n};
 }))
}
export function incomeRows(workbench,history,month,filters={},basis='payment'){
 if(filters.beneficiary||filters.category||filters.status)return [];
 const byId=new Map((history.incomeEntries||[]).map(e=>[e.id,e]));for(const e of workbench.incomeEntries||[])byId.set(e.id,e);
 const events=new Map((history.financialEvents||[]).map(e=>[e.id,e]));for(const e of workbench.financialEvents||[])events.set(e.id,e);
 const rows=[];
 for(const e of byId.values()){
  if(filters.sponsor||filters.event&&e.eventId!==filters.event||filters.partner&&e.partnerId!==filters.partner)continue;
  const date=basis==='activity'?e.activityDate:e.dueDate;
  if(e.status!=='cancelled'&&fixed(e.balanceUsd)>0n&&inMonth(date,month)&&matches(e.methodId,filters.method))rows.push({id:e.id,income:e,direction:'income',name:e.partnerName,eventName:e.eventName,date,activityDate:e.activityDate,dueDate:e.dueDate,kind:'receivable',currency:e.currency,originalAmount:e.balance,value:fixed(e.balanceUsd)});
  for(const p of e.receipts||[]){const d=basis==='activity'?e.activityDate:p.date;if(!p.reversedAt&&inMonth(d,month)&&matches(p.methodId,filters.method))rows.push({id:p.id,income:e,direction:'income',name:e.partnerName,eventName:e.eventName,date:d,activityDate:e.activityDate,dueDate:e.dueDate,paymentDate:p.date,kind:'received',currency:p.currency,originalAmount:p.amount,value:fixed(p.usd)})}
 }
 const source={financialEvents:[...events.values()]};
 for(const x of eventCashReceivables(source)){const d=basis==='activity'?x.activityDate:x.dueDate;if(fixed(x.balanceUsd)>0n&&d&&inMonth(d,month)&&matches(x.eventId,filters.event)&&matches(x.partnerId,filters.partner)&&matches(x.id,filters.sponsor)&&!filters.method)rows.push({id:'sponsor:'+x.id,direction:'income',eventId:x.eventId,eventName:x.eventName,name:x.name,date:d,activityDate:x.activityDate,dueDate:x.dueDate,kind:'receivable',currency:'USD',originalAmount:x.balanceUsd,value:fixed(x.balanceUsd)})}
 for(const e of source.financialEvents){if(!matches(e.id,filters.event))continue;for(const m of e.movements||[]){const s=e.sponsors?.find(x=>x.id===m.sponsorId),d=basis==='activity'?e.activityDate:m.date;if(m.kind==='received'&&!m.reversal&&inMonth(d,month)&&matches(m.methodId,filters.method)&&matches(s?.partnerId,filters.partner)&&matches(m.sponsorId,filters.sponsor))rows.push({id:'sponsor-receipt:'+m.id,direction:'income',eventId:e.id,eventName:e.name,name:s?.name||'Patrocinador',date:d,activityDate:e.activityDate,paymentDate:m.date,kind:'received',currency:m.currency,originalAmount:m.amount,value:fixed(convert(m.amount,m.rate))})}}
 return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'pt-BR'));
}

