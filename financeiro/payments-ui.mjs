import {foldPanel,foldFilters,bindDisclosure,openSection} from './layout-ui.mjs';
import {enhanceFinanceDate,setFinanceDate} from './date-ui.mjs';
import {buildPaymentList,summarizePaymentBalances,paymentStatusOptions,paymentStatusMatches,readyPaymentIds} from './payment-list.mjs';
import {original,addDays,dateLabel} from './expense-domain.mjs';
const types={pix:'Chave PIX',revolut:'Revtag ou identificador',paypal:'Email PayPal',wise:'Email ou identificador Wise',mbway:'Telefone com código internacional',bank:'IBAN ou conta bancária',poppo:'ID Poppo',custom:'Identificador de recebimento'};
export function paymentsUi({api,el,button,field,fields,form,openDialog,getState,notify,guard,denied}){
 let list=null,selected=new Set(),rate='',method='',until='',from='',statusFilter='all',token=0,preview=null,firstLoad=true;
 function reset(){token++;list=null;selected.clear();rate='';method='';until='';from='';statusFilter='all';preview=null;firstLoad=true}
 function openProfile(b){
   const s=getState();openDialog('profile',b,'Dados de recebimento · '+b.name);
   const linked=new Set([...(b.methodIds||[b.methodId]),...(b.profileMethods||[])]);const options=s.methods.filter(m=>linked.has(m.id)&&(m.active||(b.profileMethods||[]).includes(m.id)));
   field('profileMethod','Método','',[['','Selecione'],...options.map(m=>[m.id,m.name+((b.profileMethods||[]).includes(m.id)?' · cadastrado':'' )])]);
   const selector=form.elements.profileMethod,body=el('div');fields.append(body);
   const submit=form.querySelector('[type=submit]');submit.disabled=true;
   const load=async()=>{const id=selector.value,stamp=++token;submit.disabled=true;body.replaceChildren();if(!id)return;body.append(el('p','Carregando…','muted'));
     try{const response=await api.profile('read',b.id,id,null,{});if(stamp!==token||!guard()||!body.isConnected)return;body.replaceChildren();const m=options.find(x=>x.id===id),p=response.profile;
       const add=(name,label,value,opts)=>{const l=el('label',label),n=el(opts?'select':'input');n.name=name;n.autocomplete='off';if(opts){for(const x of opts){const o=el('option',x);o.value=x;n.append(o)}}else{n.type='text';n.maxLength=name==='holder'?150:300}n.value=value??'';n.required=name==='identifier'||(name==='holder'&&m.detailKind!=='poppo');l.append(n);body.append(l);return n};
       if(m.detailKind==='pix')add('identifierType','Tipo de chave',p?.identifierType||'CPF',['CPF','CNPJ','Email','Telefone','Aleatória']);
       add('identifier',types[m.detailKind]||types.custom,p?.identifier??(m.detailKind==='poppo'?b.poppo:''));
       if(m.type!=='coins')add('holder','Titular',p?.holder??'');add('extra','Informação complementar · privada',p?.extra??'');
       const version=el('input');version.type='hidden';version.name='profileVersion';version.value=p?.version??'';body.append(version);
       const action=el('input');action.type='hidden';action.name='profileAction';action.value='save';body.append(action);
       if(p)body.append(button('Excluir dados deste método',()=>{if(confirm('Excluir os dados de recebimento deste método?')){action.value='delete';for(const n of body.querySelectorAll('input,select'))n.required=false;form.requestSubmit();action.value='save'}}));
       submit.disabled=!b.active||!m.active; if(p&&(!b.active||!m.active)){body.append(el('p','Registro arquivado. A edição está bloqueada.','muted'));body.querySelector('button').onclick=()=>{};body.querySelector('button').disabled=true}
     }catch(e){if(stamp!==token||!guard()||!body.isConnected)return;body.replaceChildren(el('p',e.message||'Não foi possível carregar.','danger'));if(denied(e))return;body.append(button('Tentar novamente',()=>void load()))}
   };
   selector.onchange=()=>void load();
   if(options.some(m=>m.id===b.methodId)){selector.value=b.methodId;void load()}
 }
 function profilePayload(values){return {action:values.profileAction,method:values.profileMethod,version:values.profileVersion||null,values:values.profileAction==='delete'?{}:{identifierType:values.identifierType||'Identificador',identifier:values.identifier,holder:values.holder??'',extra:values.extra}}}
 function render(root,rerender){
   const s=getState();
   const activeMethods=s.methods.filter(m=>m.active);if(!method)method=activeMethods.find(m=>m.detailKind==='pix')?.id||activeMethods[0]?.id||'';
   root.append(el('h2','Lista de pagamentos · WhatsApp'),el('p','Lançamentos com saldo positivo, inclusive futuros e por avaliar. Antecipações exigem seleção explícita; a lista não registra pagamentos.','muted'));
   const controls=el('div',undefined,'panel expense-filters');root.append(controls);
   const add=(label,type,value,opts)=>{const l=el('label',label),n=el(opts?'select':'input');if(opts){for(const [v,t] of opts){const o=el('option',t);o.value=v;n.append(o)}}else n.type=type;n.value=value;l.append(n);controls.append(l);if(type==='date'&&!opts)enhanceFinanceDate(n);return n};
   const m=add('Método','text',method,[['','Selecione'],...(activeMethods.length?[['all','Todos os métodos']]:[]),...activeMethods.map(x=>[x.id,x.name])]),end=add('Vencimento até (vazio: sem limite)','date',until),start=add('Vencimento desde (opcional)','date',from);
   const statusBar=el('div',undefined,'finance-payment-status-filter');statusBar.setAttribute('role','group');statusBar.setAttribute('aria-label','Estado dos pagamentos');controls.append(statusBar);
   const actions=el('div',undefined,'finance-payment-presets');controls.append(actions);
   const feedback=el('p','','muted');feedback.setAttribute('role','status');controls.append(feedback);
   const resultRoot=el('section',undefined,'finance-payment-results');root.append(resultRoot);
   const sync=()=>{method=m.value;until=end.value;from=start.value};
   const invalidate=()=>{token++;list=null;selected.clear();sync();rate='';resultRoot.replaceChildren();feedback.textContent='Filtros alterados. Gere a lista para atualizar os resultados.';generate.disabled=!method};
   m.onchange=invalidate;end.addEventListener('input',invalidate);start.addEventListener('input',invalidate);end.addEventListener('change',invalidate);start.addEventListener('change',invalidate);controls.addEventListener('input',event=>{if(event.target.matches('.finance-date-text'))invalidate()});
   const load=async()=>{sync();if(!method||!end.reportValidity()||!start.reportValidity())return;if(from&&until&&from>until){feedback.textContent='A data inicial não pode ser posterior à data final.';return}
     firstLoad=false;const stamp=++token;list=null;selected.clear();resultRoot.replaceChildren();generate.disabled=true;feedback.textContent='Carregando pagamentos…';
     try{const next=method==='all'?{all:true,groups:await Promise.all(activeMethods.map(async item=>{const data=await api.paymentList(item.id,until||null,from||null,true);const rows=data.rows.filter(x=>paymentStatusMatches(x,statusFilter,data.today||s.today));return {id:item.id,name:item.name,count:rows.length,missing:rows.filter(x=>!x.identifier).length,advance:rows.filter(x=>x.advance).length,totals:summarizePaymentBalances(rows)}}))}:await api.paymentList(method,until||null,from||null,true);if(stamp!==token||!guard()||!controls.isConnected)return;if(!next.all)next.rows=next.rows.filter(x=>paymentStatusMatches(x,statusFilter,next.today||s.today));list=next;selected=new Set(readyPaymentIds(next.rows||[]));rerender()}
     catch(e){if(stamp===token&&guard()&&!denied(e)){feedback.textContent=e.message||'Falha ao carregar. Tente novamente.';notify(feedback.textContent)}}
     finally{if(stamp===token&&controls.isConnected)generate.disabled=!method}
   };
   for(const [value,title] of paymentStatusOptions){const b=button(title,()=>{statusFilter=value;invalidate();for(const n of statusBar.querySelectorAll('button'))n.setAttribute('aria-pressed',String(n===b));void load()},undefined,value==='all'?'layers':value==='overdue'?'clock':value==='payable'?'wallet':value==='advance'?'calendar':'receipt');b.setAttribute('aria-pressed',String(statusFilter===value));statusBar.append(b)}
   const preset=(date)=>{setFinanceDate(end,date);setFinanceDate(start,'');invalidate();void load()};
   actions.append(button('Em atraso',()=>preset(addDays(s.today,-1)),undefined,'clock'),button('Até hoje · inclui atrasos',()=>preset(s.today),undefined,'calendar'),button('Próximos 7 dias · inclui atrasos',()=>preset(addDays(s.today,7)),undefined,'calendar'),button('Próximos 30 dias · inclui atrasos',()=>preset(addDays(s.today,30)),undefined,'calendar'),button('Todas as pendências',()=>preset(''),undefined,'layers'));
   const generate=button('Gerar lista',load,'primary','receipt');generate.disabled=!method;actions.append(generate);
   const filterPanel=foldPanel(controls,'whatsapp-filters','filter',{title:'Filtros e geração da lista',initialOpen:true});filterPanel.classList.add('finance-payment-filter');
   if(!list){feedback.textContent='Selecione o método e gere a lista.';if(firstLoad&&method){firstLoad=false;queueMicrotask(()=>{if(controls.isConnected&&guard())void load()})}return}
   if(list.all){const panel=el('section',undefined,'panel');resultRoot.append(panel);panel.append(el('h3','Pendências por método'),el('p','Para proteger os dados de recebimento, selecione um método antes de copiar a lista.','muted'));if(!list.groups.some(g=>g.count))panel.append(el('p','Nenhuma pendência encontrada.','muted'));for(const group of list.groups.filter(g=>g.count)){const row=el('div',undefined,'item');const info=el('div');info.append(el('strong',group.name),el('p',group.count+' lançamento(s) · '+group.totals.join(' + ')),el('small',group.missing+' sem dados · '+group.advance+' antecipado(s)'));row.append(info,button('Ver e copiar · '+group.name,()=>{m.value=group.id;invalidate();void load()},undefined,'receipt'));panel.append(row)}return}
   if(!list.rows.length){resultRoot.append(el('p','Nenhum lançamento com saldo positivo para o método, período e estado selecionados. Lançamentos sem valor definido não podem ser incluídos na lista.','muted'));return}
   const table=el('section',undefined,'panel');resultRoot.append(table);
   const missing=list.rows.filter(x=>!x.identifier);const advances=list.rows.filter(x=>x.advance).length;table.append(el('h3',list.rows.length+' lançamento(s) · '+missing.length+' sem dados · '+advances+' antecipado(s)'));const selection=el('section');const summary=el('p','','muted');summary.setAttribute('role','status');table.append(summary);
   const update=()=>{try{const result=buildPaymentList(list,[...selected],rate);preview.value=result.text;summary.textContent=result.ids.length+' lançamento(s) · '+result.beneficiaries+' beneficiário(s) selecionado(s)'+(result.totals.length?' · '+result.totals.join(' + '):'');warning.textContent=result.missing.length?result.missing.length+' selecionado(s) excluído(s) por dados ou moeda incompatíveis.':'';copy.disabled=!result.text;resultIds=result.ids}catch(e){preview.value='';warning.textContent=e.message;copy.disabled=true;resultIds=[]}};
   let resultIds=[];
   for(const e of list.rows){const l=el('label',undefined,'payment-select'),n=el('input');n.type='checkbox';n.checked=selected.has(e.id);n.disabled=!e.identifier;const d=el('span',undefined,'finance-payment-select-text');d.append(document.createTextNode(e.name+(e.source==='prize'?' · Prêmio':' · Remuneração')+' · '+original(e.balance,e.currency)+' · Vencimento '+dateLabel(e.dueDate)));if(e.workState==='pending')d.append(el('span','Por avaliar · valor previsto','finance-payment-badge'));if(e.advance)d.append(el('span','Antecipado'+(e.payableDate?' · pagável '+dateLabel(e.payableDate):''),'finance-payment-badge'));if(!e.identifier)d.append(el('span','Dados de recebimento ausentes','finance-payment-badge'));l.append(n,d);selection.append(l);n.onchange=()=>{if(n.checked)selected.add(e.id);else selected.delete(e.id);update()}}
   const selectionActions=el('div',undefined,'finance-payment-presets');selectionActions.append(button('Selecionar pagamentos a pagar',()=>{selected=new Set(readyPaymentIds(list.rows));rerender()},undefined,'check'),button('Selecionar antecipados',()=>{for(const x of list.rows)if(x.identifier&&x.advance)selected.add(x.id);rerender()},undefined,'calendar'),button('Limpar seleção',()=>{selected.clear();rerender()},undefined,'x'));table.append(selectionActions);
   table.append(foldPanel(selection,'whatsapp-selection','receipt',{title:'Selecionar pagamentos',initialOpen:true}));
   if(list.detailKind==='pix'){const l=el('label','Taxa BRL por USD (opcional · converte USD e agrupa em BRL)'),n=el('input');n.inputMode='decimal';n.value=rate;n.placeholder='Sem conversão';l.append(n);table.append(l);n.oninput=()=>{rate=n.value;update()}}
   const warning=el('p','','danger');table.append(warning);
   preview=el('textarea');preview.readOnly=true;preview.rows=12;preview.setAttribute('aria-label','Prévia WhatsApp');const previewPanel=el('section');previewPanel.append(preview);table.append(foldPanel(previewPanel,'whatsapp-preview','message',{title:'Prévia WhatsApp',initialOpen:true}));
   const copy=button('Copiar para WhatsApp',async()=>{if(!end.reportValidity()||!start.reportValidity()||!list||!table.isConnected)return;const early=list.rows.some(e=>selected.has(e.id)&&(e.advance||e.workState==='pending'));if(!confirm('Confirma que a empresa destinatária está autorizada a receber estes dados? Verifique titular, chave, moeda e valores.'+(early?' A seleção inclui pagamentos antecipados ou por avaliar.':'')))return;
      const before=preview.value,stamp=++token,chosen=[...selected],chosenRate=rate;const signature=data=>JSON.stringify(data.rows.filter(x=>chosen.includes(x.id)).map(x=>[x.id,x.advance,x.workState,x.payableDate,x.dueDate,x.balance,x.currency,x.identifier,x.holder]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));const beforeSignature=signature(list);copy.disabled=true;
      try{const fresh=await api.paymentList(method,until||null,from||null,true);fresh.rows=fresh.rows.filter(x=>paymentStatusMatches(x,statusFilter,fresh.today||s.today));if(stamp!==token||!guard()||!table.isConnected)return;const next=buildPaymentList(fresh,chosen,chosenRate);if(rate!==chosenRate||JSON.stringify([...selected])!==JSON.stringify(chosen)){notify('A seleção mudou. Gere a lista novamente.');return}if(next.text!==before||signature(fresh)!==beforeSignature){list=fresh;selected=new Set(chosen.filter(id=>fresh.rows.some(x=>x.id===id&&x.identifier)));rerender();notify('A lista mudou. Confira a nova prévia antes de copiar.');return}
       try{await navigator.clipboard.writeText(before);if(stamp===token&&guard())notify('Lista copiada. Cole no WhatsApp.')}catch{if(stamp===token&&guard()){openSection(preview);preview.focus();preview.select();notify('Selecione e copie manualmente o texto da prévia.')}}}
      catch(e){if(stamp===token&&guard()&&!denied(e))notify(e.message||'Falha ao validar a lista.')}
      finally{if(stamp===token&&guard())copy.disabled=!preview.value}
   },'primary');table.append(copy,el('p','A cópia contém dados pessoais. Compartilhe apenas com o prestador autorizado. Não marque como pago até receber confirmação.','muted'));update();
 }
 return {openProfile,profilePayload,render,reset};
}
