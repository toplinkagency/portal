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
 const total={sales:0n,coins:0n,revenue:0n,cost:0n,fees:0n,profit:0n,historical_packages:0n,historical_coins:0n,historical_revenue:0n,historical_profit:0n,historical_unknown:0n};
 for(const m of months){
  for(const k of ['sales','coins','historical_packages','historical_coins','historical_unknown'])total[k]+=BigInt(m[k]);
  for(const k of ['revenue','cost','fees','profit','historical_revenue','historical_profit'])total[k]+=signedCents(m[k]);
 }
 return total;
}
