// Exact decimal arithmetic. WhatsApp output never includes internal expense notes or extra banking fields.
const safe=s=>String(s??'').replace(/[\r\n\t\u0000-\u001f\u007f]/g,' ').replace(/[*_~`]/g,'').trim();
const cents=s=>{const [w,f='']=String(s).split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0').slice(0,2))};
const decimal=n=>(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');
const fmt=(n,c)=>{const [w,f]=decimal(n).split('.');return c==='COINS'?BigInt(w).toLocaleString('en-US')+' Coins':({USD:'US$',BRL:'R$',EUR:'€'}[c]||c)+' '+BigInt(w).toLocaleString('pt-BR')+','+f};
const day=s=>String(s).slice(8,10)+'/'+String(s).slice(5,7)+'/'+String(s).slice(2,4);
export function summarizePaymentBalances(rows){const totals=new Map();for(const e of rows)totals.set(e.currency,(totals.get(e.currency)||0n)+cents(e.balance));return [...totals].map(([currency,value])=>fmt(value,currency))}
export function buildPaymentList(data,selected,rate=''){
 const ids=new Set(selected),missing=[],groups=new Map();
 let rateInt=null;
 if(rate){const r=String(rate).replace(',','.');if(!/^[0-9]{1,14}(?:\.[0-9]{1,6})?$/.test(r)||!/[1-9]/.test(r))throw Error('Taxa BRL/USD inválida.');if(data.detailKind!=='pix')throw Error('Conversão para BRL disponível apenas para PIX.');const [w,f='']=r.split('.');rateInt=BigInt(w+f.padEnd(6,'0'));}
 for(const e of data.rows){
   if(!ids.has(e.id))continue;
   if(!e.identifier||/[\u0000-\u001f\u007f]/.test(e.identifier)||(!e.holder&&data.methodType!=='coins'&&data.detailKind!=='poppo')){missing.push({id:e.id,name:e.name,reason:'Dados de recebimento ausentes'});continue}
   if(rateInt!==null&&!['USD','BRL'].includes(e.currency)){missing.push({id:e.id,name:e.name,reason:'Moeda não conversível nesta lista'});continue}
   const currency=rateInt!==null?'BRL':e.currency,key=e.beneficiaryId+'|'+currency;
   let g=groups.get(key);
   if(!g){g={name:e.name,holder:e.holder,identifier:e.identifier,type:e.identifierType,currency,amount:0n,usd:0n,brl:0n,count:0,advanceCount:0,unassessedCount:0,ids:[]};groups.set(key,g)}
   const a=cents(e.balance);if(rateInt!==null&&e.currency==='USD')g.usd+=a;else if(rateInt!==null)g.brl+=a;else g.amount+=a;
   g.count++;if(e.advance)g.advanceCount++;if(e.workState==='pending')g.unassessedCount++;g.ids.push(e.id);
 }
 const entries=[...groups.values()];const totals=new Map();
 for(const g of entries){if(rateInt!==null)g.amount=g.brl+(g.usd*rateInt+500000n)/1000000n;totals.set(g.currency,(totals.get(g.currency)||0n)+g.amount)}
 if(entries.some(g=>g.amount<=0n))throw Error('Uma conversão resultou em zero. Revise a taxa ou os valores.');
 const lines=['📋 *SOLICITAÇÃO DE PAGAMENTOS — TLA*','💳 *Método:* '+safe(data.method),'📅 Vencimentos '+(data.until?(data.from?day(data.from)+' a ':'até ')+day(data.until):(data.from?'desde '+day(data.from):'sem limite')),'Saldos selecionados; antecipações identificadas abaixo.'];
 if(rateInt!==null)lines.push('Taxa acordada: 1 USD = '+safe(rate.replace('.',','))+' BRL');
 lines.push('');
 entries.forEach((g,i)=>{lines.push(String(i+1).padStart(2,'0')+'. *'+safe(g.name)+' — '+fmt(g.amount,g.currency)+'*');if(g.holder&&data.methodType!=='coins'&&data.detailKind!=='poppo')lines.push('Titular: '+safe(g.holder));lines.push((data.detailKind==='pix'?'Chave PIX ('+safe(g.type)+')':safe(g.type||'Identificador'))+': '+String(g.identifier));if(g.count>1)lines.push('Lançamentos: '+g.count);if(g.advanceCount)lines.push('Atenção: '+g.advanceCount+' pagamento(s) antecipado(s)'+(g.unassessedCount?' · '+g.unassessedCount+' por avaliar (valor previsto)':''));if(rateInt!==null&&g.usd>0n)lines.push('Origem: '+fmt(g.usd,'USD')+(g.brl>0n?' + '+fmt(g.brl,'BRL'):''));lines.push('')});
 lines.push('*TOTAL A PAGAR:* '+[...totals].map(([c,n])=>fmt(n,c)).join(' + '),'Beneficiários: '+new Set(entries.flatMap(g=>g.ids.map(id=>data.rows.find(x=>x.id===id).beneficiaryId))).size+' · Pagamentos agrupados: '+entries.length,'Por favor, confirmar os pagamentos realizados.');
 return {text:entries.length?lines.join('\n'):'',missing,beneficiaries:new Set(entries.flatMap(g=>g.ids.map(id=>data.rows.find(x=>x.id===id).beneficiaryId))).size,totals:[...totals].map(([c,n])=>fmt(n,c)),entries:entries.length,ids:entries.flatMap(g=>g.ids)};
}
