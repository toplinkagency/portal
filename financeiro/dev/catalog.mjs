// Development-only catalog domain. Never load real financial data here.
const labels={methods:['PIX','Revolut','PayPal','Wise','MB WAY','Transferência bancária','Moedas Poppo'],categories:['Eventos','Influencers','Marketing','Design','Apoio Lives','Treinamentos','Publicidade','VAR','Psicologia']};
const normalize=s=>s.trim().replace(/\s+/gu,' ').toLocaleLowerCase('pt-PT');
const clean=s=>String(s??'').trim().replace(/\s+/gu,' ');
export function seed(){
 const methods=labels.methods.map((name,i)=>({id:'m'+i,name,type:i===6?'coins':'money',active:true}));
 const categories=labels.categories.map((name,i)=>({id:'c'+i,name,description:'',active:true}));
 return {methods,categories,beneficiaries:[{id:'b1',name:'Apresentador Demo',poppo:'',categoryId:'c0',methodId:'m6',active:true},{id:'b2',name:'Designer Demo',poppo:'',categoryId:'c3',methodId:'m0',active:true}]};
}
export function usage(state,kind,id){
 const key=kind==='methods'?'methodId':kind==='categories'?'categoryId':null;
 return key?state.beneficiaries.filter(b=>b[key]===id).length:0;
}
export function change(state,kind,action,id,values={},makeId=()=>crypto.randomUUID()){
 if(!['methods','categories','beneficiaries'].includes(kind))throw Error('Cadastro inválido.');
 const list=state[kind],old=list.find(x=>x.id===id);
 if(action!=='add'&&!old)throw Error('Registro não encontrado.');
 if(action==='delete'){
  if(usage(state,kind,id))throw Error('Registro em uso. Arquive em vez de excluir.');
  return {...state,[kind]:list.filter(x=>x.id!==id)};
 }
 if(action==='archive'||action==='restore'){
  if(kind==='beneficiaries'&&action==='restore'&&(!state.categories.some(x=>x.id===old.categoryId&&x.active)||!state.methods.some(x=>x.id===old.methodId&&x.active)))throw Error('Atualize a categoria e o método antes de reativar.');
  return {...state,[kind]:list.map(x=>x.id===id?{...x,active:action==='restore'}:x)};
 }
 if(!['add','edit'].includes(action))throw Error('Operação inválida.');
 const name=clean(values.name);
 if(!name||name.length>100)throw Error('Informe um nome de até 100 caracteres.');
 if(list.some(x=>x.id!==id&&normalize(x.name)===normalize(name)))throw Error('Este nome já existe.');
 let item={id:old?.id??makeId(),name,active:old?.active??true};
 if(kind==='methods'){
  if(!['money','coins'].includes(values.type))throw Error('Selecione o tipo de valor.');
  if(old&&old.type!==values.type&&usage(state,kind,id))throw Error('Método em uso: crie outro para alterar o tipo.');
  item.type=values.type;
 }else if(kind==='categories'){
  item.description=clean(values.description);
  if(item.description.length>300)throw Error('Descrição demasiado longa.');
 }else{
  item.poppo=clean(values.poppo);
  if(item.poppo&&!/^\d{1,30}$/.test(item.poppo))throw Error('ID Poppo inválido.');
  if(item.poppo&&list.some(x=>x.id!==id&&x.poppo===item.poppo))throw Error('ID Poppo já cadastrado.');
  for(const [key,source] of [['categoryId','categories'],['methodId','methods']]){
   const ref=state[source].find(x=>x.id===values[key]);
   if(!ref||(!ref.active&&ref.id!==old?.[key]))throw Error('Selecione uma opção ativa.');
   item[key]=ref.id;
  }
 }
 return {...state,[kind]:action==='add'?[...list,item]:list.map(x=>x.id===id?item:x)};
}
