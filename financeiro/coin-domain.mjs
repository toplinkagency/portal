// Commercial calculations use integer cents and rational arithmetic; never reuse today's rate for historical rows.
export const defaultMessage='✅ *CARREGAMENTO CONCLUÍDO COM SUCESSO!*\n🆔 *ID Poppo:* {poppo_id}\n🪙 *Moedas creditadas:* {coins}\n\n💎 Obrigado pela confiança!\n\n🔗 *TOP LINK AGENCY* ᵀᴸᴬ\n📸 Instagram: www.instagram.com/toplinkagency';
export function decimal(value,scale=2){const s=String(value??'').trim().replace(',','.');if(!new RegExp('^\\d{1,12}(?:\\.\\d{1,'+scale+'})?$').test(s))throw Error('Informe um número válido.');const [w,f='']=s.split('.');return BigInt(w)*10n**BigInt(scale)+BigInt(f.padEnd(scale,'0'))}
export function units(value){const s=String(value??'').trim();if(!/^\d{1,12}$/.test(s)||BigInt(s)<=0n)throw Error('Informe a quantidade de moedas, sem separadores.');return BigInt(s)}
export function signedCents(v){const s=String(v??'');return s.startsWith('-')?-decimal(s.slice(1)):decimal(s)}
export function money(c){const n=c<0n?-c:c;return (c<0n?'-':'')+(n/100n).toLocaleString('pt-PT')+','+String(n%100n).padStart(2,'0')+' €'}
export function coinsLabel(n){return BigInt(n).toLocaleString('de-DE')}
export function asDecimal(c){const n=c<0n?-c:c;return (c<0n?'-':'')+String(n/100n)+'.'+String(n%100n).padStart(2,'0')}
export function calculateSale({coins,price,usdEur,fee='0',cost}){const n=units(coins),p=decimal(price),fx=decimal(usdEur,6),f=decimal(fee||'0');if(!cost||p<=0n||fx<=0n)throw Error('Informe preço, taxa e custo de aquisição.');const numerator=n*decimal(cost.usd_amount)*fx,denominator=units(cost.coins)*1000000n;const c=(numerator+denominator/2n)/denominator,profit=p-c-f;return {revenue:p,cost:c,fee:f,profit,margin:Number(profit*10000n/p)/100}}
export function receiptMessage(template,sale){const safe=s=>String(s??'').replace(/[\u0000-\u001f\u007f*_~\x60]/g,' ').trim();return template.replace(/\{(poppo_id|coins|customer_name|agency_name|instagram)\}/g,(_,key)=>({poppo_id:safe(sale.poppo_id),coins:coinsLabel(sale.coins),customer_name:safe(sale.customer_name),agency_name:'TOP LINK AGENCY',instagram:'www.instagram.com/toplinkagency'})[key])}
export function validTables(tables,at){return tables.filter(t=>t.active&&(!t.start_local||at>=t.start_local)&&(!t.end_local||at<=t.end_local)).sort((a,b)=>b.priority-a.priority||a.name.localeCompare(b.name))}
export function costAt(costs,date){return costs.filter(c=>c.effective_date<=date).sort((a,b)=>b.effective_date.localeCompare(a.effective_date))[0]}
export function noteRows(text,table){const raw=text.trim().replace(/^[A-Za-zÀ-ÿ ]+\r?\n/,'');const tokens=raw.split('/').map(x=>x.trim()).filter(Boolean);if(!tokens.length||tokens.length>2000||tokens.some(x=>!/^\d{1,9}$/.test(x)||BigInt(x)===0n))throw Error('Use quantidades em milhares, separadas por / (ex.: 385 / 190 / 8000).');return tokens.map(x=>{const coins=String(BigInt(x)*1000n),p=table?.packages.find(y=>String(y.coins)===coins);return {quantity:1,coins,price:p?.price??'',profit:null}})}
export function historicalTotals(rows){let quantity=0n,coins=0n,revenue=0n,profit=0n,unknown=0;for(const r of rows){const q=units(r.quantity);quantity+=q;coins+=q*units(r.coins);revenue+=q*decimal(r.price);if(r.profit==null||r.profit==='')unknown++;else profit+=q*signedCents(r.profit)}return {quantity,coins,revenue,profit,unknown}}
export function validateTemplate(s){if(!s||s.length>2000||!s.includes('{poppo_id}')||!s.includes('{coins}')||/[{}]/.test(s.replace(/\{(poppo_id|coins|customer_name|agency_name|instagram)\}/g,'')))throw Error('Inclua {poppo_id} e {coins}; use somente as variáveis disponíveis.');return s}

export function annualTotals(months){
 const total={sales:0n,coins:0n,revenue:0n,cost:0n,fees:0n,profit:0n,historical_packages:0n,historical_coins:0n,historical_revenue:0n,historical_profit:0n,historical_unknown:0n,pending_fx:0n};
 for(const m of months){
  for(const k of ['sales','coins','historical_packages','historical_coins','historical_unknown','pending_fx'])total[k]+=BigInt(m[k]??0);
  for(const k of ['revenue','cost','fees','profit','historical_revenue','historical_profit'])total[k]+=signedCents(m[k]);
 }
 return total;
}

export function formatSaleDate(iso){const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(iso));return m?m[3]+'/'+m[2]+'/'+m[1]+' '+m[4]+':'+m[5]:''}
export function parseSaleDate(text){const m=/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec(String(text).trim());if(!m)return null;const iso=m[3]+'-'+m[2]+'-'+m[1]+'T'+m[4]+':'+m[5];const d=new Date(iso+'Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,16)===iso?iso:null}
export function parseSaleCoins(value){const s=String(value??'').trim();return units(/^\d{1,3}(?:\.\d{3})+$/.test(s)?s.replaceAll('.',''):s)}
export function parseSaleMoney(value){const s=String(value??'').trim().replace(/\s*€$/,'').replace(/[\u00a0\u202f ]/g,'');return decimal(/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s)?s.replaceAll('.',''):s)}
export function rateValue(value){const s=String(value??'').trim().replace(',','.');try{const n=decimal(s,6);return n>0n&&n<=1000000000n?s:null}catch{return null}}
export function fixedQuote(preferences,day){const rate=rateValue(preferences?.fixed_fx),date=preferences?.fixed_fx_from;return rate&&date&&date<=day?{rate,date,source:'fixed'}:null}
export function cachedQuote(quote,day){const rate=rateValue(quote?.rate),date=quote?.date;if(!rate||!date||!['reference','cached'].includes(quote.source)||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;const age=(Date.parse(day+'T00:00:00Z')-Date.parse(date+'T00:00:00Z'))/86400000;return age>=0&&age<=7?{rate,date,source:'cached'}:null}
const referenceCache=new Map();
export async function fetchSaleQuote(day,{fetcher=globalThis.fetch,now=Date.now()}={}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Data de venda inválida.');
 const existing=referenceCache.get(day);if(existing&&now-existing.at<15*60000)return existing.quote;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),3500);
 try{
  const response=await fetcher('https://api.frankfurter.dev/v1/'+day+'?base=USD&symbols=EUR',{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:'application/json'}});
  if(!response.ok)throw Error('Cotação indisponível.');
  const result=await response.json(),raw=result?.rates?.EUR,rate=typeof raw==='number'&&Number.isFinite(raw)?rateValue(raw.toFixed(6)):null;
  const q=cachedQuote({rate,date:result.date,source:'reference'},day);
  if(result.base!=='USD'||!q)throw Error('Cotação inválida.');
  const quote={...q,source:'reference'};referenceCache.set(day,{at:now,quote});if(referenceCache.size>64)referenceCache.delete(referenceCache.keys().next().value);return quote;
 }finally{clearTimeout(timeout)}
}
export async function resolveSaleQuote(day,data,options){const fixed=fixedQuote(data.preferences,day);if(fixed)return fixed;try{return await fetchSaleQuote(day,options)}catch{return cachedQuote(data.lastQuote,day)}}
