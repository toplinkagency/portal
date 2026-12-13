
const labels={pix:'Chave PIX',revolut:'Revtag ou identificador',paypal:'E-mail PayPal',wise:'E-mail ou identificador Wise',mbway:'Telefone com código internacional',bank:'IBAN ou conta bancária',poppo:'ID Poppo',custom:'Identificador de recebimento'};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function beneficiaryEditor({api,el,button,fields,getState,denied}){
 let generation=0,categoryIds=new Set(),methodIds=new Set(),habitual='',profiles=new Map(),beneficiary=null;
 function reset(){generation++;categoryIds.clear();methodIds.clear();habitual='';profiles.clear();beneficiary=null}
 function open(item){
  reset();beneficiary=item||null;const state=getState(),stamp=generation;
  categoryIds=new Set(item?.categoryIds||[item?.categoryId].filter(Boolean));methodIds=new Set(item?.methodIds||[item?.methodId].filter(Boolean));habitual=item?.methodId||'';
  function disclosure(title,rows,selected){
   const section=el('details',undefined,'panel finance-beneficiary-disclosure'),summary=el('summary',undefined,undefined,'tag'),label=el('span',title),count=el('small'),description=el('small',undefined,'finance-selection-summary'),checklist=el('fieldset',undefined,'finance-checklist');
   checklist.setAttribute('aria-label',title);summary.append(label,count,description);section.append(summary,checklist);fields.append(section);
   const update=()=>{count.textContent=String(selected.size);description.textContent=rows.filter(x=>selected.has(x.id)).map(x=>x.name+(x.active?'':' (inativo)')).join(' · ')||'Nenhuma seleção'};
   update();return {checklist,update};
  }
  const categories=disclosure('Categorias associadas',state.categories,categoryIds);
  const methods=disclosure('Métodos de pagamento associados',state.methods,methodIds);
  const preferred=el('label','Método de pagamento habitual'),select=el('select');preferred.append(select);fields.append(preferred);
  const profileSection=el('details',undefined,'panel finance-beneficiary-disclosure finance-receiving-disclosure'),profileSummary=el('summary',undefined,undefined,'wallet'),profileCount=el('small'),area=el('section',undefined,'finance-profile-area');
  profileSummary.append(el('span','Dados de recebimento (opcional)'),profileCount);profileSection.append(profileSummary,el('p','Os dados são privados. Abra um método para consultá-los ou editá-los. Somente o Super Admin pode acessá-los.','muted'),area);fields.append(profileSection);
  function checks(container,rows,selected,onchange){for(const x of rows.filter(x=>x.active||selected.has(x.id))){const l=el('label',undefined,'finance-check-option'),n=el('input');n.type='checkbox';n.checked=selected.has(x.id);l.append(n,el('span',x.name+(x.active?'':' (inativo)')));container.append(l);n.onchange=()=>{if(n.checked)selected.add(x.id);else selected.delete(x.id);onchange()}}}
  checks(categories.checklist,state.categories,categoryIds,categories.update);checks(methods.checklist,state.methods,methodIds,()=>{methods.update();refresh()});
  select.onchange=()=>{habitual=select.value;refresh()};
  function refresh(){
   const methods=state.methods.filter(m=>methodIds.has(m.id));profileCount.textContent=String(methods.length);
   if(!methodIds.has(habitual))habitual=methods.find(m=>m.active)?.id||methods[0]?.id||'';
   select.replaceChildren();const blank=el('option','Selecione');blank.value='';select.append(blank);for(const m of methods){const o=el('option',m.name+(m.active?'':' (inativo)'));o.value=m.id;select.append(o)}select.value=habitual;
   for(const node of [...area.querySelectorAll('details')])if(!methodIds.has(node.dataset.method))node.remove();
   for(const m of methods){
    let detail=[...area.querySelectorAll('details')].find(x=>x.dataset.method===m.id);if(detail)continue;
    detail=el('details',undefined,'panel finance-profile');detail.dataset.method=m.id;detail.append(el('summary',m.name+((item?.profileMethods||[]).includes(m.id)?' · cadastrado':''),undefined,'wallet'));
    const body=el('div');detail.append(body);area.append(detail);
    const show=()=>{if(detail.open&&profileSection.open)void load(m,body)};detail.addEventListener('toggle',show);
   }
   if(!methods.length)area.setAttribute('aria-label','Nenhum método selecionado');else area.removeAttribute('aria-label');
  }
  async function load(m,body){
   if(stamp!==generation||!body.isConnected)return;let rec=profiles.get(m.id);if(rec?.loading)return;
   if(!rec){
    rec={loading:true,version:null,initial:null,draft:null,remove:false};profiles.set(m.id,rec);body.replaceChildren(el('p','Carregando dados…','muted'));
    try{const response=item?await api.profile('read',item.id,m.id,null,{}):{profile:null};if(stamp!==generation||!body.isConnected){if(stamp===generation&&profiles.get(m.id)===rec)profiles.delete(m.id);return}
     const p=response.profile,initial={identifierType:p?.identifierType||(m.detailKind==='pix'&&m.type==='money'?'CPF':m.detailKind==='poppo'?'ID Poppo':'Identificador'),identifier:p?.identifier??'',holder:m.type==='coins'?'':p?.holder??'',extra:p?.extra??''};
     Object.assign(rec,{loading:false,version:p?.version??null,initial,draft:{...initial}});
    }catch(e){if(stamp!==generation||!body.isConnected)return;profiles.delete(m.id);if(denied(e))return;body.replaceChildren(el('p','Não foi possível carregar os dados deste método.','danger'),button('Tentar novamente',()=>void load(m,body)));return}
   }
   if(!rec.draft)return;body.replaceChildren();const disabled=!m.active||item?.active===false;
   const field=(key,label,opts)=>{const l=el('label',label),n=el(opts?'select':'input');if(opts){for(const t of opts){const o=el('option',t);o.value=t;n.append(o)}}else{n.type='text';n.maxLength=key==='holder'?150:300;n.autocomplete='off'}n.value=rec.draft[key]??'';n.disabled=disabled||rec.remove;n.addEventListener('input',()=>{rec.draft[key]=n.value});l.append(n);body.append(l)};
   if(m.detailKind==='pix'&&m.type==='money')field('identifierType','Tipo de chave PIX',['CPF','CNPJ','Email','Telefone','Aleatória']);
   field('identifier',labels[m.detailKind]||labels.custom);if(m.type!=='coins')field('holder','Titular');field('extra','Informação complementar (opcional)');
   if(rec.version&&!disabled){body.append(button(rec.remove?'Manter dados existentes':'Remover dados de recebimento',()=>{if(rec.remove||confirm('Remover os dados deste método ao salvar o beneficiário?')){rec.remove=!rec.remove;void load(m,body)}}));if(rec.remove)body.append(el('p','Os dados serão removidos ao salvar.','attention'))}
   if(disabled)body.append(el('p','Método ou beneficiário inativo. Dados preservados, edição bloqueada.','muted'));
  }
  profileSection.addEventListener('toggle',()=>{if(!profileSection.open)return;for(const detail of area.querySelectorAll('details[open]')){const method=state.methods.find(m=>m.id===detail.dataset.method);if(method)void load(method,detail.lastElementChild)}});
  refresh();
 }
 function payload(values){
  if(!categoryIds.size||!methodIds.size||!methodIds.has(habitual))throw Error('Selecione pelo menos uma categoria, um método e o método habitual.');
  const result=[];for(const [id,p] of profiles){
   if(p.loading)throw Error('Aguarde a leitura dos dados de recebimento.');
   if(!methodIds.has(id)||!p.draft)continue;
   if(p.remove){result.push({action:'delete',methodId:id,version:p.version,values:{}});continue}
   const d=Object.fromEntries(Object.entries(p.draft).map(([k,v])=>[k,String(v).trim()]));
   if(!p.version&&!d.identifier&&!d.holder&&!d.extra)continue;
   if(same(d,p.initial))continue;
   if(!d.identifier)throw Error('Informe os dados de recebimento ou remova explicitamente o cadastro do método.');
   const method=getState().methods.find(m=>m.id===id);if(method?.type==='money'&&!d.holder)throw Error('Informe o titular de '+method.name+'.');
   if(method?.type==='coins')d.holder='';
   result.push({action:'save',methodId:id,version:p.version,values:d});
  }
  return {name:values.name,poppo:values.poppo,categoryIds:[...categoryIds],methodIds:[...methodIds],methodId:habitual,profiles:result};
 }
 return {open,payload,reset};
}
