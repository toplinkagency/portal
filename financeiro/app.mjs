import {confirmationContext,attachProof,createPasswordDialog} from './critical-confirmation.mjs';
import {reportsUi} from './reports-ui.mjs';
import {paymentsUi} from './payments-ui.mjs';
import {eventsUi} from './events-ui.mjs';
import {planningUi} from './planning-ui.mjs';
import {expenseUi} from './expense-ui.mjs';
import {createFinanceApi,isDenied} from './api.mjs';
export function mount(db){
 const api=createFinanceApi(db,{scoped:true}),q=s=>document.querySelector(s),root=q('#view'),dialog=q('#editor'),form=q('#form'),fields=q('#fields'),status=q('#status'),error=q('#error'),gate=q('#gate'),content=q('#private');
 const passwordDialog=createPasswordDialog(document);
 const expenses=expenseUi({api,el:(...a)=>el(...a),button,field,fields,openDialog:openExpenseDialog,choices:(...a)=>choices(...a),getState:()=>state,notify:message,form,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false}});
 const planning=planningUi({api,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false},el:(...a)=>el(...a),button,fields,form,openDialog:openExpenseDialog,getState:()=>state});
 const events=eventsUi({api,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false},el:(...a)=>el(...a),button,field,fields,form,openDialog:openExpenseDialog,choices:(...a)=>choices(...a),getState:()=>state});
 const payments=paymentsUi({api,el:(...a)=>el(...a),button,field,fields,form,openDialog:openExpenseDialog,getState:()=>state,notify:message,guard:()=>!!state,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false}});
 const reports=reportsUi({api,updateState:show,el:(...a)=>el(...a),button,getState:()=>state,notify:message,guard:()=>!!state,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false}});
 const labels={methods:'Métodos de pagamento',categories:'Categorias',beneficiaries:'Beneficiários',settings:'Taxas, prazos e lembretes'};
 let state=null,view='payable',editing=null,busy=false,generation=0,activeUser=null,lastActivity=0,refreshing=false,pendingRefresh=false;
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 function button(text,fn,cls){const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b}
 function message(text){status.textContent=text}
 function clear(text,login=false){
   generation++;passwordDialog.clear();state=null;expenses.reset();planning.reset();events.reset();payments.reset();reports.reset();root.replaceChildren();fields.replaceChildren();status.textContent='';error.textContent='';editing=null;
   if(dialog.open)dialog.close();content.hidden=true;gate.hidden=false;q('#gate-message').textContent=text;q('#retry').hidden=login;q('#login').hidden=!login;
 }
 function show(data){if(view==='payable')reports.invalidateReminders();state=data;gate.hidden=true;content.hidden=false;render()}
 async function refresh(){
   if(refreshing||busy){pendingRefresh=true;return}refreshing=true;pendingRefresh=false;const ticket=generation;
   try{const {data,error:authError}=await db.auth.getSession();if(ticket!==generation)return;if(authError||!data?.session){activeUser=null;clear('Entre com a sua conta de Super Admin.',true);return}
     activeUser=data.session.user.id;
     // Keep the periodic authorization check, but skip a full historical transfer when unchanged.
     if(state?.revision&&!content.hidden){const rev=await api.revision();if(ticket!==generation)return;if(rev===state.revision)return}
     const next=await api.read();if(ticket!==generation)return;
     // Keep an open editor and its expected version; a conflicting save must be rejected.
     if(dialog.open){state=next;return}
     if(!state||JSON.stringify(state)!==JSON.stringify(next)||content.hidden){if(view==='payment-list')payments.reset();show(next)}
   }catch(e){if(ticket===generation)clear(e.message||'Ligação indisponível. Tente novamente.',isDenied(e))}
   finally{refreshing=false;if(pendingRefresh&&!busy)setTimeout(()=>void refresh(),0)}
 }
 function field(name,label,value,options,type='text'){
   const l=el('label',label),input=el(options?'select':'input');input.name=name;
   if(options){for(const [v,t] of options){const o=el('option',t);o.value=v;input.append(o)}}else{input.type=type;if(type==='text')input.maxLength=name==='description'?300:100;if(name==='coinsPerUsd')input.inputMode='decimal';if(['payableAfterDays','dueAfterDays','reminderLeadDays'].includes(name)){input.min='0';input.max='365';input.step='1'}}
   input.value=value??'';input.required=!['description','poppo'].includes(name);l.append(input);fields.append(l);
 }
 const choices=(k,current)=>[['','Selecione'],...state[k].filter(x=>x.active||x.id===current).map(x=>[x.id,x.name+(x.active?'':' (arquivado)')])];
 function openExpenseDialog(action,item,title,payment){editing={kind:action==='profile'?'profile':action.startsWith('event:')?'event':action==='plan'?'plan':'expense',action:action.startsWith('event:')?action.slice(6):action,item,payment,request:crypto.randomUUID(),lastPayload:null};fields.replaceChildren();error.textContent='';q('#editor-title').textContent=title;dialog.showModal()}
 function open(kind,item){
   if(busy||!state)return;editing={kind,item};fields.replaceChildren();error.textContent='';q('#editor-title').textContent=kind==='settings'?labels.settings:(item?'Editar · ':'Adicionar · ')+labels[kind];
   if(kind==='settings'){
     field('coinsPerUsd','Coins por 1 USD',item.coinsPerUsd);
     field('payableAfterDays','Primeiro dia pagável · dias após atividade',item.payableAfterDays,null,'number');
     field('dueAfterDays','Vencimento · dias após atividade',item.dueAfterDays,null,'number');
     field('reminderLeadDays','Antecedência do lembrete · dias',item.reminderLeadDays,null,'number');
     field('reminderTime','Horário do lembrete · Brasília',item.reminderTime,null,'time');
   }else{
     field('name','Nome',item?.name);
     if(kind==='methods')field('type','Tipo de valor',item?.type??'money',[['money','Monetário'],['coins','Coins']]);
     if(kind==='categories')field('description','Descrição (opcional)',item?.description);
     if(kind==='beneficiaries'){field('poppo','ID Poppo (opcional)',item?.poppo);field('categoryId','Categoria',item?.categoryId,choices('categories',item?.categoryId));field('methodId','Método habitual',item?.methodId,choices('methods',item?.methodId))}
   }
   dialog.showModal();
 }
 async function mutate(kind,action,item,values={},request=null){
   if(busy||!state)return false;
   busy=true;const ticket=++generation;const submit=form.querySelector('[type=submit]');submit.disabled=true;
   try{
     const context=confirmationContext(kind,action,item,values,request);
     if(context){let password=await passwordDialog.ask(context.operation);if(password===null||ticket!==generation){if(editing)editing.lastPayload=null;return false}let proof;try{proof=await api.confirm(context,password)}finally{password=''}if(ticket!==generation)return false;values=attachProof(kind,values,proof)}
     const next=kind==='profile'?await api.profile(action,item.id,values.method,values.version,values.values):kind==='event'?await api.event(action,request,item,values):kind==='plan'?await api.plan(action,request,values):kind==='expense'?await api.expense(action,request,item,values):kind==='settings'?await api.settings(item.version,values):await api.change(kind,action,item,values);
     if(ticket!==generation)return false;
     show(next);message('Alteração salva.');return true;
   }catch(e){
     if(ticket!==generation)return false;
     if(isDenied(e)){clear(e.message,true);return false}
     if(e.code==='40001'||e.code==='P0002'){if(dialog.open)dialog.close();busy=false;await refresh();if(state)message(e.message);return false}
     if(dialog.open){error.textContent=e.message;if(e.code==='CONFIRMATION'&&editing)editing.lastPayload=null;if(['expense','plan','event'].includes(kind)&&['22023','22P02','23503','23505'].includes(e.code))editing.lastPayload=null}else message(e.message);
     return false;
   }finally{busy=false;submit.disabled=false;if(pendingRefresh&&!refreshing)setTimeout(()=>void refresh(),0)}
 }
 function panel(kind){
   const section=el('section',undefined,'panel'),head=el('div',undefined,'panel-head');head.append(el('h2',labels[kind]),button('Adicionar',()=>open(kind,null),'primary'));section.append(head);
   for(const x of state[kind]){
     const item=el('article',undefined,'item'),info=el('div'),actions=el('div',undefined,'actions');info.append(el('h3',x.name));
     const subtitle=kind==='methods'?(x.type==='coins'?'Coins':'Monetário'):kind==='categories'?(x.description||'Sem descrição'):[state.categories.find(c=>c.id===x.categoryId)?.name,state.methods.find(m=>m.id===x.methodId)?.name,x.poppo&&'ID '+x.poppo].filter(Boolean).join(' · ');
     info.append(el('small',subtitle),el('span',x.active?'● Ativo':'○ Arquivado','state'+(x.active?'':' archived')));
     if(kind==='beneficiaries'){info.append(el('small',(x.profileMethods?.length||0)+' método(s) com dados de recebimento'));actions.append(button('Dados de recebimento',()=>payments.openProfile(x)))}
     if(x.usage)info.append(el('small',x.usage+' referência(s) associada(s)'));
     actions.append(button('Editar',()=>open(kind,x)),button(x.active?'Arquivar':'Reativar',()=>{if(confirm(x.active?'Arquivar? Não aparecerá nas novas escolhas.':'Reativar este registro?'))void mutate(kind,x.active?'archive':'restore',x)}),button('Excluir',()=>{if(x.usage){message('Em uso. Arquive para preservar as referências.');return}if(confirm('Excluir definitivamente '+x.name+'?'))void mutate(kind,'delete',x)}));
     item.append(info,actions);section.append(item);
   }
   if(!state[kind].length)section.append(el('p','Nenhum registro encontrado.','muted'));
   return section;
 }
 function settings(){
   const p=el('section',undefined,'panel'),h=el('div',undefined,'panel-head'),s=state.settings;
   h.append(el('h2',labels.settings),button('Editar',()=>open('settings',s),'primary'));p.append(h);
   for(const [k,v] of [['Taxa Coins/USD',s.coinsPerUsd],['Primeiro dia pagável','+'+s.payableAfterDays+' dia(s)'],['Vencimento','+'+s.dueAfterDays+' dia(s)'],['Antecedência',s.reminderLeadDays+' dia(s)'],['Horário Brasília',s.reminderTime]]){const r=el('div',undefined,'item');r.append(el('span',k),el('strong',v));p.append(r)}
   p.append(el('p','As novas taxas e prazos serão aplicados somente a novos lançamentos. Os lembretes utilizam o horário configurado; consulte A pagar.','muted'));return p;
 }
 function render(){
   if(!state)return;for(const b of document.querySelectorAll('nav button')){if(b.dataset.view===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}
   root.replaceChildren();
   if(view==='settings'){const grid=el('div',undefined,'grid');grid.append(panel('methods'),panel('categories'));root.append(grid,settings());return}
   if(view==='beneficiaries'){root.append(panel('beneficiaries'));return}
   if(view==='reports'){reports.render(root,render);return}
   if(view==='events'){events.render(root,render);return}
   if(view==='payment-list'){payments.render(root,render);return}
   if(view==='payable'){reports.reminderView(root,render);root.append(button('Copiar pagamentos · WhatsApp',()=>{view='payment-list';render()},'primary'))}
   if(view==='expenses'||view==='agenda'){const tools=el('div',undefined,'actions');tools.append(button('Planejamento mensal',()=>planning.open(),'primary'));root.append(tools)}
   expenses.render(root,view,render);
 }
 form.addEventListener('submit',async e=>{e.preventDefault();if(!editing||busy)return;const {kind,item}=editing;let values=Object.fromEntries(new FormData(form));if(kind==='profile'){try{const p=payments.profilePayload(values);if(await mutate(kind,p.action,item,p))dialog.close()}catch(e){error.textContent=e.message}return}if(kind==='event'){try{values=events.payload(editing.action,item,editing.payment,values);const serialized=JSON.stringify(values);if(editing.lastPayload&&editing.lastPayload!==serialized)throw Error('Dados alterados após tentativa. Confira o histórico antes de repetir.');if(!editing.lastPayload&&['movement','reverse','budget','sponsor_edit','allocation_edit','payout'].includes(editing.action)&&!confirm('Confirmar esta alteração financeira?'))return;editing.lastPayload=serialized;if(await mutate(kind,editing.action,item,values,editing.request))dialog.close()}catch(e){error.textContent=e.message}return}if(kind==='plan'){try{const p=planning.payload();const serialized=JSON.stringify(p);if(editing.lastPayload&&editing.lastPayload!==serialized)throw Error('Dados alterados após tentativa. Confira o histórico antes de repetir.');if(!editing.lastPayload&&!confirm('Confirmar '+p.values.rows.length+' ocorrências?'))return;editing.lastPayload=serialized;if(await mutate(kind,p.action,null,p.values,editing.request))dialog.close()}catch(e){error.textContent=e.message}return}if(kind==='expense'){try{values=expenses.payload(editing.action,item,editing.payment,values);const serialized=JSON.stringify(values);if(editing.lastPayload&&editing.lastPayload!==serialized){error.textContent='Os dados mudaram após uma tentativa. Feche, atualize e confirme o histórico antes de tentar novamente.';return}if(!editing.lastPayload&&['pay','reverse'].includes(editing.action)&&!confirm(editing.action==='pay'?'Confirma o valor debitado, a parcela liquidada e a data? Nenhuma transferência será enviada.':'Confirma a reversão deste pagamento?'))return;editing.lastPayload=serialized;if(await mutate(kind,editing.action,item,values,editing.request))dialog.close();}catch(e){error.textContent=e.message}return}if(kind==='settings')values.coinsPerUsd=String(values.coinsPerUsd).trim().replace(',','.');if(await mutate(kind,kind==='settings'?'settings':item?'edit':'add',item,values))dialog.close()});
 q('#cancel').addEventListener('click',()=>{if(!busy)dialog.close()});
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
 dialog.addEventListener('close',()=>{if(dialog.open)return;fields.replaceChildren();form.querySelector('[type=submit]').disabled=false;editing=null});
 for(const b of document.querySelectorAll('nav button'))b.addEventListener('click',()=>{if(view==='payment-list'&&b.dataset.view!==view)payments.reset();view=b.dataset.view;status.textContent='';render()});
 q('#retry').addEventListener('click',()=>void refresh());
 db.auth.onAuthStateChange((event,session)=>{if(event==='INITIAL_SESSION')return;if(event==='SIGNED_OUT'||!session){activeUser=null;clear('Sessão encerrada. Entre pelo Admin.',true)}else if(!activeUser||session.user.id!==activeUser){activeUser=null;clear('Conta alterada. Verificando nova sessão…');setTimeout(()=>void refresh(),0)}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
 window.addEventListener('pageshow',e=>{if(e.persisted){clear('Verificando sessão…');void refresh()}});
 window.addEventListener('pagehide',()=>clear('Verificando sessão…'));
 const touch=async e=>{if(!e.isTrusted||!state||!activeUser||document.hidden||Date.now()-lastActivity<300000)return;lastActivity=Date.now();const ticket=generation;try{const {data,error}=await db.rpc('tla_session_touch',{p_activity:true});if(error)lastActivity=0;if(ticket===generation&&(data===false||isDenied(error)))clear('Sessão encerrada. Entre pelo Admin.',true)}catch{lastActivity=0;/* next checked operation remains authoritative */}};
 document.addEventListener('pointerdown',touch,true);document.addEventListener('keydown',touch,true);setInterval(()=>{if(!document.hidden){void refresh();if(view==='payable'&&!dialog.open&&!busy&&state)reports.refreshReminders()}},60000);
 void refresh();
}
