// Decimal strings only; no binary floating point in financial calculations.
export function amountInput(value,currency,nullable=false){
 const text=String(value??'').trim();
 if(!text&&nullable)return null;
 if(currency==='COINS'){
  const m=text.match(/^([0-9]{1,22}(?:[.,][0-9]{1,6})?)([kKmM])$/);
  let n;
  if(m){const [whole,fraction='']=m[1].replace(',','.').split('.');const scale=m[2].toLowerCase()==='k'?1000n:1000000n;const denominator=10n**BigInt(fraction.length);const numerator=BigInt(whole+fraction)*scale;if(numerator%denominator!==0n)throw Error('Coins devem ser inteiras.');n=numerator/denominator;}
  else {if(!/^(?:[0-9]{1,22}|[0-9]{1,3}(?:[ ,\u00a0.][0-9]{3})+)$/.test(text))throw Error('Informe Coins inteiras, por exemplo 400k ou 400 000.');n=BigInt(text.replace(/[ ,\u00a0.]/g,''));}
  if(n.toString().length>22)throw Error('Quantidade demasiado alta.');
  return n.toString();
 }
 const canonical=text.replace(',','.');
 if(!/^[0-9]{1,22}(?:\.[0-9]{1,2})?$/.test(canonical))throw Error('Informe um valor monetário com até duas casas decimais, sem separador de milhar.');
 return canonical;
}
export function rateInput(value,currency){
 if(currency==='USD')return '1';
 const s=String(value??'').trim().replace(',','.');
 if(!/^[0-9]{1,14}(?:\.[0-9]{1,6})?$/.test(s)||!/[1-9]/.test(s))throw Error('Informe a taxa positiva: unidades por 1 USD.');
 return s;
}
export function positive(s){return s!==null&&/[1-9]/.test(String(s))}
const precision=18n,scale=10n**precision;
function scaled(s){const [w,f='']=String(s??'0').split('.');return BigInt(w)*scale+BigInt(f.padEnd(Number(precision),'0').slice(0,Number(precision)))}
function cents(n){return (n+scale/200n)/(scale/100n)}
function moneyCents(n){const whole=n/100n,fraction=(n%100n).toString().padStart(2,'0');return '$'+whole.toLocaleString('pt-BR')+','+fraction}
export const usd=s=>s==null?'Por definir':moneyCents(cents(scaled(s)));
export function sumUsd(items,key){return moneyCents(cents(items.reduce((total,x)=>total+scaled(x[key]),0n)))}
export function original(s,currency){if(s==null)return 'Por definir';const [w,f='']=String(s).split('.');return BigInt(w).toLocaleString(currency==='COINS'?'en-US':'pt-BR')+(currency==='COINS'?' Coins':','+f.padEnd(2,'0').slice(0,2)+' '+currency)}
export function previewUsd(value,rate){if(value==null)return 'Por definir';const n=scaled(value),d=scaled(rate);return moneyCents((n*100n+d/2n)/d)}
export function priority(e,today){if(e.workState==='pending'){if(positive(e.allocated))return positive(payableBalance(e))?'Adiantamento parcial · por avaliar':'Pago antecipadamente · por avaliar';return e.activityDate>today?'Agendado':e.planned==null?'Valor por definir':'Por avaliar'}if(e.workState==='no_payment')return e.reason?.startsWith('Cancelado ·')?'Cancelado':'Sem pagamento';if(e.paymentState==='paid'||e.paymentState==='closed')return e.paymentState==='paid'?'Pago':'Encerrado · zero';if(e.payableDate>today)return 'Aguardando prazo';return e.dueDate<today?'Em atraso':e.dueDate===today?'Vence hoje':e.paymentState==='partial'?'Parcialmente pago':'A pagar'}
export function pendingExpenses(items){return items.filter(e=>e.workState==='pending'||positive(e.balance)).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.activityDate.localeCompare(b.activityDate)||a.id.localeCompare(b.id))}
export function addDays(day,days){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}

// ISO stays in transport and storage; presentation is date-only, timezone independent.
export function dateLabel(value){const s=String(value??'');return /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(s)?s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(2,4):s||'—'}
export function formatCoinsInput(value){const s=String(value??'');if(!s||!/^\d+$/.test(s.replace(/,/g,'')))return s;return s.replace(/,/g,'').replace(/\B(?=(\d{3})+(?!\d))/g,',')}
export function bindCoinsInput(input,isCoins){const format=()=>{if(!isCoins())return;const old=input.value,next=formatCoinsInput(old);if(old===next)return;const pos=input.selectionStart,remaining=pos===null?0:old.slice(pos).replace(/,/g,'').length;input.value=next;if(pos!==null){let cursor=next.length,count=0;while(cursor>0&&count<remaining){cursor--;if(next[cursor]!==',')count++}input.setSelectionRange(cursor,cursor)}};input.addEventListener('input',format);format();return format}



// PIX is settled in BRL; the contractual obligation may be denominated in USD or BRL.
export function financeCurrencies(method,settlement=false){
 if(method?.type==='coins')return [['COINS','Coins Poppo']];
 if(method?.detailKind==='pix')return settlement?[['BRL','BRL · Real']]:[['USD','USD · Dólar'],['BRL','BRL · Real']];
 if(method?.detailKind==='mbway')return [['EUR','EUR · Euro']];
 const choices=[['USD','USD · Dólar'],['BRL','BRL · Real'],['EUR','EUR · Euro']];const allowed=method?.allowedCurrencies;const selected=Array.isArray(allowed)?choices.filter(([v])=>allowed.includes(v)):choices;return selected.length?selected:choices;
}
export function convertUsdToBrl(usdAmount,brlRate){
 const n=scaled(amountInput(usdAmount,'USD')),r=scaled(rateInput(brlRate,'BRL'));
 const cents=(n*r*100n+scale*scale/2n)/(scale*scale);
 return (cents/100n).toString()+'.'+(cents%100n).toString().padStart(2,'0');
}
export function selectPtaxQuote(values,day){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Array.isArray(values))throw Error('Cotação indisponível.');
 const valid=values.map(x=>({date:String(x.dataHoraCotacao??'').slice(0,10),timestamp:String(x.dataHoraCotacao??''),rate:String(x.cotacaoVenda??'')})).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.date)&&x.date<=day&&x.date>=addDays(day,-10)&&/^\d{1,14}(?:\.\d{1,6})?$/.test(x.rate)&&positive(x.rate)).sort((a,b)=>b.timestamp.localeCompare(a.timestamp));
 if(!valid.length)throw Error('Cotação PTAX indisponível para o período.');
 return {source:'BCB PTAX venda',date:valid[0].date,rate:valid[0].rate};
}
export async function fetchPtaxQuote(day,signal){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Data inválida.');
 const fmt=d=>d.slice(5,7)+'-'+d.slice(8,10)+'-'+d.slice(0,4);
 const u=new URL('https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)');
 u.searchParams.set('@dataInicial',"'"+fmt(addDays(day,-10))+"'");u.searchParams.set('@dataFinalCotacao',"'"+fmt(day)+"'");u.searchParams.set('$format','json');u.searchParams.set('$select','cotacaoVenda,dataHoraCotacao');
 const response=await fetch(u,{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
 if(!response.ok)throw Error('Serviço PTAX indisponível.');
 return selectPtaxQuote((await response.json()).value,day);
}
export function cancellationValues(e,reason){
 const why=String(reason??'').trim();
 if(!why||why.length>988||e.reason?.startsWith('Cancelado ·')||e.payments?.length)throw Error('Informe um motivo válido. Lançamentos com histórico de pagamentos estão protegidos.');
 if(e.workState==='pending')return {kind:'plan',action:'cancel',item:null,values:{beneficiaryId:e.beneficiaryId,month:e.activityDate.slice(0,7),reason:why,rows:[{id:e.id,version:e.version}]}};
 return {kind:'expense',action:'evaluate',item:e,values:{workState:'no_payment',due:null,reason:'Cancelado · '+why}};
}
// Mobile uses an inline disclosure with native form value retained. Desktop keeps native controls.
const compactSelects=new WeakMap();
export function syncFinanceSelect(select){compactSelects.get(select)?.()}
export function enhanceFinanceSelect(select,{beneficiaries=[],searchable=false}={}){
 if(!select||select.tagName!=='SELECT'||compactSelects.has(select))return;
 const label=select.parentElement,doc=select.ownerDocument;if(!label||label.tagName!=='LABEL')return;
 const caption=select.getAttribute('aria-label')||[...label.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim(),wrapper=doc.createElement('div'),details=doc.createElement('details'),summary=doc.createElement('summary'),title=doc.createElement('span'),selected=doc.createElement('strong'),input=doc.createElement('input'),list=doc.createElement('div'),notice=doc.createElement('small');
 wrapper.className='finance-compact-select';details.className='finance-compact-picker'+(searchable?' searchable':'');label.classList.add('finance-compact-native');summary.append(title,selected);details.append(summary);input.type='search';input.placeholder='Nome ou ID Poppo';input.setAttribute('aria-label','Pesquisar beneficiário por nome ou ID');input.autocomplete='off';input.hidden=!searchable;list.className='finance-person-results';notice.setAttribute('role','status');details.append(input,list,notice);label.replaceWith(wrapper);wrapper.append(label,details);
 const mobile=()=>doc.defaultView.matchMedia('(max-width:680px)').matches;
 const normalize=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 function draw(){list.replaceChildren();const q=normalize(input.value.trim());const options=[...select.options].filter(o=>o.value&&!o.disabled&&normalize(o.textContent+' '+(beneficiaries.find(b=>b.id===o.value)?.poppo||'')).includes(q));
 for(const o of options.slice(0,50)){const b=doc.createElement('button');b.type='button';b.textContent=o.textContent;b.setAttribute('aria-pressed',String(o.value===select.value));b.addEventListener('click',()=>{select.value=o.value;details.open=false;input.value='';sync();select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));if(details.isConnected)summary.focus()});list.append(b)}
 notice.textContent=options.length>50?'Refine a pesquisa para ver mais resultados.':options.length?'':'Nenhuma opção encontrada.'}
 function sync(){const current=select.selectedOptions[0];title.textContent=mobile()?caption:'Pesquisar beneficiário';selected.textContent=mobile()?(current?.textContent||'Selecione'):'';if(details.open)draw()}
 function viewport(){const small=mobile();if(small){select.tabIndex=-1;select.setAttribute('aria-hidden','true')}else{select.removeAttribute('tabindex');select.removeAttribute('aria-hidden')}sync()}
 const observer=new MutationObserver(sync);observer.observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','selected','label']});
 input.addEventListener('input',draw);details.addEventListener('toggle',()=>{if(details.open)draw()});select.addEventListener('change',sync);select.addEventListener('invalid',e=>{if(mobile()){e.preventDefault();details.open=true;notice.textContent='Selecione uma opção válida.';summary.focus()}});
 details.addEventListener('keydown',e=>{if(e.key==='Escape'&&details.open){e.preventDefault();e.stopPropagation();details.open=false;summary.focus()}});
 // The resize handler is scoped to the element; stale detached controls are released.
 const media=doc.defaultView.matchMedia('(max-width:680px)'),onChange=()=>{if(!select.isConnected){media.removeEventListener('change',onChange);observer.disconnect();return}viewport()};media.addEventListener('change',onChange);
 compactSelects.set(select,sync);viewport();
}
export function addBeneficiarySearch(select,beneficiaries){enhanceFinanceSelect(select,{beneficiaries,searchable:true})}


// Advance payments never change work evaluation. The server provides the remaining planned/assessed obligation.
export function payableBalance(e){if(e.payableBalance!==undefined)return e.payableBalance;if(e.workState!=='pending')return e.balance;if(e.planned==null)return null;const n=scaled(e.planned)-scaled(e.allocated);if(n<=0n)return '0';return (n/scale)+'.'+(n%scale).toString().padStart(18,'0').slice(0,2)}
export function payableUsd(e){if(e.payableBalanceUsd!==undefined)return e.payableBalanceUsd;if(e.workState!=='pending')return e.balanceUsd;const balance=payableBalance(e);if(balance==null)return null;if(!positive(balance))return '0';if(!positive(e.allocated))return e.plannedUsd;const n=scaled(balance)*scale/scaled(e.rate);return (n/scale)+'.'+(n%scale).toString().padStart(18,'0')}

