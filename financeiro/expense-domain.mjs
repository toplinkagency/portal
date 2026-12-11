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
export function priority(e,today){if(e.workState==='pending')return e.activityDate>today?'Agendado':e.planned==null?'Valor por definir':'Por avaliar';if(e.workState==='no_payment')return e.reason?.startsWith('Cancelado ·')?'Cancelado':'Sem pagamento';if(e.paymentState==='paid'||e.paymentState==='closed')return e.paymentState==='paid'?'Pago':'Encerrado · zero';if(e.payableDate>today)return 'Aguardando prazo';return e.dueDate<today?'Em atraso':e.dueDate===today?'Vence hoje':e.paymentState==='partial'?'Parcialmente pago':'A pagar'}
export function pendingExpenses(items){return items.filter(e=>e.workState==='pending'||positive(e.balance)).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.activityDate.localeCompare(b.activityDate)||a.id.localeCompare(b.id))}
export function addDays(day,days){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}

// ISO stays in transport and storage; presentation is date-only, timezone independent.
export function dateLabel(value){const s=String(value??'');return /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(s)?s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(2,4):s||'—'}
export function formatCoinsInput(value){const s=String(value??'');if(!s||!/^\d+$/.test(s.replace(/,/g,'')))return s;return s.replace(/,/g,'').replace(/\B(?=(\d{3})+(?!\d))/g,',')}
export function bindCoinsInput(input,isCoins){const format=()=>{if(!isCoins())return;const old=input.value,next=formatCoinsInput(old);if(old===next)return;const pos=input.selectionStart,remaining=pos===null?0:old.slice(pos).replace(/,/g,'').length;input.value=next;if(pos!==null){let cursor=next.length,count=0;while(cursor>0&&count<remaining){cursor--;if(next[cursor]!==',')count++}input.setSelectionRange(cursor,cursor)}};input.addEventListener('input',format);format();return format}

