// Only server-authorized responses populate the private UI. No financial cache.
export class FinanceError extends Error {
 constructor(code,message){super(message);this.code=code;}
}
const messages={'42501':'Acesso exclusivo ao Super Admin.','PT401':'Sessão expirada ou revogada.','40001':'Outro dispositivo alterou este registro. Atualize e tente novamente.','23505':'Já existe um registro com estes dados.','23503':'Registro em uso. Arquive em vez de excluir.','22023':'Dados inválidos ou referência arquivada.','22P02':'Dados inválidos.','P0002':'Registro não encontrado.','P0001':'Confirmação inválida ou expirada. Confirme novamente.'};
export const isDenied=e=>['42501','PT401','PGRST301','PGRST302','401','403'].includes(e?.code);
export function createFinanceApi(db){
 async function raw(name,args){
  const {data,error}=await db.rpc(name,args);
  if(error)throw new FinanceError(error.code,messages[error.code]||'Não foi possível concluir a operação. Tente novamente.');
  return data;
 }
 async function checked(name,args){const data=await raw(name,args);
  if(!data||!Array.isArray(data.methods)||!Array.isArray(data.categories)||!Array.isArray(data.beneficiaries)||!data.settings)throw new FinanceError('PROTOCOL','Resposta indisponível. Tente novamente.');
  return data;
 }
 const invoke=(p_action,p_kind=null,p_id=null,p_expected=null,p_values={})=>checked('tla_finance_catalog',{p_action,p_kind,p_id,p_expected,p_values});
 return {revision:async()=>{const token=await raw('tla_finance_revision',{});if(typeof token!=='string'||!(/^[a-f0-9]{32}$/).test(token))throw new FinanceError('PROTOCOL','Resposta indisponível. Tente novamente.');return token},expensePage:({view,month,beneficiary,query,cursor,limit=40})=>raw('tla_finance_expense_page',{p_view:view,p_month:month?month+'-01':null,p_beneficiary:beneficiary||null,p_query:query,p_cursor_date:cursor?.date??null,p_cursor_id:cursor?.id??null,p_limit:limit}),confirm:async(context,password)=>{const {data,error}=await db.functions.invoke('tla-finance-security',{body:{...context,password}});if(error||!data?.proof)throw new FinanceError('CONFIRMATION','Não foi possível confirmar a palavra-passe. Verifique a senha ou aguarde se atingiu o limite de tentativas.');return data.proof},reminders:(p_action='read',p_id=null)=>raw('tla_finance_reminders',{p_action,p_id}),profile:(p_action,p_beneficiary,p_method,p_expected,p_values)=> (p_action==='read'?raw:checked)('tla_finance_profile',{p_action,p_beneficiary,p_method,p_expected,p_values}),paymentList:(p_method,p_until,p_from)=>raw('tla_finance_payment_list',{p_method,p_until,p_from}),event:(p_action,p_request,item,p_values)=>checked('tla_finance_event',{p_action,p_request,p_id:item?.id??null,p_expected:item?.version??null,p_values}),plan:(p_action,p_request,p_values)=>checked('tla_finance_plan',{p_action,p_request,p_values}),expense:(p_action,p_request,item,p_values)=>checked('tla_finance_expense',{p_action,p_request,p_id:item?.id??null,p_expected:item?.version??null,p_values}),read:()=>invoke('read'),change:(kind,action,item,values={})=>invoke(action,kind,item?.id??null,item?.version??null,values),settings:(version,values)=>invoke('settings',null,null,version,values)};
}
