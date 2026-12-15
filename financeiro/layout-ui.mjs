const iconPaths={"chevron":"m6 9 6 6 6-6","filter":"M4 5h16l-6 7v6l-4 2v-8z","income":"M3 5h18v14H3z M12 7v10m-4-4 4 4 4-4","partner":"M3 12l5-5 4 3 4-3 5 5-6 6-3-3-3 3z M3 12l-2 2m20-2 2 2","tag":"M3 3h8l10 10-8 8L3 11zM7 7h.1","layers":"M12 3 3 8l9 5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5","dashboard":"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z","settings":"M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6M10 15v6","wallet":"M3 5h16a2 2 0 0 1 2 2v12H3z M21 10h-6a2 2 0 0 0 0 5h6M16 12.5h.1","receipt":"M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2zM8 9h8M8 13h8","calendar":"M4 6h16v15H4zM8 3v6m8-6v6M4 10h16","users":"M3 21v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M19 21v-2a5 5 0 0 0-3-5M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 3a4 4 0 0 1 0 8","message":"M21 11a9 9 0 0 1-9 9H4l1-5a9 9 0 1 1 16-4zM8 11h8","trophy":"M8 3h8v8a4 4 0 0 1-8 0zM8 5H3v2a5 5 0 0 0 5 5m8-7h5v2a5 5 0 0 1-5 5M12 15v6m-5 0h10","chart":"M3 3v18h18M7 16v-4m5 4V8m5 8V5","back":"M19 12H5m7-7-7 7 7 7","plus":"M12 5v14M5 12h14","bell":"M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c-3-2-3-2-3-9M10 21h4","refresh":"M20 11a8 8 0 0 0-14-5L4 9m0-5v5h5m-5 4a8 8 0 0 0 14 5l2-3m0 5v-5h-5","check":"M4 12l5 5L20 6","clock":"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 4v5l3 2","edit":"M4 20h4L20 8l-4-4L4 16zM13 7l4 4","trash":"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7","download":"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5","archive":"M3 4h18v5H3zM5 9v12h14V9M9 13h6","inbox":"M4 5h16l2 10v5H2v-5zM2 15h6l2 3h4l2-3h6","shield":"M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM8 12l3 3 5-6","x":"M6 6l12 12M18 6 6 18","search":"M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6","info":"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v5m0-8h.1","copy":"M8 8h13v13H8zM16 8V3H3v13h5"};
export function financeIcon(name){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');for(const [k,v] of Object.entries({class:'tla-fin-icon',viewBox:'0 0 24 24',width:'20',height:'20',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(k,v);path.setAttribute('d',iconPaths[name]||iconPaths.info);svg.append(path);return svg}

// UI-only disclosure state, held in memory and cleared on sign-out.
const opened=new Map();
const settingsHelp=Object.freeze({
 'settings-methods':'Gerencie os métodos disponíveis para pagamentos e recebimentos, como PIX, Revolut e moedas Poppo.',
 'settings-categories':'Organize os gastos da agência por tipo de atividade ou serviço.',
 'settings-partner':'Cadastre patrocinadores, fornecedores e outros parceiros financeiros da agência.',
 'settings-category':'Classifique as entradas financeiras por origem e finalidade.',
 'settings-rates':'Configure taxas de referência, prazos de pagamento e lembretes financeiros.',
 'settings-reuse-purpose':'Gerencie tarefas reutilizáveis para agilizar a criação de lançamentos.',
 'settings-reuse-eventReference':'Gerencie referências reutilizáveis para identificar eventos e atividades nos lançamentos.',
 'settings-coin':'Gerencie tabelas de preços, promoções, custos de aquisição, câmbio e mensagens de confirmação.'
});
let helpSequence=0,activeHelp=null,helpBound=false;
function closeHelp(){activeHelp?.close();activeHelp=null}
function bindHelp(){if(helpBound)return;helpBound=true;document.addEventListener('pointerdown',e=>{if(activeHelp&&!activeHelp.wrapper.contains(e.target))closeHelp()});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&activeHelp){closeHelp();e.preventDefault()}})}
function contextualHelp(details,key){
 const text=settingsHelp[key];if(!text)return details;bindHelp();
 const wrapper=document.createElement('div'),control=document.createElement('button'),tip=document.createElement('div'),glyph=document.createElement('span');
 wrapper.className='finance-help-card';control.type='button';control.className='finance-help-trigger';glyph.textContent='?';glyph.setAttribute('aria-hidden','true');control.append(glyph);
 const title=details.querySelector('summary')?.textContent.trim()||'Configuração';
 tip.id='finance-help-'+(++helpSequence);tip.className='finance-help-tip';tip.setAttribute('role','tooltip');tip.textContent=text;tip.hidden=true;
 control.setAttribute('aria-label','Ajuda: '+title);control.setAttribute('aria-describedby',tip.id);control.setAttribute('aria-controls',tip.id);control.setAttribute('aria-expanded','false');
 let pinned=false;
 const close=()=>{pinned=false;tip.hidden=true;control.setAttribute('aria-expanded','false');wrapper.classList.remove('finance-help-visible')};
 const show=()=>{if(activeHelp?.wrapper!==wrapper)closeHelp();activeHelp={wrapper,close};tip.hidden=false;control.setAttribute('aria-expanded','true');wrapper.classList.add('finance-help-visible')};
 control.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')show()});
 wrapper.addEventListener('pointerleave',()=>{if(!pinned&&document.activeElement!==control&&activeHelp?.wrapper===wrapper)closeHelp()});
 control.addEventListener('focus',show);
 control.addEventListener('blur',()=>{if(!pinned&&activeHelp?.wrapper===wrapper)closeHelp()});
 control.addEventListener('click',()=>{if(pinned)closeHelp();else{show();pinned=true}});
 if(details.parentNode)details.replaceWith(wrapper);wrapper.append(details,control,tip);return wrapper
}
let scope='';
export function captureLayout(root){closeHelp();for(const node of root.querySelectorAll('details[data-finance-fold]'))opened.set(node.dataset.financeFold,node.open)}
export function beginLayout(next){scope=next}
export function resetLayout(){closeHelp();opened.clear();scope=''}
export function decorateSummary(summary,icon='layers'){
 if(!summary||summary.classList.contains('finance-summary'))return summary;
 summary.classList.add('finance-summary');summary.prepend(financeIcon(icon));const chevron=financeIcon('chevron');chevron.classList.add('finance-chevron');summary.append(chevron);return summary;
}
export function bindDisclosure(details,key,icon,initialOpen=details.open){
 const summary=details.querySelector(':scope > summary');if(!summary)throw Error('Missing disclosure summary');
 decorateSummary(summary,icon);const id=scope+':'+key;details.dataset.financeFold=id;details.open=opened.has(id)?opened.get(id):initialOpen;
 details.addEventListener('toggle',()=>{if(details.isConnected)opened.set(id,details.open)});return details;
}
// Move existing DOM nodes, never clone controls or their listeners.
export function foldPanel(panel,key,icon,{initialOpen=false,title,record=false}={}){
 const details=document.createElement('details');details.className=panel.className+' panel finance-fold'+(record?' finance-fold-record':'');
 const summary=document.createElement('summary');const first=panel.firstElementChild;
 if(record&&first){summary.append(first)}
 else if(title!==undefined){const heading=document.createElement('h3');heading.textContent=title;summary.append(heading)}
 else{
  const heading=first?.matches('h2,h3,h4')?first:first?.querySelector(':scope > h2,:scope > h3,:scope > h4');
  if(!heading)throw Error('Missing panel heading: '+key);
  heading.querySelector(':scope > .tla-fin-icon')?.remove();summary.append(heading);
  if(first!==heading&&!first.childElementCount&&!first.textContent.trim())first.remove();
 }
 const filter=panel.classList.contains('expense-filters');panel.className='finance-fold-body'+(filter?' expense-filters':'');
 if(filter)details.classList.remove('expense-filters');
 if(panel.parentNode)panel.replaceWith(details);
 details.append(summary,panel);bindDisclosure(details,key,icon,initialOpen);return contextualHelp(details,key);
}
export function foldFilters(controls,key,title='Filtros'){return foldPanel(controls,key,'filter',{title})}
export function openSection(node){for(let d=node.closest('details');d;d=d.parentElement?.closest('details')){d.open=true;if(d.dataset.financeFold)opened.set(d.dataset.financeFold,true)}}
export function addLayoutToolbar(root,button){
 const toolbar=document.createElement('div');toolbar.className='finance-fold-toolbar';
 function change(open){for(const d of root.querySelectorAll('details[data-finance-fold]')){d.open=open;opened.set(d.dataset.financeFold,open)}}
 toolbar.append(button('Expandir tudo',()=>change(true),undefined,'layers'),button('Recolher tudo',()=>change(false),undefined,'chevron'));
 const head=root.querySelector(':scope > .panel-head');if(head)head.after(toolbar);else{const title=root.querySelector(':scope > h2');if(title)title.after(toolbar);else root.prepend(toolbar)}
}
export function formatRate(value){
 const raw=String(value??'');if(!/^\d+(?:\.\d+)?$/.test(raw))return raw;
 const [whole,fraction='']=raw.split('.');const rest=fraction.replace(/0+$/,'');return whole.replace(/\B(?=(\d{3})+(?!\d))/g,'.')+(rest?','+rest:'');
}
