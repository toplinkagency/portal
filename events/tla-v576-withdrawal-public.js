/* V5.7.6: public withdrawal request; no cancellation occurs in the browser. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const ENDPOINT="https://zuhozwndujsnnxkrcopk.supabase.co/functions/v1/tla-withdrawal";
const SITE_KEY="0x4AAAAAAFryZbTtLGzNVwh4";
const SCRIPT="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const ID=/^[0-9]{1,30}$/;
let deadlineAt=Infinity,deadlineExpired=false,deadlineTimer=null;
const expired=()=>deadlineExpired||performance.now()>deadlineAt;
let current=null, widget=null, token="",issued=0, busy=false, result=false, generation=0, task=null, controller=null;
const reason=()=>($("v576-reason")?.value||"").trim();
const valid=()=>ID.test($("v576-poppo")?.value.trim()||"")&&[...reason()].length>=5&&[...reason()].length<=300&&$("v576-confirm")?.checked;
function message(text,kind="neutral"){
 const node=$("v576-message");if(node){node.textContent=text;node.dataset.kind=kind;}
}
function sync(){
 const node=$("v576-submit");if(node)node.disabled=busy||!current||expired()||!valid()||!token||Date.now()-issued>=240000;
 const count=$("v576-count");if(count)count.textContent=[...($("v576-reason")?.value||"")].length+"/300";
}
function clearWidget(){
 token="";issued=0;
 if(widget!==null){try{window.turnstile?.remove(widget);}catch{}widget=null;}
 $("v576-captcha")?.replaceChildren();sync();
}
function renderDeadline(){
 clearTimeout(deadlineTimer);deadlineTimer=null;
 if(!current)return;
 if(expired()){
   deadlineExpired=true;
   if(!busy&&!result){
     $("v576-form").hidden=true;$("v576-deadline").hidden=false;
     clearWidget();
   }
   sync();
 }else if(Number.isFinite(deadlineAt)){
   deadlineTimer=setTimeout(renderDeadline,Math.min(2147483647,Math.max(1,Math.ceil(deadlineAt-performance.now())+1)));
 }
}
function resetToken(){
 token="";issued=0;
 if(widget!==null){try{window.turnstile?.reset(widget);}catch{clearWidget();}}
 sync();
}
function loadTurnstile(){
 if(window.turnstile?.render)return Promise.resolve(window.turnstile);
 if(task)return task;
 task=new Promise((resolve,reject)=>{
   let elapsed=0;
   if(![...document.scripts].some(s=>s.src.startsWith("https://challenges.cloudflare.com/turnstile/v0/api.js"))){
     const script=document.createElement("script");script.src=SCRIPT;script.async=true;script.referrerPolicy="no-referrer";
     script.onerror=()=>{script.remove();reject(new Error("captcha"));};document.head.append(script);
   }
   const poll=()=>{
     if(window.turnstile?.render){resolve(window.turnstile);return;}
     if((elapsed+=150)>15000){reject(new Error("captcha"));return;}
     setTimeout(poll,150);
   };poll();
 }).catch(error=>{task=null;throw error;});
 return task;
}
async function prepare(){
 if(widget!==null||!current||result||expired()){renderDeadline();return;}
 const rev=generation;
 $("v576-retry").hidden=true;
 try{
   const turnstile=await loadTurnstile();
   if(rev!==generation||!$("v576-details").open||widget!==null||!current||result||expired())return;
   widget=turnstile.render($("v576-captcha"),{
     sitekey:SITE_KEY,action:"tla_withdrawal",theme:"dark",size:"flexible",appearance:"interaction-only",
     callback:value=>{if(rev!==generation)return;token=typeof value==="string"?value:"";issued=Date.now();sync();},
     "expired-callback":()=>{if(rev!==generation)return;token="";issued=0;message("A verificação expirou. Faça uma nova verificação.","error");$("v576-retry").hidden=false;sync();},
     "error-callback":()=>{if(rev!==generation)return true;token="";issued=0;message("Verificação de segurança indisponível. Tente novamente.","error");$("v576-retry").hidden=false;sync();return true;},
     "timeout-callback":()=>{if(rev!==generation)return;token="";issued=0;message("Tempo de verificação esgotado.","error");$("v576-retry").hidden=false;sync();}
   });
 }catch{if(rev===generation){message("Não foi possível carregar a verificação. Tente novamente.","error");$("v576-retry").hidden=false;}}
}
function update(event){
 const eligible=event?.id&&event.withdrawal_requests_enabled===true;
 const next=eligible?event.id:null;
 if(next!==current){
   generation++;controller?.abort();controller=null;busy=false;result=false;clearWidget();
   $("v576-form").reset();$("v576-form").hidden=false;$("v576-result").hidden=true;
   $("v576-details").open=false;message("");
 }
 current=next;
 const deadline=Date.parse(event?.withdrawal_deadline||"");
 const serverTime=Date.parse(event?.withdrawal_server_time||"");
 const closed=event?.withdrawal_deadline_expired===true;
 deadlineExpired=closed||!Number.isFinite(deadline)||!Number.isFinite(serverTime);
 deadlineAt=deadlineExpired?Infinity:performance.now()+deadline-serverTime;
 $("v576-public").hidden=!current;
 $("v576-deadline").hidden=true;
 if(!result)$("v576-form").hidden=false;
 renderDeadline();sync();
}
async function submit(e){
 e.preventDefault();
 if(expired()){renderDeadline();return;}
 if(busy||!current||!valid()||!token||Date.now()-issued>=240000)return;
 const rev=generation,eventId=current,challenge=token;
 busy=true;token="";sync();message("Enviando solicitação…");
 const activeController=new AbortController();controller=activeController;
 const timeout=setTimeout(()=>activeController.abort(),15000);
 try{
   const response=await fetch(ENDPOINT,{method:"POST",cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",headers:{"content-type":"application/json"},
     body:JSON.stringify({event_id:eventId,poppo_id:$("v576-poppo").value.trim(),reason:reason(),confirmed:true,turnstile_token:challenge}),
     signal:activeController.signal});
   const data=await response.json();
   if(rev!==generation)return;
   if(data.code==="DEADLINE_EXPIRED"){deadlineExpired=true;return;}
   if(!response.ok||data.code!=="RECEIVED"){
     const errors={RATE_LIMITED:"Muitas tentativas. Tente novamente mais tarde.",CHALLENGE_FAILED:"Verificação inválida. Faça uma nova verificação.",INVALID_INPUT:"Confira os dados informados."};
     message(errors[data.code]||"Não foi possível enviar. Tente novamente.","error");
     return;
   }
   result=true;clearWidget();$("v576-form").reset();$("v576-form").hidden=true;$("v576-result").hidden=false;
   $("v576-result").focus({preventScroll:true});
 }catch{if(rev===generation)message("Não foi possível confirmar o envio. Você pode tentar novamente.","error");}
 finally{
   clearTimeout(timeout);
   if(rev===generation){busy=false;controller=null;if(!result&&!expired())resetToken();renderDeadline();sync();}
 }
}
function init(){
 if(!$("v576-public"))return;
 $("v576-details").addEventListener("toggle",()=>{
   if($("v576-details").open){void prepare();}
   else{generation++;controller?.abort();controller=null;busy=false;clearWidget();if(!result)message("");}
 });
 $("v576-form").addEventListener("input",sync);
 $("v576-form").addEventListener("change",sync);
 $("v576-form").addEventListener("submit",submit);
 $("v576-retry").addEventListener("click",()=>{message("");$("v576-retry").hidden=true;if(widget!==null)resetToken();else void prepare();});
 $("v576-done").addEventListener("click",()=>{result=false;$("v576-result").hidden=true;$("v576-form").hidden=false;$("v576-details").open=false;message("");renderDeadline();sync();$("v576-details").querySelector("summary").focus();});
 window.TLA_V576_PUBLIC=Object.freeze({update});
 document.dispatchEvent(new Event("tla:withdrawal-ready"));
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
