// One-time password entry. Never persist password or proof; no logging.
const criticalActions={income:['reverse','cancel','partner_delete','category_delete'],expense:['reverse'],event:['movement','reverse','budget','sponsor_edit','allocation_edit','payout'],plan:['cancel'],profile:['save','delete'],catalog:['delete','settings']};
const sessionAuthorized=new Set(["beneficiary:save","profile:save","profile:delete","catalog:delete","catalog:settings","expense:reverse","plan:cancel","event:budget","event:movement","event:reverse","event:sponsor_edit","event:allocation_edit","event:payout"]);
export function requiresPassword(context){return !!context&&!sessionAuthorized.has(context.operation)}
export function confirmationContext(kind,action,item,values,request){
 if(kind==='beneficiary')return values.profiles?.length?{operation:'beneficiary:save',target:request,values:{id:item?.id??null,expected:item?.version==null?null:String(item.version),values}}:null;
 const scope=kind==='settings'?'catalog':Object.hasOwn(criticalActions,kind)?kind:'catalog';
 if(!criticalActions[scope].includes(action))return null;
 const expected=item?.version==null?null:String(item.version);
 const operation=scope+':'+action;
 if(scope==='profile')return {operation,target:item.id,values:{values:values.values,method:values.method,expected:values.version==null?null:String(values.version)}};
 if(scope==='expense'||scope==='event'||scope==='income')return {operation,target:request,values:{values,id:item?.id??null,expected}};
 if(scope==='plan')return {operation,target:request,values:{values}};
 return {operation,target:item?.id??'00000000-0000-0000-0000-000000000000',values:{values,kind:kind==='settings'?null:kind,expected}};
}
export function attachProof(kind,values,proof){return kind==='profile'?{...values,values:{...values.values,_proof:proof}}:{...values,_proof:proof}}
export function createPasswordDialog(doc){
 const dialog=doc.querySelector('#confirmation'),form=dialog.querySelector('form'),input=dialog.querySelector('input'),cancel=dialog.querySelector('[data-cancel]'),label=dialog.querySelector('#confirmation-operation');
 let pending=null;
 function settle(value){const fn=pending;pending=null;input.value='';if(dialog.open)dialog.close();fn?.(value)}
 form.addEventListener('submit',e=>{e.preventDefault();if(input.value)settle(input.value)});
 cancel.addEventListener('click',()=>settle(null));dialog.addEventListener('cancel',e=>{e.preventDefault();settle(null)});
 return {ask(operation){if(pending)settle(null);label.textContent=({pay:'Registrar pagamento',reverse:'Reverter movimentação',movement:'Registrar movimentação',budget:'Alterar prêmio',sponsor_edit:'Corrigir patrocínio',allocation_edit:'Corrigir distribuição',payout:'Definir entrega TLA',cancel:'Cancelar ocorrências',save:'Salvar dados de recebimento',delete:'Excluir registro',settings:'Alterar configurações'})[operation.split(':')[1]]||'Confirmar operação';return new Promise(resolve=>{pending=resolve;dialog.showModal();input.focus()})},clear:()=>settle(null)};
}
