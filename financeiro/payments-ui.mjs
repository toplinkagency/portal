import {foldPanel,foldFilters,bindDisclosure,openSection} from './layout-ui.mjs';
import {enhanceFinanceDate} from './date-ui.mjs';
import {buildPaymentList} from './payment-list.mjs';
import {original,addDays,dateLabel} from './expense-domain.mjs';
const types={pix:'Chave PIX',revolut:'Revtag ou identificador',paypal:'Email PayPal',wise:'Email ou identificador Wise',mbway:'Telefone com código internacional',bank:'IBAN ou conta bancária',poppo:'ID Poppo',custom:'Identificador de recebimento'};
export function paymentsUi({api,el,button,field,fields,form,openDialog,getState,notify,guard,denied}){
 let list=null,selected=new Set(),rate='',method='',until='',from='',token=0,preview=null;
 function reset(){token++;list=null;selected.clear();rate='';method='';until='';from='';preview=null}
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
   const s=getState();if(!until)until=s.today;
   if(!method)method=s.methods.find(m=>m.active&&m.detailKind==='pix')?.id||'';
   root.append(el('h2','Lista de pagamentos · WhatsApp'),el('p','Selecione vencimentos, incluindo atrasados, e confira os destinatários antes de copiar. A lista não registra pagamentos.','muted'));
   const controls=el('div',undefined,'panel');root.append(controls);
   const add=(label,type,value,opts)=>{const l=el('label',label),n=el(opts?'select':'input');if(opts){for(const [v,t] of opts){const o=el('option',t);o.value=v;n.append(o)}}else n.type=type;n.value=value;l.append(n);controls.append(l);if(type==='date'&&!opts)enhanceFinanceDate(n);return n};
   const m=add('Método','text',method,[['','Selecione'],...s.methods.filter(x=>x.active).map(x=>[x.id,x.name])]),end=add('Vencimento até','date',until),start=add('Vencimento desde (opcional)','date',from);
   const invalidate=()=>{token++;list=null;selected.clear();method=m.value;until=end.value;from=start.value;rate='';rerender()};
   m.onchange=end.onchange=start.onchange=invalidate;
   controls.append(button('Até hoje · inclui atrasos',()=>{until=s.today;from='';list=null;selected.clear();rerender()}),button('Próximos 7 dias · inclui atrasos',()=>{until=addDays(s.today,7);from='';list=null;selected.clear();rerender()}));
   const generate=button('Gerar lista',async()=>{if(!end.reportValidity()||!start.reportValidity())return;const stamp=++token;generate.disabled=true;try{const next=await api.paymentList(method,until,from||null);if(stamp!==token||!guard()||!controls.isConnected)return;list=next;selected=new Set(next.rows.filter(x=>x.identifier).map(x=>x.id));rerender()}catch(e){if(stamp===token&&guard()&&!denied(e))notify(e.message||'Falha ao carregar.')}finally{generate.disabled=false}},'primary');generate.disabled=!method||!until;controls.append(generate);foldPanel(controls,'whatsapp-filters','filter',{title:'Filtros e geração da lista',initialOpen:true});
   if(!list)return;
   if(!list.rows.length){root.append(el('p','Nenhuma obrigação avaliada, em aberto e já pagável neste período.','muted'));return}
   const table=el('section',undefined,'panel');root.append(table);
   const missing=list.rows.filter(x=>!x.identifier);table.append(el('h3',list.rows.length+' lançamento(s) · '+missing.length+' sem dados'));const selection=el('section');
   const update=()=>{try{const result=buildPaymentList(list,[...selected],rate);preview.value=result.text;warning.textContent=result.missing.length?result.missing.length+' selecionado(s) excluído(s) por dados ou moeda incompatíveis.':'';copy.disabled=!result.text;resultIds=result.ids}catch(e){preview.value='';warning.textContent=e.message;copy.disabled=true;resultIds=[]}};
   let resultIds=[];
   for(const e of list.rows){const l=el('label',undefined,'payment-select'),n=el('input');n.type='checkbox';n.checked=selected.has(e.id);n.disabled=!e.identifier;const d=el('span',e.name+(e.source==='prize'?' · Prêmio':' · Remuneração')+' · '+original(e.balance,e.currency)+' · '+dateLabel(e.dueDate)+(e.identifier?'':' · Cadastre os dados de recebimento'));l.append(n,d);selection.append(l);n.onchange=()=>{if(n.checked)selected.add(e.id);else selected.delete(e.id);update()}}
   table.append(foldPanel(selection,'whatsapp-selection','receipt',{title:'Selecionar pagamentos',initialOpen:true}));
   if(list.detailKind==='pix'){const l=el('label','Taxa BRL por USD (opcional · converte USD e agrupa em BRL)'),n=el('input');n.inputMode='decimal';n.value=rate;n.placeholder='Sem conversão';l.append(n);table.append(l);n.oninput=()=>{rate=n.value;update()}}
   const warning=el('p','','danger');table.append(warning);
   preview=el('textarea');preview.readOnly=true;preview.rows=12;preview.setAttribute('aria-label','Prévia WhatsApp');const previewPanel=el('section');previewPanel.append(preview);table.append(foldPanel(previewPanel,'whatsapp-preview','message',{title:'Prévia WhatsApp',initialOpen:true}));
   const copy=button('Copiar para WhatsApp',async()=>{if(!confirm('Confirma que a empresa destinatária está autorizada a receber estes dados? Verifique titular, chave, moeda e valores.'))return;
      const before=preview.value,stamp=++token,chosen=[...selected],chosenRate=rate;copy.disabled=true;
      try{const fresh=await api.paymentList(method,until,from||null);if(stamp!==token||!guard()||!table.isConnected)return;const next=buildPaymentList(fresh,chosen,chosenRate);if(rate!==chosenRate||JSON.stringify([...selected])!==JSON.stringify(chosen)){notify('A seleção mudou. Gere a lista novamente.');return}if(next.text!==before){list=fresh;selected=new Set(chosen.filter(id=>fresh.rows.some(x=>x.id===id&&x.identifier)));rerender();notify('A lista mudou. Confira a nova prévia antes de copiar.');return}
       try{await navigator.clipboard.writeText(before);if(stamp===token&&guard())notify('Lista copiada. Cole no WhatsApp.')}catch{if(stamp===token&&guard()){openSection(preview);preview.focus();preview.select();notify('Selecione e copie manualmente o texto da prévia.')}}}
      catch(e){if(stamp===token&&guard()&&!denied(e))notify(e.message||'Falha ao validar a lista.')}
      finally{if(stamp===token&&guard())copy.disabled=!preview.value}
   },'primary');table.append(copy,el('p','A cópia contém dados pessoais. Compartilhe apenas com o prestador autorizado. Não marque como pago até receber confirmação.','muted'));update();
 }
 return {openProfile,profilePayload,render,reset};
}
