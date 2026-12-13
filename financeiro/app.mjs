import {cancellationValues,financeCurrencies} from './expense-domain.mjs';
import {incomeUi} from './income-ui.mjs';
import {enhanceFinanceDate} from './date-ui.mjs';
import {installFinanceUpdates} from './update.mjs';
import {confirmationContext,attachProof,createPasswordDialog,requiresPassword} from './critical-confirmation.mjs';
import {reportsUi} from './reports-ui.mjs';
import {paymentsUi} from './payments-ui.mjs';
import {eventsUi} from './events-ui.mjs';
import {planningUi} from './planning-ui.mjs';
import {expenseUi} from './expense-ui.mjs';
import {beneficiaryEditor} from './beneficiary-ui.mjs';
import {overviewUi} from './overview-ui.mjs';
import {createFinanceApi,isDenied} from './api.mjs';
const iconPaths={"dashboard":"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z","settings":"M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6M10 15v6","wallet":"M3 5h16a2 2 0 0 1 2 2v12H3z M21 10h-6a2 2 0 0 0 0 5h6M16 12.5h.1","receipt":"M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2zM8 9h8M8 13h8","calendar":"M4 6h16v15H4zM8 3v6m8-6v6M4 10h16","users":"M3 21v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M19 21v-2a5 5 0 0 0-3-5M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 3a4 4 0 0 1 0 8","message":"M21 11a9 9 0 0 1-9 9H4l1-5a9 9 0 1 1 16-4zM8 11h8","trophy":"M8 3h8v8a4 4 0 0 1-8 0zM8 5H3v2a5 5 0 0 0 5 5m8-7h5v2a5 5 0 0 1-5 5M12 15v6m-5 0h10","chart":"M3 3v18h18M7 16v-4m5 4V8m5 8V5","back":"M19 12H5m7-7-7 7 7 7","plus":"M12 5v14M5 12h14","bell":"M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c-3-2-3-2-3-9M10 21h4","refresh":"M20 11a8 8 0 0 0-14-5L4 9m0-5v5h5m-5 4a8 8 0 0 0 14 5l2-3m0 5v-5h-5","check":"M4 12l5 5L20 6","clock":"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 4v5l3 2","edit":"M4 20h4L20 8l-4-4L4 16zM13 7l4 4","trash":"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7","download":"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5","archive":"M3 4h18v5H3zM5 9v12h14V9M9 13h6","inbox":"M4 5h16l2 10v5H2v-5zM2 15h6l2 3h4l2-3h6","shield":"M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM8 12l3 3 5-6","x":"M6 6l12 12M18 6 6 18","search":"M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6","info":"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v5m0-8h.1","copy":"M8 8h13v13H8zM16 8V3H3v13h5"};
function financeIcon(name){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');for(const [k,v] of Object.entries({class:'tla-fin-icon',viewBox:'0 0 24 24',width:'20',height:'20',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(k,v);path.setAttribute('d',iconPaths[name]||iconPaths.info);svg.append(path);return svg}
function actionIcon(text){const t=String(text).toLocaleLowerCase('pt-BR');if(/whatsapp/.test(t))return 'message';if(/copiar/.test(t))return 'copy';if(/novo|adicionar|criar|incluir/.test(t))return 'plus';if(/atualizar|tentar novamente/.test(t))return 'refresh';if(/exportar|baixar/.test(t))return 'download';if(/editar|alterar|avaliar/.test(t))return 'edit';if(/excluir|remover|reverter/.test(t))return 'trash';if(/cancelar|fechar/.test(t))return 'x';if(/arquivar|encerrar/.test(t))return 'archive';if(/paga|pagamento|recebimento/.test(t))return 'wallet';if(/planejamento|agenda|mensal|semanal|^hoje$/.test(t))return 'calendar';if(/^lista$/.test(t))return 'receipt';if(/ver evento/.test(t))return 'trophy';if(/salvar|confirmar|aprovar|marcar/.test(t))return 'check';if(/filtro|pesquisar/.test(t))return 'search';return 'info'}
export function mount(db){
 const api=createFinanceApi(db,{scoped:true}),q=s=>document.querySelector(s),root=q('#view'),dialog=q('#editor'),form=q('#form'),fields=q('#fields'),status=q('#status'),error=q('#error'),gate=q('#gate'),content=q('#private');
 const passwordDialog=createPasswordDialog(document);
 const expenses=expenseUi({openPlanning:()=>openNewMovement(),removeExpense:openCancellation,api,el:(...a)=>el(...a),button,field,fields,openDialog:openExpenseDialog,choices:(...a)=>choices(...a),getState:()=>state,notify:message,form,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false}});
 const planning=planningUi({api,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false},el:(...a)=>el(...a),button,fields,form,openDialog:openExpenseDialog,getState:()=>state});
 const events=eventsUi({api,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false},el:(...a)=>el(...a),button,field,fields,form,openDialog:openExpenseDialog,choices:(...a)=>choices(...a),getState:()=>state});
 const payments=paymentsUi({api,el:(...a)=>el(...a),button,field,fields,form,openDialog:openExpenseDialog,getState:()=>state,notify:message,guard:()=>!!state,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false}});
 const reports=reportsUi({api,updateState:show,el:(...a)=>el(...a),button,getState:()=>state,notify:message,guard:()=>!!state,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false}});
 const income=incomeUi({el:(...a)=>el(...a),button,field,fields,form,openDialog:openExpenseDialog,getState:()=>state,openEvent:id=>{events.select(id);view='events';render()},openEvents:()=>{view='events';render()},notify:message});
 const overview=overviewUi({api,el:(...a)=>el(...a),button,getState:()=>state,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false},openExpense:e=>expenses.open('edit',e),openPlanning:initial=>openNewMovement(initial),incomeCard:e=>income.card(e,state.today),openIncome:initial=>income.open('create',null,null,initial),openEvent:id=>{events.select(id);view='events';render()},expenseCard:e=>expenses.card(e,state.today)});
 const beneficiaryForm=beneficiaryEditor({api,el:(...a)=>el(...a),button,fields,getState:()=>state,denied:e=>{if(isDenied(e)){clear(e.message,true);return true}return false}});
 const nav=q('#finance-nav'),navToggle=q('#finance-menu-toggle'),mobile=matchMedia('(max-width:680px)');let navOpen=false;const syncNav=()=>{nav.hidden=mobile.matches&&!navOpen;navToggle.hidden=!mobile.matches;navToggle.setAttribute('aria-expanded',String(navOpen));};navToggle.addEventListener('click',()=>{navOpen=!navOpen;syncNav()});mobile.addEventListener('change',()=>{navOpen=false;syncNav()});syncNav();
 const labels={methods:'Métodos de pagamento',categories:'Categorias',beneficiaries:'Beneficiários',settings:'Taxas, prazos e lembretes'};
 let state=null,view='overview',editing=null,busy=false,generation=0,activeUser=null,lastActivity=0,refreshing=false,pendingRefresh=false;
 installFinanceUpdates({isBusy:()=>busy||!!editing||!!document.querySelector('dialog[open]')});
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;if(text!==undefined&&['h2','h3'].includes(tag)){const key=({'A pagar':'wallet','Lançamentos':'receipt','Agenda financeira':'calendar','Beneficiários':'users','Métodos de pagamento':'wallet','Categorias':'settings','Taxas, prazos e lembretes':'settings','Dashboard e relatórios':'chart','Dashboard financeiro':'dashboard','Calendário financeiro':'calendar','Matriz financeira por beneficiário':'chart','Compromissos em aberto · todos os meses':'wallet','Prêmios · compromissos TLA atribuídos':'trophy','Lembretes financeiros':'bell','Obrigações em aberto':'receipt','Trabalho por avaliar / valor por definir':'clock','Prêmios e patrocínios pendentes':'trophy'})[text];if(key)n.prepend(financeIcon(key))}if(tag==='small'&&text!==undefined){const key=({'Previsto':'calendar','Devido':'clock','Pago · custo real':'check','Saldo a pagar':'wallet'})[text];if(key)n.prepend(financeIcon(key))}if(tag==='p'&&cls?.includes('finance-empty'))n.prepend(financeIcon('inbox'));return n};
 function button(text,fn,cls){const b=el('button',undefined,cls);b.append(financeIcon(actionIcon(text)),el('span',text));b.type='button';b.addEventListener('click',fn);return b}
 function message(text){status.textContent=text}
 function clear(text,login=false){
   generation++;passwordDialog.clear();state=null;expenses.reset();planning.reset();events.reset();payments.reset();reports.reset();overview.reset();beneficiaryForm.reset();beneficiaryFilters={query:'',category:'',method:'',status:'all',profile:'all',sort:'az'};root.replaceChildren();fields.replaceChildren();status.textContent='';error.textContent='';editing=null;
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
   const l=el('label',label),input=el(options?'select':'input');input.name=name;input.setAttribute('aria-label',label);
   if(options){for(const [v,t] of options){const o=el('option',t);o.value=v;input.append(o)}}else{input.type=type;if(type==='text')input.maxLength=name==='description'?300:100;if(name==='coinsPerUsd')input.inputMode='decimal';if(['payableAfterDays','dueAfterDays','reminderLeadDays'].includes(name)){input.min='0';input.max='365';input.step='1'}}
   input.value=value??'';input.required=!['description','poppo'].includes(name);l.append(input);fields.append(l);if(type==='date'&&!options)enhanceFinanceDate(input);
 }
 const choices=(k,current)=>[['','Selecione'],...state[k].filter(x=>x.active||x.id===current).map(x=>[x.id,x.name+(x.active?'':' (arquivado)')])];
 function openExpenseDialog(action,item,title,payment){editing={kind:action==='profile'?'profile':action.startsWith('event:')?'event':action.startsWith('income:')?'income':action==='movement-choice'?'choice':action==='plan'?'plan':'expense',action:action.startsWith('event:')?action.slice(6):action.startsWith('income:')?action.slice(7):action,item,payment,request:crypto.randomUUID(),lastPayload:null};fields.replaceChildren();error.textContent='';q('#editor-title').textContent=title;form.querySelector('[type=submit]').hidden=action==='movement-choice';dialog.showModal()}
 function openNewMovement(initial={}){openExpenseDialog('movement-choice',null,'Novo lançamento');fields.append(button('Saída de dinheiro',()=>{dialog.close();planning.open(initial)},'primary'),button('Entrada de dinheiro',()=>{dialog.close();income.open('create',null,null,initial)}));}
 function openCancellation(item){
   if(busy||!state)return;editing={kind:'cancel-one',item,request:crypto.randomUUID(),lastPayload:null};fields.replaceChildren();error.textContent='';q('#editor-title').textContent='Excluir lançamento?';form.querySelector('[type=submit]').setAttribute('aria-label','Confirmar exclusão');form.querySelector('[type=submit]').lastChild.textContent='Confirmar exclusão';fields.append(el('p',item.beneficiaryName+' · '+item.purpose+' · '+item.activityDate),el('p','O lançamento será cancelado, não apagado fisicamente. O histórico e a auditoria serão preservados.','muted'));field('reason','Motivo da exclusão','');form.elements.reason.maxLength=988;dialog.showModal();
 }
 function open(kind,item){
   if(busy||!state)return;editing=kind==='beneficiaries'?{kind:'beneficiary',item,request:crypto.randomUUID(),lastPayload:null}:{kind,item};fields.replaceChildren();error.textContent='';q('#editor-title').textContent=kind==='settings'?labels.settings:(item?'Editar · ':'Adicionar · ')+labels[kind];
   if(kind==='settings'){
     field('coinsPerUsd','Coins por 1 USD',item.coinsPerUsd);
     field('payableAfterDays','Primeiro dia pagável · dias após atividade',item.payableAfterDays,null,'number');
     field('dueAfterDays','Vencimento · dias após atividade',item.dueAfterDays,null,'number');
     field('reminderLeadDays','Antecedência do lembrete · dias',item.reminderLeadDays,null,'number');
     field('reminderTime','Horário do lembrete · Brasília',item.reminderTime,null,'time');
   }else{
     field('name','Nome',item?.name);
     if(kind==='methods'){field('type','Tipo de valor',item?.type??'money',[['money','Monetário'],['coins','Coins']]);const allowed=el('fieldset',undefined,'finance-checklist');allowed.id='finance-method-currencies';allowed.append(el('legend','Moedas aceitas'));const fixed=['pix','mbway'].includes(item?.detailKind);for(const [v,label] of [['USD','USD · Dólar'],['BRL','BRL · Real'],['EUR','EUR · Euro']]){const l=el('label'),n=el('input');n.type='checkbox';n.name='methodCurrency';n.value=v;n.checked=financeCurrencies(item?.type==='coins'?null:item).some(([x])=>x===v);l.append(n,el('span',label));allowed.append(l)}const hint=el('p','','muted');fields.append(allowed,hint);const update=()=>{allowed.hidden=form.elements.type.value==='coins'||fixed;hint.textContent=allowed.hidden?'Moedas deste método: '+financeCurrencies({...item,type:form.elements.type.value}).map(x=>x[1]).join(', '):'Selecione as moedas permitidas nos novos lançamentos e pagamentos.'};form.elements.type.addEventListener('change',update);update()}
     if(kind==='categories')field('description','Descrição (opcional)',item?.description);
     if(kind==='beneficiaries'){field('poppo','ID Poppo (opcional)',item?.poppo);beneficiaryForm.open(item)}
   }
   dialog.showModal();
 }
 async function mutate(kind,action,item,values={},request=null){
   if(busy||!state)return false;
   busy=true;const ticket=++generation;const submit=form.querySelector('[type=submit]');submit.disabled=true;
   try{
     const context=confirmationContext(kind,action,item,values,request);
     if(requiresPassword(context)){let password=await passwordDialog.ask(context.operation);if(password===null||ticket!==generation){if(editing)editing.lastPayload=null;return false}let proof;try{proof=await api.confirm(context,password)}finally{password=''}if(ticket!==generation)return false;values=attachProof(kind,values,proof)}
     const next=kind==='income'?await api.income(action,request,item,values):kind==='beneficiary'?await api.beneficiarySave(request,item,values):kind==='profile'?await api.profile(action,item.id,values.method,values.version,values.values):kind==='event'?await api.event(action,request,item,values):kind==='plan'?await api.plan(action,request,values):kind==='expense'?await api.expense(action,request,item,values):kind==='settings'?await api.settings(item.version,values):await api.change(kind,action,item,values);
     if(ticket!==generation)return false;
     show(next);message('Alteração salva.');return true;
   }catch(e){
     if(ticket!==generation)return false;
     if(isDenied(e)){clear(e.message,true);return false}
     if(e.code==='40001'||e.code==='P0002'){if(dialog.open)dialog.close();busy=false;await refresh();if(state)message(e.message);return false}
     if(dialog.open){error.textContent=e.message;if(e.code==='CONFIRMATION'&&editing)editing.lastPayload=null;if(['expense','plan','event','beneficiary','income'].includes(kind)&&['22023','22P02','23503','23505'].includes(e.code))editing.lastPayload=null}else message(e.message);
     return false;
   }finally{busy=false;submit.disabled=false;if(pendingRefresh&&!refreshing)setTimeout(()=>void refresh(),0)}
 }
 let beneficiaryFilters={query:'',category:'',method:'',status:'all',profile:'all',sort:'az'};
 function panel(kind){
   const section=el('section',undefined,'panel'),head=el('div',undefined,'panel-head');head.append(el('h2',labels[kind]),button('Adicionar',()=>open(kind,null),'primary'));section.append(head);
   let records=state[kind];let list=section;
   if(kind==='beneficiaries'){
     const controls=el('div',undefined,'expense-filters');section.append(controls);list=el('div',undefined,'finance-beneficiary-list');section.append(list);
     const add=(key,label,options)=>{const l=el('label',label),n=el(options?'select':'input');if(options){for(const [v,t] of options){const o=el('option',t);o.value=v;n.append(o)}}else{n.type='search';n.placeholder='Nome ou ID Poppo'}n.value=beneficiaryFilters[key];l.append(n);controls.append(l);n.addEventListener(options?'change':'input',()=>{beneficiaryFilters[key]=n.value;drawRecords()})};
     add('query','Pesquisar');add('category','Categoria',[['','Todas'],...state.categories.map(x=>[x.id,x.name])]);add('method','Método de pagamento',[['','Todos'],...state.methods.map(x=>[x.id,x.name])]);add('status','Estado',[['all','Todos'],['active','Ativos'],['inactive','Inativos']]);add('profile','Dados de recebimento',[['all','Todos'],['yes','Cadastrados'],['no','Ausentes']]);add('sort','Ordenar por',[['az','Nome A–Z'],['za','Nome Z–A'],...(records.every(x=>x.createdAt)?[['recent','Criação mais recente'],['old','Criação mais antiga']]:[])]);
     function drawRecords(){const f=beneficiaryFilters,q=f.query.trim().toLocaleLowerCase('pt-BR');const shown=records.filter(x=>(!q||[x.name,x.poppo].join(' ').toLocaleLowerCase('pt-BR').includes(q))&&(!f.category||(x.categoryIds||[x.categoryId]).includes(f.category))&&(!f.method||(x.methodIds||[x.methodId,...(x.profileMethods||[])]).includes(f.method))&&(f.status==='all'||x.active===(f.status==='active'))&&(f.profile==='all'||!!x.profileMethods?.length===(f.profile==='yes'))).sort((a,b)=>f.sort==='recent'?String(b.createdAt).localeCompare(String(a.createdAt)):f.sort==='old'?String(a.createdAt).localeCompare(String(b.createdAt)):a.name.localeCompare(b.name,'pt-BR')*(f.sort==='za'?-1:1));list.replaceChildren();head.querySelector('h2').textContent='Beneficiários ('+shown.length+')';appendRows(shown,list)}
     drawRecords();return section;
   }
   appendRows(records,list);return section;
   function appendRows(records,target){for(const x of records){
     const item=el('article',undefined,'item'),info=el('div'),actions=el('div',undefined,'actions');info.append(el('h3',x.name));
     const subtitle=kind==='methods'?(x.type==='coins'?'Coins':'Monetário'):kind==='categories'?(x.description||'Sem descrição'):[(x.categoryIds||[x.categoryId]).map(id=>state.categories.find(c=>c.id===id)?.name).filter(Boolean).join(', '),(x.methodIds||[x.methodId]).map(id=>state.methods.find(m=>m.id===id)?.name+(id===x.methodId?' (habitual)':'')).filter(Boolean).join(', '),x.poppo&&'ID '+x.poppo].filter(Boolean).join(' · ');
     info.append(el('small',subtitle),el('span',x.active?'● Ativo':kind==='beneficiaries'?'○ Inativo':'○ Arquivado','state'+(x.active?'':' archived')));
     if(kind==='beneficiaries'){info.append(el('small',(x.profileMethods?.length||0)+' método(s) com dados de recebimento'));actions.append(button('Dados de recebimento',()=>payments.openProfile(x)))}
     if(x.usage)info.append(el('small',x.usage+' referência(s) associada(s)'));
     actions.append(button('Editar',()=>open(kind,x)),button(x.active?(kind==='beneficiaries'?'Desativar':'Arquivar'):'Reativar',()=>{if(confirm(x.active?'Arquivar? Não aparecerá nas novas escolhas.':'Reativar este registro?'))void mutate(kind,x.active?'archive':'restore',x)}),button('Excluir',()=>{if(x.usage){message('Em uso. Arquive para preservar as referências.');return}if(confirm('Excluir definitivamente '+x.name+'?'))void mutate(kind,'delete',x)}));
     item.append(info,actions);target.append(item);
   }
   if(!records.length)target.append(el('p','Nenhum registro encontrado.','muted'));
   }
 }
 function settings(){
   const p=el('section',undefined,'panel'),h=el('div',undefined,'panel-head'),s=state.settings;
   h.append(el('h2',labels.settings),button('Editar',()=>open('settings',s),'primary'));p.append(h);
   for(const [k,v] of [['Taxa Coins/USD',s.coinsPerUsd],['Primeiro dia pagável','+'+s.payableAfterDays+' dia(s)'],['Vencimento','+'+s.dueAfterDays+' dia(s)'],['Antecedência',s.reminderLeadDays+' dia(s)'],['Horário Brasília',s.reminderTime]]){const r=el('div',undefined,'item');r.append(el('span',k),el('strong',v));p.append(r)}
   p.append(el('p','As novas taxas e prazos serão aplicados somente a novos lançamentos. Os lembretes utilizam o horário configurado; consulte A pagar.','muted'));return p;
 }
 function renderChangelog(target){
   const releases=[
     ['1.1.7','Fluxo de caixa e pagamentos antecipados',['Pagamentos antes da atividade e datas futuras programadas sem movimentar caixa.','Parceiros financeiros, categorias de receita, entradas e recebimentos com histórico.','Calendário e relatórios de entradas e saídas, lembretes atualizados automaticamente.']],
     ['1.1.6','Interface móvel e controle financeiro',['Moeda visível, proteção contra reaproveitamento de valores e referência cambial PIX.','Exclusão individual auditada, filtros recolhidos e navegação compacta.','Histórico de versões disponível no Financeiro.']],
     ['1.1.5','Múltiplos lançamentos',['Remunerações independentes no mesmo dia e evento.','Beneficiário, evento e resumo de lançamentos no calendário.']],
     ['1.1.4','Calendário e datas',['Visões por atividade e pagamento, datas DD/MM/AA e edição de beneficiários recolhida.']],
     ['1.1.3','Atualizações',['Verificação de nova versão sem interromper edições.']],
     ['1.1.2','Segurança e produtividade',['Simplificação de confirmações com sessão autorizada e preservação da auditoria.']],
     ['1.1.1','Calendário',['Estados financeiros, cores, navegação e detalhes por dia.']],
     ['1.1.0','Planejamento financeiro',['Múltiplos métodos e categorias por beneficiário, planejamento mensal e relatórios.']],
     ['1.0.1','Identidade visual',['Integração ao menu Admin e identidade visual TLA.']],
     ['1.0.0','Financeiro',['Lançamentos, pagamentos, beneficiários, eventos, exportações e relatórios.']]
   ];target.append(el('h2','Histórico de versões'),el('p','Evolução do módulo Financeiro.','muted'));for(const [i,[version,title,notes]] of releases.entries()){const d=el('details',undefined,'panel finance-release');d.open=i===0;d.append(el('summary','V'+version+' · '+title+(i===0?' · Versão atual':'')));const list=el('ul');for(const note of notes)list.append(el('li',note));d.append(list);target.append(d)}
 }
 function render(){
   if(!state)return;for(const b of document.querySelectorAll('nav button')){if(b.dataset.view===view){b.setAttribute('aria-current','page');navToggle.querySelector('span').textContent='Menu · '+b.textContent.trim()}else b.removeAttribute('aria-current')}
   root.replaceChildren();
   if(view==='changelog'){renderChangelog(root);return}
   if(view==='overview'||view==='calendar'){overview.render(root,view,render);return}
   if(view==='settings'){const grid=el('div',undefined,'grid');grid.append(panel('methods'),panel('categories'));root.append(grid,settings());income.catalog(root);return}
   if(view==='receivable'){income.render(root);return}
   if(view==='beneficiaries'){root.append(panel('beneficiaries'));return}
   if(view==='reports'){reports.render(root,render);return}
   if(view==='events'){events.render(root,render);return}
   if(view==='payment-list'){payments.render(root,render);return}
   
   if(view==='expenses'||view==='agenda'){const tools=el('div',undefined,'actions');tools.append(button('Planejamento mensal',()=>planning.open(),'primary'));root.append(tools)}
   expenses.render(root,view,render);
   if(view==='payable'){const metrics=root.querySelector('.metrics');const extras=el('div',undefined,'finance-toolbar');extras.append(button('Copiar pagamentos · WhatsApp',()=>{view='payment-list';render()},'whatsapp-action'));const reminders=el('div');reports.reminderView(reminders,render);const reminderPanel=reminders.firstElementChild;if(metrics&&reminderPanel)metrics.after(reminderPanel,extras);else root.prepend(...reminders.children,extras)}
 }
 form.addEventListener('submit',async e=>{e.preventDefault();if(!editing||busy)return;const {kind,item}=editing;let values=Object.fromEntries(new FormData(form));if(kind==='choice')return;if(kind==='income'){try{values=income.payload(editing.action,item,editing.payment,values);const serialized=JSON.stringify(values);if(editing.lastPayload&&editing.lastPayload!==serialized)throw Error('Confira o histórico antes de repetir.');if(!editing.lastPayload&&['receive','reverse','cancel','partner_delete','category_delete'].includes(editing.action)&&!confirm('Confirma esta alteração financeira?'))return;editing.lastPayload=serialized;if(await mutate(kind,editing.action,item,values,editing.request))dialog.close()}catch(e){error.textContent=e.message}return}if(kind==='cancel-one'){try{const p=cancellationValues(item,values.reason),serialized=JSON.stringify(p.values);if(editing.lastPayload&&editing.lastPayload!==serialized)throw Error('Confira o histórico antes de repetir.');if(!editing.lastPayload&&!confirm('Tem certeza de que deseja excluir este lançamento?'))return;editing.lastPayload=serialized;if(await mutate(p.kind,p.action,p.item,p.values,editing.request))dialog.close()}catch(e){error.textContent=e.message}return}if(kind==='beneficiary'){try{values=beneficiaryForm.payload(values);const serialized=JSON.stringify(values);if(editing.lastPayload&&editing.lastPayload!==serialized)throw Error('Dados alterados após tentativa. Confira o cadastro antes de repetir.');editing.lastPayload=serialized;if(await mutate(kind,'save',item,values,editing.request))dialog.close()}catch(e){error.textContent=e.message}return}if(kind==='profile'){try{const p=payments.profilePayload(values);if(await mutate(kind,p.action,item,p))dialog.close()}catch(e){error.textContent=e.message}return}if(kind==='event'){try{values=events.payload(editing.action,item,editing.payment,values);const serialized=JSON.stringify(values);if(editing.lastPayload&&editing.lastPayload!==serialized)throw Error('Dados alterados após tentativa. Confira o histórico antes de repetir.');if(!editing.lastPayload&&['movement','reverse','budget','sponsor_edit','allocation_edit','payout'].includes(editing.action)&&!confirm('Confirmar esta alteração financeira?'))return;editing.lastPayload=serialized;if(await mutate(kind,editing.action,item,values,editing.request))dialog.close()}catch(e){error.textContent=e.message}return}if(kind==='plan'){try{const p=planning.payload();const serialized=JSON.stringify(p);if(editing.lastPayload&&editing.lastPayload!==serialized)throw Error('Dados alterados após tentativa. Confira o histórico antes de repetir.');if(!editing.lastPayload&&!confirm('Confirmar '+p.values.rows.length+' lançamento(s)?'+(p.similarCount?'\n\n'+p.similarCount+' lançamento(s) com dados semelhantes. Confira se são intencionais.':'')))return;editing.lastPayload=serialized;if(await mutate(kind,p.action,null,p.values,editing.request))dialog.close()}catch(e){error.textContent=e.message}return}if(kind==='expense'){try{values=expenses.payload(editing.action,item,editing.payment,values);const serialized=JSON.stringify(values);if(editing.lastPayload&&editing.lastPayload!==serialized){error.textContent='Os dados mudaram após uma tentativa. Feche, atualize e confirme o histórico antes de tentar novamente.';return}if(!editing.lastPayload&&['pay','reverse','schedule'].includes(editing.action)&&!confirm(editing.action==='pay'?'Confirma o valor debitado, a parcela liquidada e a data? Nenhuma transferência será enviada.':editing.action==='schedule'?'Confirmar a programação do saldo? Nenhum pagamento será registrado.':'Confirma a reversão deste pagamento?'))return;editing.lastPayload=serialized;if(await mutate(kind,editing.action,item,values,editing.request))dialog.close();}catch(e){error.textContent=e.message}return}if(kind==='methods'){delete values.methodCurrency;const group=fields.querySelector('#finance-method-currencies');if(group&&!group.hidden){values.allowedCurrencies=[...group.querySelectorAll('input:checked')].map(n=>n.value);if(!values.allowedCurrencies.length){error.textContent='Selecione ao menos uma moeda.';return}}}if(kind==='settings')values.coinsPerUsd=String(values.coinsPerUsd).trim().replace(',','.');if(await mutate(kind,kind==='settings'?'settings':item?'edit':'add',item,values))dialog.close()});
 const resizeEditor=()=>{const h=window.visualViewport?.height||window.innerHeight;dialog.style.setProperty('--finance-viewport-height',Math.floor(h)+'px')};window.visualViewport?.addEventListener('resize',resizeEditor);window.addEventListener('resize',resizeEditor);resizeEditor();
 q('#cancel').addEventListener('click',()=>{if(!busy)dialog.close()});
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
 dialog.addEventListener('close',()=>{if(dialog.open)return;beneficiaryForm.reset();fields.replaceChildren();form.querySelector('[type=submit]').disabled=false;form.querySelector('[type=submit]').hidden=false;form.querySelector('[type=submit]').removeAttribute('aria-label');form.querySelector('[type=submit]').lastChild.textContent='Salvar';editing=null});
 for(const b of document.querySelectorAll('nav button'))b.addEventListener('click',()=>{if(view==='payment-list'&&b.dataset.view!==view)payments.reset();view=b.dataset.view;if(view==='payable')reports.invalidateReminders();navOpen=false;syncNav();status.textContent='';render()});
 q('#retry').addEventListener('click',()=>void refresh());
 db.auth.onAuthStateChange((event,session)=>{if(event==='INITIAL_SESSION')return;if(event==='SIGNED_OUT'||!session){activeUser=null;clear('Sessão encerrada. Entre pelo Admin.',true)}else if(!activeUser||session.user.id!==activeUser){activeUser=null;clear('Conta alterada. Verificando nova sessão…');setTimeout(()=>void refresh(),0)}});
 const refreshVisible=()=>{if(document.hidden)return;void refresh();if(view==='payable'&&!busy&&!dialog.open&&state)reports.refreshReminders()};document.addEventListener('visibilitychange',refreshVisible);window.addEventListener('online',refreshVisible);
 window.addEventListener('pageshow',e=>{if(e.persisted){clear('Verificando sessão…');void refresh()}});
 window.addEventListener('pagehide',()=>clear('Verificando sessão…'));
 const touch=async e=>{if(!e.isTrusted||!state||!activeUser||document.hidden||Date.now()-lastActivity<300000)return;lastActivity=Date.now();const ticket=generation;try{const {data,error}=await db.rpc('tla_session_touch',{p_activity:true});if(error)lastActivity=0;if(ticket===generation&&(data===false||isDenied(error)))clear('Sessão encerrada. Entre pelo Admin.',true)}catch{lastActivity=0;/* next checked operation remains authoritative */}};
 document.addEventListener('pointerdown',touch,true);document.addEventListener('keydown',touch,true);setInterval(()=>{if(!document.hidden){void refresh();if(view==='payable'&&!dialog.open&&!busy&&state)reports.refreshReminders()}},60000);
 void refresh();
}
