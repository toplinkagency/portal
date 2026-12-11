import {seed,change,usage} from './catalog.mjs';
let state=seed(),view='payable',editing=null;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const root=document.querySelector('#view'),dialog=document.querySelector('#editor'),form=document.querySelector('#form'),fields=document.querySelector('#fields'),status=document.querySelector('#status'),error=document.querySelector('#error');
const names={methods:'Métodos de pagamento',categories:'Categorias',beneficiaries:'Beneficiários'};
function button(text,fn,cls){const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b}
function notify(text){status.textContent=text}
function mutate(kind,action,id,values){state=change(state,kind,action,id,values);render();notify('Alteração registrada na demonstração.')}
function panel(kind){
 const section=el('section',undefined,'panel'),head=el('div',undefined,'panel-head');head.append(el('h2',names[kind]),button('Adicionar',()=>open(kind,null),'primary'));section.append(head);
 for(const x of state[kind]){
  const item=el('article',undefined,'item'),info=el('div'),actions=el('div',undefined,'actions');
  info.append(el('h3',x.name));
  let subtitle=kind==='methods'?(x.type==='coins'?'Coins':'Monetário'):kind==='categories'?(x.description||'Sem descrição'):[state.categories.find(c=>c.id===x.categoryId)?.name,state.methods.find(m=>m.id===x.methodId)?.name,x.poppo&&'ID '+x.poppo].filter(Boolean).join(' · ');
  info.append(el('small',subtitle),el('span',x.active?'● Ativo':'○ Arquivado','state'+(x.active?'':' archived')));
  actions.append(button('Editar',()=>open(kind,x)),button(x.active?'Arquivar':'Reativar',()=>act(kind,x,x.active?'archive':'restore')),button('Excluir',()=>act(kind,x,'delete')));
  item.append(info,actions);section.append(item);
 }
 if(!state[kind].length)section.append(el('p','Nenhum registro encontrado.','muted'));
 return section;
}
function act(kind,x,action){
 const count=usage(state,kind,x.id);
 if(action==='delete'&&count){notify('Em uso por '+count+' beneficiário(s). Arquive para preservar as referências.');return}
 if(action==='delete'&&!confirm('Excluir '+x.name+' definitivamente?'))return;
 if(action==='archive'&&!confirm('Arquivar '+x.name+'? Não aparecerá nas novas escolhas.'))return;
 try{mutate(kind,action,x.id)}catch(e){notify(e.message)}
}
function field(name,label,value,options){
 const l=el('label',label),input=el(options?'select':'input');input.name=name;
 if(options){for(const [v,t] of options){const o=el('option',t);o.value=v;input.append(o)}}else{input.type='text';input.maxLength=name==='description'?300:100}
 input.value=value??'';input.required=!['description','poppo'].includes(name);l.append(input);fields.append(l);
}
function options(kind,current){return [['','Selecione'],...state[kind].filter(x=>x.active||x.id===current).map(x=>[x.id,x.name+(x.active?'':' (arquivado)')])]}
function open(kind,x){
 editing={kind,id:x?.id??null};fields.replaceChildren();error.textContent='';document.querySelector('#editor-title').textContent=(x?'Editar · ':'Adicionar · ')+names[kind];
 field('name','Nome',x?.name);
 if(kind==='methods')field('type','Tipo de valor',x?.type??'money',[['money','Monetário'],['coins','Coins']]);
 if(kind==='categories')field('description','Descrição (opcional)',x?.description);
 if(kind==='beneficiaries'){field('poppo','ID Poppo (opcional)',x?.poppo);field('categoryId','Categoria',x?.categoryId,options('categories',x?.categoryId));field('methodId','Método habitual',x?.methodId,options('methods',x?.methodId))}
 dialog.showModal();
}
form.addEventListener('submit',e=>{e.preventDefault();try{mutate(editing.kind,editing.id?'edit':'add',editing.id,Object.fromEntries(new FormData(form)));dialog.close()}catch(e){error.textContent=e.message}});
document.querySelector('#cancel').addEventListener('click',()=>dialog.close());
function render(){
 for(const b of document.querySelectorAll('nav button')){if(b.dataset.view===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}
 root.replaceChildren();
 if(view==='settings'){const grid=el('div',undefined,'grid');grid.append(panel('methods'),panel('categories'));root.append(grid);return}
 if(view==='beneficiaries'){root.append(panel('beneficiaries'));return}
 root.append(el('h2','A pagar'),el('p','Acompanhe obrigações, prazos e trabalhos por avaliar.','muted'));
 const metrics=el('div',undefined,'metrics');for(const label of ['Em atraso','Vence hoje','Antes da viragem']){const card=el('section',undefined,'panel metric');card.append(el('small',label),el('strong','—'));metrics.append(card)}root.append(metrics);
 const p=el('section',undefined,'panel');p.append(el('h3','Nenhum lançamento nesta versão'),el('p','O fluxo de despesas e pagamentos será introduzido na Fase B. Configure os métodos, categorias e beneficiários para começar.','muted'),button('Abrir configurações',()=>{view='settings';render()},'primary'));root.append(p);
}
for(const b of document.querySelectorAll('nav button'))b.addEventListener('click',()=>{view=b.dataset.view;status.textContent='';render()});
render();