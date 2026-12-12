// Finance version watcher. Adapted from the Events manifest/probe design; no automatic navigation.
const identity=/^finance-[a-f0-9]{24}$/;
const versionPattern=/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/;
const interval=60000;
export function installFinanceUpdates({isBusy=()=>false}={}){
 const current=document.querySelector('meta[name="tla-finance-build-id"]')?.content||'';
 const currentVersion=document.querySelector('meta[name="tla-finance-version"]')?.content||'';
 // Preview/homologation intentionally lack a production identity.
 if(!identity.test(current)||!versionPattern.test(currentVersion))return;
 const box=document.querySelector('#finance-update'),message=document.querySelector('#finance-update-message'),apply=document.querySelector('#finance-update-apply'),later=document.querySelector('#finance-update-later'),checkButton=document.querySelector('#finance-update-check'),status=document.querySelector('#finance-update-status');
 if(!box||!message||!apply||!later||!checkButton||!status)return;
 let pending=null,checking=null,deferred='',applying=false,lastCheck=0,stopped=false,feedbackTimer=null;
 const controller=new AbortController(),signal=controller.signal;
 const formDirty=new WeakMap();
 const snapshot=form=>JSON.stringify([...form.elements].filter(f=>!f.disabled&&f.matches('input:not([type=hidden]),textarea,select')).map(f=>[f.name||f.id,f.type==='checkbox'||f.type==='radio'?f.checked:f.value]));
 const visible=form=>form.isConnected&&!form.closest('[hidden],dialog:not([open])')&&form.getClientRects().length>0;
 const unsafe=()=>isBusy()||!!document.querySelector('dialog[open]')||[...document.forms].some(f=>{const state=formDirty.get(f);return visible(f)&&state?.edited&&(state.before===null||state.before!==snapshot(f))});
 document.addEventListener('focusin',event=>{const form=event.target?.closest?.('form');if(form&&!formDirty.has(form))formDirty.set(form,{before:snapshot(form),edited:false});},{capture:true,signal});
 function edited(event){if(!event.isTrusted)return;const form=event.target?.closest?.('form');if(form){const state=formDirty.get(form)||{before:null,edited:false};state.edited=true;formDirty.set(form,state);}}
 for(const type of ['input','change'])document.addEventListener(type,edited,{capture:true,signal});
 document.addEventListener('reset',e=>formDirty.delete(e.target),{capture:true,signal});
 const feedback=(text,quiet=false)=>{clearTimeout(feedbackTimer);status.textContent=text;status.hidden=false;if(quiet)feedbackTimer=setTimeout(()=>{if(status.textContent===text)status.hidden=true;},5000);};
 function render(){
  if(!pending){box.hidden=true;return;}
  if(deferred===pending.moduleBuildId){box.hidden=true;return;}
  message.textContent='Financeiro v'+pending.appVersion+' disponível. Atualize quando terminar as suas alterações.';
  box.hidden=false;
 }
 async function readManifest(){
  const url=new URL('./version.json',location.href);url.searchParams.set('tla_finance_probe',Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
  const response=await fetch(url.href,{cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('manifest');
  const next=await response.json();if(!identity.test(next?.moduleBuildId||'')||!versionPattern.test(next?.appVersion||''))throw Error('manifest');
  return next;
 }
 async function check(manual=false){
  if(stopped||(!manual&&document.hidden))return;
  if(manual){deferred='';feedback('Verificando atualizações…');checkButton.disabled=true;}
  if(checking){const ok=await checking;if(manual&&!stopped){render();feedback(ok?(pending?'Nova versão disponível.':'O Financeiro está atualizado.'):'Não foi possível verificar atualizações. Tente novamente.',true);checkButton.disabled=false;}return ok;}
  checking=(async()=>{try{const next=await readManifest();lastCheck=Date.now();if(stopped)return false;if(next.moduleBuildId===current){pending=null;deferred='';render();if(manual)feedback('O Financeiro está atualizado.',true);return true;}pending=next;render();if(manual)feedback('Nova versão disponível.',true);return true;}catch{if(manual&&!stopped)feedback('Não foi possível verificar atualizações. Tente novamente.',true);return false;}finally{checking=null;checkButton.disabled=false;}})();return checking;
 }
 async function verifyHtml(next){
  const filename=location.pathname.endsWith('/')?'index.html':location.pathname.split('/').pop()||'index.html';
  const url=new URL('./'+filename,location.href);url.searchParams.set('tla_finance_html_probe',next.moduleBuildId);url.searchParams.set('at',Date.now().toString(36));
  const response=await fetch(url.href,{cache:'no-store',headers:{Accept:'text/html'},signal:AbortSignal.timeout(15000)});
  if(!response.ok)return false;
  const html=await response.text();
  return html.match(/<meta\s+name=["']tla-finance-build-id["']\s+content=["']([^"']+)/i)?.[1]===next.moduleBuildId;
 }
 checkButton.hidden=false;
 checkButton.addEventListener('click',()=>void check(true),{signal});
 later.addEventListener('click',()=>{if(pending)deferred=pending.moduleBuildId;box.hidden=true;feedback('Atualização adiada.',true);},{signal});
 apply.addEventListener('click',async()=>{
  if(applying||!pending)return;
  if(unsafe()){message.textContent='Conclua ou cancele a edição antes de atualizar. Nenhum dado será descartado.';return;}
  const target=pending;applying=true;apply.disabled=true;
  try{
   if(!await verifyHtml(target)){message.textContent='A publicação ainda está em andamento. Tente novamente.';return;}
   if(stopped||pending?.moduleBuildId!==target.moduleBuildId||unsafe()){message.textContent='Conclua as alterações ou verifique a nova versão novamente.';return;}
   const url=new URL(location.href);url.searchParams.set('tla_finance_build',target.moduleBuildId);
   location.replace(url.href);
  }catch{message.textContent='Não foi possível confirmar a nova página. Tente novamente.';}
  finally{applying=false;apply.disabled=false;}
 },{signal});
 const timer=setInterval(()=>void check(),interval);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();},{signal});
 window.addEventListener('online',()=>void check(),{signal});
 window.addEventListener('focus',()=>{if(Date.now()-lastCheck>15000)void check();},{signal});
 window.addEventListener('pagehide',e=>{if(e.persisted)return;stopped=true;clearInterval(timer);clearTimeout(feedbackTimer);controller.abort();},{signal});
 window.addEventListener('pageshow',e=>{if(e.persisted)void check();},{signal});
 void check();
}
