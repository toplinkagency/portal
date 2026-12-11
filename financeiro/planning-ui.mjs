import {amountInput,rateInput,previewUsd,addDays,sumUsd,dateLabel,bindCoinsInput,formatCoinsInput} from './expense-domain.mjs';
export function planningUi({api,denied,el,button,fields,form,openDialog,getState}){
 let monthCache=null,token=0;let rows=[],mode='create',month='',ben='',reason='',repeatCount=3,template=null;
 const make=(parent,label,type,value,options=null)=>{const l=el('label',label),n=el(options?'select':'input');if(options){for(const [v,t] of options){const o=el('option',t);o.value=v;n.append(o)}}else n.type=type;n.value=value??'';l.append(n);parent.append(l);return n};
 const opts=(kind,current)=>{const b=getState().beneficiaries.find(x=>x.id===ben),ids=kind==='categories'?(b?.categoryIds||[b?.categoryId]):kind==='methods'?(b?.methodIds||[b?.methodId]):null;return [['','Selecione'],...getState()[kind].filter(x=>x.active&&(!ids||ids.includes(x.id)||x.id===current)).map(x=>[x.id,x.name])]};
 const lastDay=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).getUTCDate();
 const shift=(d,m)=>m+'-'+String(Math.min(+d.slice(-2),lastDay(m))).padStart(2,'0');
 const blank=day=>{const s=getState(),b=s.beneficiaries.find(x=>x.id===ben),m=s.methods.find(x=>x.id===b?.methodId),cur=m?.type==='coins'?'COINS':'USD';return {activityDate:day,categoryId:(b?.categoryIds||[b?.categoryId]).filter(id=>s.categories.some(c=>c.id===id&&c.active)).length===1?(b?.categoryIds||[b?.categoryId]).find(id=>s.categories.some(c=>c.id===id&&c.active)):'',methodId:b?.methodId??'',purpose:'',eventReference:'',currency:cur,rate:cur==='COINS'?s.settings.coinsPerUsd:'1',planned:'',payableDate:addDays(day,s.settings.payableAfterDays),dueDate:addDays(day,s.settings.dueAfterDays)}};
 const fromExpense=(e,day,edit)=>({...blank(day),...(edit?{id:e.id,version:e.version}:{}),categoryId:e.categoryId,methodId:e.methodId,purpose:e.purpose,eventReference:e.eventReference??'',currency:e.currency,rate:edit?e.rate:e.currency==='COINS'?getState().settings.coinsPerUsd:e.rate,planned:e.planned==null?'':e.currency==='COINS'?e.planned.split('.')[0]:e.planned,payableDate:edit?e.payableDate:addDays(day,getState().settings.payableAfterDays),dueDate:edit?e.dueDate:addDays(day,getState().settings.dueAfterDays)});
 function open(initial={}){
   monthCache=null;token++;rows=[];template=null;mode='create';month=initial.month||getState().today.slice(0,7);ben=initial.beneficiary||'';reason='';openDialog('plan',null,'Novo lançamento / planejamento');draw();
 }
 function draw(){
   fields.replaceChildren();const state=getState(),header=el('div',undefined,'expense-filters');fields.append(header);
   const person=make(header,'Beneficiário','text',ben,opts('beneficiaries')),period=make(header,'Mês de referência','month',month),action=make(header,'Operação','text',mode,[['create','Criar planejamento'],['recurring','Recorrência mensal · mesmo valor'],['edit','Editar futuras em lote'],['cancel','Cancelar ocorrências']]);
   const reset=()=>{ben=person.value;month=period.value;mode=action.value;monthCache=null;token++;rows=[];template=null;reason='';draw()};
   person.onchange=period.onchange=action.onchange=reset;
   if(!ben||!month){fields.append(el('p','Selecione beneficiário e mês.','muted'));return}
   const controls=el('div',undefined,'actions');fields.append(controls);
   const cacheKey=ben+'|'+month;
   if(!monthCache||monthCache.key!==cacheKey){const message=el('p','Carregando ocorrências do mês…','muted');fields.append(message);const ticket=++token;const prev=addDays(month+'-01',-1).slice(0,7);void Promise.all([api.expensePage({view:'expenses',month,beneficiary:ben,query:'',limit:100}),api.expensePage({view:'expenses',month:prev,beneficiary:ben,query:'',limit:100})]).then(([a,b])=>{if(ticket!==token||!message.isConnected)return;if(a.next||b.next){message.textContent='Mais de 100 ocorrências num mês. Utilize Lançamentos para edição individual.';return}monthCache={key:cacheKey,current:a.items,previous:b.items};draw()}).catch(e=>{if(ticket===token&&message.isConnected&&!denied(e)){message.textContent='Não foi possível carregar o mês.';fields.append(button('Tentar novamente',draw))}});return}
   const inMonth=monthCache.current;
   if(mode==='recurring'){
     if(!rows.length)rows=[blank(month+'-01')];
     const n=make(controls,'Quantidade de meses (1–12)','number',repeatCount);n.min='1';n.max='12';n.step='1';n.oninput=()=>{repeatCount=Number(n.value);updateRecurringSummary()};
     fields.append(el('p','Defina uma ocorrência modelo. O mesmo valor, método e finalidade serão repetidos em cada mês; datas inexistentes usam o último dia.','muted'));
   }else if(mode==='create'){
     template=template||blank(month+'-01');
     controls.append(button('Duplicar mês anterior',()=>{const prev=addDays(month+'-01',-1).slice(0,7);const source=monthCache.previous.filter(e=>!e.reason?.startsWith('Cancelado ·'));if(source.length>31){alert('Mais de 31 ocorrências; divida o planejamento.');return}if(rows.length&&!confirm('Substituir as linhas ainda não salvas?'))return;rows=source.map(e=>fromExpense(e,shift(e.activityDate,month),false));if(rows.length)template={...rows[0]};draw()}));
     const common=el('section',undefined,'panel');common.append(el('h3','Dados comuns do lançamento'),el('p','Preencha uma vez e selecione as datas. Valores personalizados por ocorrência são preservados.','muted'));fields.append(common);
     const apply=(k,v)=>{const old=template[k];template[k]=v;for(const r of rows)if(r[k]===old)r[k]=v};
     const commonField=(k,label,options=null)=>{const n=make(common,label,'text',template[k],options);n.onchange=()=>{apply(k,n.value);draw()};return n};
     commonField('purpose','Responsabilidade / Tarefa');commonField('eventReference','Evento ou referência');commonField('categoryId','Categoria',opts('categories',template.categoryId));
     const m=commonField('methodId','Método',opts('methods',template.methodId));m.onchange=()=>{apply('methodId',m.value);const c=state.methods.find(x=>x.id===m.value)?.type==='coins'?'COINS':'USD';if(template.currency!==c){apply('planned','');apply('currency',c);apply('rate',c==='COINS'?state.settings.coinsPerUsd:'1')}draw()};
     const salary=commonField('planned','Salário comum (opcional)');salary.parentElement.classList.add('finance-salary');if(template.currency==='COINS'){salary.inputMode='numeric';salary.value=formatCoinsInput(salary.value);bindCoinsInput(salary,()=>true)}else salary.inputMode='decimal';salary.onchange=()=>{apply('planned',salary.value);draw()};
     const advanced=el('details',undefined,'panel finance-advanced');advanced.append(el('summary','Configurações avançadas'));const currencies=state.methods.find(x=>x.id===template.methodId)?.type==='coins'?[['COINS','Coins']]:[['USD','USD'],['BRL','BRL'],['EUR','EUR']];const cur=commonField('currency','Moeda',currencies);cur.onchange=()=>{if(template.currency!==cur.value){apply('planned','');apply('currency',cur.value);apply('rate',cur.value==='USD'?'1':cur.value==='COINS'?state.settings.coinsPerUsd:'')}draw()};const rate=commonField('rate','Taxa: 1 USD = X unidades');advanced.append(cur.parentElement,rate.parentElement);common.append(advanced);
     const calendar=el('section',undefined,'panel finance-date-picker');calendar.append(el('h3','Datas de trabalho'),el('p','Selecione várias datas; os dados comuns são aplicados automaticamente.','muted'));
     const dateGrid=el('div',undefined,'finance-calendar-grid');calendar.append(dateGrid);for(const w of ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'])dateGrid.append(el('small',w));
     const first=(new Date(month+'-01T00:00:00Z').getUTCDay()+6)%7;for(let i=0;i<first;i++)dateGrid.append(el('span'));
     function addDate(day){if(rows.length>=31||rows.some(r=>r.activityDate===day))return;rows.push({...template,activityDate:day,payableDate:addDays(day,state.settings.payableAfterDays),dueDate:addDays(day,state.settings.dueAfterDays)});rows.sort((a,b)=>a.activityDate.localeCompare(b.activityDate))}
     for(let i=1;i<=lastDay(month);i++){const day=month+'-'+String(i).padStart(2,'0'),on=rows.some(r=>r.activityDate===day);const b=button(String(i),()=>{if(on)rows=rows.filter(r=>r.activityDate!==day);else addDate(day);draw()});b.setAttribute('aria-label',dateLabel(day));b.setAttribute('aria-pressed',String(on));dateGrid.append(b)}
     const shortcuts=el('div',undefined,'actions');shortcuts.append(button('Selecionar domingos',()=>{for(let i=1;i<=lastDay(month);i++){const day=month+'-'+String(i).padStart(2,'0');if(new Date(day+'T00:00:00Z').getUTCDay()===0)addDate(day)}draw()}),button('Limpar datas',()=>{if(!rows.length||confirm('Limpar as ocorrências ainda não salvas?')){rows=[];draw()}}));calendar.append(shortcuts);fields.append(calendar);
     if(rows.length>1){const common=el('section',undefined,'panel');common.append(el('h3','Preencher todas as datas'),el('p','Edite a primeira ocorrência e aplique os campos comuns às restantes. Datas e prazos individuais são preservados.','muted'),button('Aplicar dados da primeira ocorrência',()=>{if(!confirm('Aplicar finalidade, evento, categoria, método e salário da primeira ocorrência às demais?'))return;const {purpose,eventReference,categoryId,methodId,currency,rate,planned}=rows[0];for(let i=1;i<rows.length;i++)Object.assign(rows[i],{purpose,eventReference,categoryId,methodId,currency,rate,planned});draw()}));fields.append(common)}
     if(inMonth.length)fields.append(el('p','Já existem '+inMonth.length+' ocorrências neste mês. Revise para evitar lançar o mesmo compromisso novamente.','muted'));
     fields.append(el('p','Na duplicação, datas inexistentes são ajustadas ao último dia do mês; revise taxas, datas e valores.','muted'));
   }else{
     controls.append(button('Carregar ocorrências elegíveis',()=>{rows=inMonth.filter(e=>e.workState==='pending'&&!e.payments.length&&(mode==='cancel'||e.activityDate>=state.today)).slice(0,31).map(e=>fromExpense(e,e.activityDate,true));draw()}));
     const r=make(fields,'Motivo obrigatório','text',reason);r.maxLength=1000;r.oninput=()=>reason=r.value;
     fields.append(el('p','Ocorrências avaliadas ou com histórico de pagamentos ficam protegidas.','muted'));
   }
   const total=el('p','','muted');fields.append(total);
   const updateRecurringSummary=()=>updateTotal();
   const updateTotal=()=>{try{let count=0;const items=(mode==='recurring'?expanded():rows).map(r=>{const a=amountInput(r.planned,r.currency,true);if(a!==null)count++;return {v:a==null?'0':decimalUsd(a,rateInput(r.rate,r.currency))}});total.textContent=items.length+' ocorrências · '+count+' com valor · Previsto '+sumUsd(items,'v')}catch{total.textContent='Revise os valores e taxas para calcular o total.'}};
   rows.forEach((r,i)=>{
     const p=el('section',undefined,'panel');fields.append(p);const h=el('div',undefined,'panel-head');h.append(el('h3',mode==='recurring'?'Ocorrência modelo':'Ocorrência '+(i+1)+' · '+dateLabel(r.activityDate)));if(mode!=='recurring')h.append(button('Remover da seleção',()=>{rows.splice(i,1);draw()}));p.append(h);
     if(mode==='cancel'){p.append(el('p',dateLabel(r.activityDate)+' · '+r.purpose));return}
     const bind=(key,label,type='text',options=null)=>{const n=make(p,label,type,r[key],options);n.oninput=()=>{r[key]=n.value;updateTotal()};return n};
     const d=bind('activityDate','Data','date');d.min=month+'-01';d.max=month+'-'+lastDay(month);d.onchange=()=>{if(d.value){r.activityDate=d.value;r.payableDate=addDays(d.value,state.settings.payableAfterDays);r.dueDate=addDays(d.value,state.settings.dueAfterDays);draw()}};
     bind('purpose','Responsabilidade / Tarefa');bind('eventReference','Evento ou referência');bind('categoryId','Categoria','text',opts('categories',r.categoryId));
     const method=bind('methodId','Método','text',opts('methods',r.methodId));
     method.onchange=()=>{r.methodId=method.value;r.currency=state.methods.find(x=>x.id===r.methodId)?.type==='coins'?'COINS':'USD';r.rate=r.currency==='COINS'?state.settings.coinsPerUsd:'1';draw()};
     const currencies=state.methods.find(x=>x.id===r.methodId)?.type==='coins'?[['COINS','Coins']]:[['USD','USD'],['BRL','BRL'],['EUR','EUR']];
     const cur=bind('currency','Moeda','text',currencies);cur.onchange=()=>{r.currency=cur.value;r.rate=cur.value==='USD'?'1':cur.value==='COINS'?state.settings.coinsPerUsd:'';draw()};
     const rate=bind('rate','Taxa: 1 USD = X unidades');const salary=bind('planned','Salário atribuído (opcional)');salary.parentElement.classList.add('finance-salary');if(r.currency==='COINS'){salary.inputMode='numeric';salary.value=formatCoinsInput(salary.value);bindCoinsInput(salary,()=>r.currency==='COINS');salary.oninput=()=>{r.planned=formatCoinsInput(salary.value);updateTotal()}}else salary.inputMode='decimal';const payable=bind('payableDate','Primeiro dia pagável','date'),due=bind('dueDate','Vencimento','date');const advanced=el('details',undefined,'panel finance-advanced');advanced.append(el('summary','Configurações avançadas'),cur.parentElement,rate.parentElement,payable.parentElement,due.parentElement);p.append(advanced);if(mode==='create'){const custom=el('details',undefined,'panel finance-advanced');custom.append(el('summary','Personalizar ocorrência'));for(const child of [...p.children].filter(x=>x!==h&&x!==salary.parentElement))custom.append(child);p.append(custom)}
   });updateTotal();
 }
 function decimalUsd(a,r){const toInt=s=>{const [w,f='']=s.split('.');return BigInt(w+f.padEnd(6,'0'))};const n=toInt(a),d=toInt(r),v=(n*10n**18n+d/2n)/d;return (v/10n**18n)+'.'+(v%10n**18n).toString().padStart(18,'0')}
 function expanded(){if(!Number.isInteger(repeatCount)||repeatCount<1||repeatCount>12)throw Error('Selecione de 1 a 12 meses.');const r=rows[0];if(!r)return [];const offset=(d)=>Math.round((Date.parse(d+'T00:00:00Z')-Date.parse(r.activityDate+'T00:00:00Z'))/86400000);return Array.from({length:repeatCount},(_,i)=>{const m=new Date(Date.UTC(+month.slice(0,4),+month.slice(5,7)-1+i,1)).toISOString().slice(0,7);const d=shift(r.activityDate,m);return {...r,activityDate:d,payableDate:addDays(d,offset(r.payableDate)),dueDate:addDays(d,offset(r.dueDate))}})}
 function payload(){
   if(!ben||!month||!rows.length)throw Error('Adicione ao menos uma ocorrência.');
   if(['edit','cancel'].includes(mode)&&!reason.trim())throw Error('Informe o motivo.');
   const result=(mode==='recurring'?expanded():rows).map(r=>{if(mode==='cancel')return {id:r.id,version:r.version};if((mode!=='recurring'&&!r.activityDate.startsWith(month))||!r.categoryId||!r.methodId||!r.purpose.trim())throw Error('Confira data, finalidade, categoria e método de todas as linhas.');return {...r,planned:amountInput(r.planned,r.currency,true),rate:rateInput(r.rate,r.currency)}});
   return {action:mode,values:{beneficiaryId:ben,month,reason,rows:result}};
 }
 return {open,payload,reset:()=>{token++;monthCache=null;rows=[];ben='';month='';reason='';repeatCount=3;template=null}};
}
