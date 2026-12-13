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
 const {month='',beneficiary='',category='',method='',event='',sponsor='',status=''}=filters;
 const expenses=state.expenses??[],events=state.financialEvents??[],byExpense=new Map();
 for(const ev of events)for(const id of ev.presentationIds)byExpense.set(id,ev);
 const base=expenses.filter(e=>matches(e.beneficiaryId,beneficiary)&&matches(e.categoryId,category)&&matches(e.methodId,method)&&matches(byExpense.get(e.id)?.id,event)&&matches(e.paymentState,status)&&!sponsor);
 const activity=base.filter(e=>inMonth(e.activityDate,month)&&!e.reason?.startsWith('Cancelado ·'));
 // Cash uses actual payment method, not planned method. Beneficiary/category/event still constrain source expense.
 const cashBase=expenses.filter(e=>matches(e.beneficiaryId,beneficiary)&&matches(e.categoryId,category)&&matches(byExpense.get(e.id)?.id,event)&&matches(e.paymentState,status)&&!sponsor);
 const payments=cashBase.flatMap(e=>e.payments.filter(p=>inMonth(p.paidDate,month)&&matches(p.methodId,method)).map(p=>({...p,expenseId:e.id,beneficiaryId:e.beneficiaryId,beneficiaryName:e.beneficiaryName,poppo:e.poppo,categoryId:e.categoryId,categoryName:e.categoryName,eventId:byExpense.get(e.id)?.id??'',eventName:byExpense.get(e.id)?.name??'',activityDate:e.activityDate,obligationCurrency:e.currency})));
 // Prizes are a separate ledger. Beneficiary/category/status filters apply only to remuneration.
 const eventBase=events.filter(e=>matches(e.id,event)&&!beneficiary&&!category&&!status);
 const activityEvents=eventBase.filter(e=>inMonth(e.activityDate,month)&&!method);
 const sponsorRows=activityEvents.flatMap(e=>e.sponsors.filter(s=>matches(s.id,sponsor)).map(s=>({...s,eventId:e.id,eventName:e.name,activityDate:e.activityDate})));
 const prizeRows=activityEvents.filter(e=>!sponsor);
 const movements=eventBase.flatMap(e=>e.movements.filter(m=>inMonth(m.date,month)&&matches(m.sponsorId,sponsor)&&(!method||m.methodId===method)).map(m=>({...m,eventId:e.id,eventName:e.name,activityDate:e.activityDate,sponsorName:e.sponsors.find(s=>s.id===m.sponsorId)?.name??'',winner:e.allocations.find(a=>a.id===m.allocationId)?.winner??'',usd:convert(m.amount,m.rate)})));
 const actual=payments.filter(p=>!p.reversal),active=movements.filter(m=>!m.reversal);
 const sent=sum(active.filter(m=>m.kind==='delivered'),'usd'),received=sum(active.filter(m=>m.kind==='received'),'usd'),direct=sum(active.filter(m=>m.kind==='direct'),'usd');
 const totals={planned:sum(activity,'plannedUsd'),due:sum(activity,'dueUsd'),balance:sum(activity,'balanceUsd'),activityPaid:sum(activity,'paidUsd'),cashPaid:sum(actual,'usd'),prize:sum(prizeRows,'prizeUsd'),tlaPrize:sum(prizeRows,'tlaPrizeCommitmentUsd'),sponsorPromised:sum(sponsorRows,'promisedUsd'),sponsorOutstanding:sum(sponsorRows,'outstandingUsd'),sent,received,direct,net:sum(actual,'usd')+sent-received,unknown:activity.filter(x=>x.planned==null).length,unassessed:activity.filter(x=>x.due==null).length};
 const group=(dimension)=>{
   const map=new Map();
   const add=(id,name,key,v)=>{if(!map.has(id))map.set(id,{name,planned:0n,due:0n,balance:0n,cashPaid:0n});map.get(id)[key]+=fixed(v)};
   for(const e of activity){const id=dimension==='beneficiary'?e.beneficiaryId:dimension==='category'?e.categoryId:e.methodId,name=dimension==='beneficiary'?e.beneficiaryName:dimension==='category'?e.categoryName:e.methodName;for(const [k,v] of [['planned',e.plannedUsd],['due',e.dueUsd],['balance',e.balanceUsd]])add(id,name,k,v)}
   for(const p of actual){const id=dimension==='beneficiary'?p.beneficiaryId:dimension==='category'?p.categoryId:p.methodId,name=dimension==='beneficiary'?p.beneficiaryName:dimension==='category'?p.categoryName:p.methodName;add(id,name,'cashPaid',p.usd)}
   return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
 };
 return {filters,activity,payments,prizeRows,sponsorRows,movements,totals,groups:{beneficiary:group('beneficiary'),category:group('category'),method:group('method')}};
}
export function priorityRank(e,today,rollover,leadDays=1){
 if(e.workState==='pending')return e.activityDate<=today?3:6;
 if(e.payableDate>today)return 5;
 if(e.dueDate<today)return 0;
 if(e.dueDate===today)return 1;
 if(rollover&&e.currency==='COINS'&&e.payableDate<=today){const delta=(Date.parse(rollover.slice(0,10)+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000;if(delta>=0&&delta<=leadDays)return 2;}
 return 4;
}
