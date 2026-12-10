/* InstallAssistant owns the browser install prompt for exactly one application page. */
(()=>{
"use strict";
const admin=document.body.classList.contains("admin-page"),locale=admin?"pt-PT":"pt-BR",app=admin?"TLA Admin":"TLA Events";
const trigger=document.getElementById(admin?"install-admin":"install-app");if(!trigger)return;
const help=document.getElementById("install-guide-help"),mode=matchMedia("(display-mode: standalone)");
const txt=(br,pt=br)=>admin?pt:br;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
function icon(name){const ns="http://www.w3.org/2000/svg",s=document.createElementNS(ns,"svg"),use=document.createElementNS(ns,"use");s.setAttribute("aria-hidden","true");s.setAttribute("focusable","false");use.setAttribute("href","./tla-public-icons.svg#"+name);s.append(use);return s;}
function button(label,fn,glyph){const b=el("button");b.type="button";if(glyph)b.append(icon(glyph));b.append(label);b.addEventListener("click",fn);return b;}
function environment(n=navigator){
 const ua=n.userAgent||"",platform=n.userAgentData?.platform||n.platform||"",brands=(n.userAgentData?.brands||[]).map(b=>b.brand).join(" ");
 const os=/iPad/.test(ua)||/Mac/.test(platform)&&n.maxTouchPoints>1?"ipad":/iPhone|iPod/.test(ua)?"iphone":/Android/i.test(ua+" "+platform)?"android":/CrOS/.test(ua)?"chromeos":/Win/i.test(platform+" "+ua)?"windows":/Mac/i.test(platform+" "+ua)?"mac":/Linux/i.test(platform+" "+ua)?"linux":"other";
 const browser=/Instagram|FBAN|FBAV|WhatsApp|; wv\)/i.test(ua)?"internal":/SamsungBrowser/i.test(ua)?"samsung":/Edg(?:e|A|iOS)?\/|Microsoft Edge/i.test(ua+" "+brands)?"edge":/OPR\/|Opera/i.test(ua+" "+brands)?"opera":n.brave||/Brave/i.test(brands)?"brave":/Firefox|FxiOS/i.test(ua)?"firefox":/Chrome|CriOS|Chromium/i.test(ua+" "+brands)?"chrome":/Safari/.test(ua)?"safari":"other";
 return {os,browser};
}
let deferred=null,installed=false,busy=false,guideLoading=null,dialog,anchor,os,browser,uiLanguage=null,index=0,large=false;
const standalone=()=>mode.matches||navigator.standalone===true;
function sync(){trigger.hidden=installed||standalone();if(help)help.hidden=trigger.hidden;trigger.disabled=busy;trigger.setAttribute("aria-busy",String(busy));}
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();deferred=event;sync();});
window.addEventListener("appinstalled",()=>{installed=true;deferred=null;sync();if(dialog?.open)dialog.close();});
mode.addEventListener("change",()=>{sync();if(standalone()&&dialog?.open)dialog.close();});
function loadGuides(){
 if(window.TLAInstallGuides)return Promise.resolve(window.TLAInstallGuides);
 if(!guideLoading){guideLoading=new Promise((resolve,reject)=>{const script=el("script");script.src="./tla-install-guides.js";script.onload=()=>window.TLAInstallGuides?resolve(window.TLAInstallGuides):reject(Error("guide"));script.onerror=()=>reject(Error("load"));document.head.append(script);}).catch(e=>{guideLoading=null;throw e;});}
 return guideLoading;
}
function make(){
 dialog=el("dialog",null,"install-assistant");dialog.id="smart-install";dialog.lang=locale;dialog.setAttribute("aria-labelledby","install-title");
 const header=el("header"),copy=el("div"),title=el("h2","Instalar "+app);title.id="install-title";copy.append(title,el("p",txt("Acesso rápido pelo seu dispositivo.","Acesso direto a partir do seu dispositivo.")));
 const close=button(txt("Fechar"),()=>dialog.close(),"x");close.className="install-close";header.append(icon("download"),copy,close);
 const body=el("div");body.id="install-body";body.setAttribute("aria-live","polite");dialog.append(header,body);document.body.append(dialog);
 dialog.addEventListener("close",()=>{large=false;if(anchor?.isConnected&&!anchor.hidden)anchor.focus({preventScroll:true});});
 dialog.addEventListener("cancel",e=>{if(large){e.preventDefault();large=false;render("install-zoom");}});
}
function chosen(guideLib){const choices=guideLib.variants[os]||guideLib.variants.other;if(!choices[browser]&&browser!=="other")browser="other";}
function select(labels,keys,current,change,label){const wrap=el("label",label),s=el("select");for(const k of keys){const o=el("option",labels[k]);o.value=k;s.append(o);}s.value=current;s.addEventListener("change",()=>change(s.value));wrap.append(s);return wrap;}
function safeLink(){const u=new URL(location.pathname,location.origin);const slug=new URL(location.href).searchParams.get("slug");if(!admin&&slug&&/^[\p{L}\p{N}_-]{1,140}$/u.test(slug))u.searchParams.set("slug",slug);return u.href;}
async function copyLink(target){const u=safeLink();try{await navigator.clipboard.writeText(u);target.textContent=txt("Link copiado.","Ligação copiada.");}catch{const a=el("a",u);a.href=u;target.replaceChildren(txt("Copie este endereço: ","Copie este endereço: "),a);}}
function render(focusId){
 const lib=window.TLAInstallGuides;chosen(lib);const chosenLanguage=uiLanguage||lib.browserLanguage(navigator.language,locale),chromeWindows=os==="windows"&&browser==="chrome";const guide=lib.guide(os,browser,locale,app,chosenLanguage),step=guide.steps[index];const body=dialog.querySelector("#install-body");
 const env=el("div",null,"install-env"),device=el("strong",lib.osNames[os]+" · "+lib.browserNames[browser]);
 const pick=el("details"),summary=el("summary",chromeWindows?txt("Alterar dispositivo, navegador ou idioma","Alterar dispositivo, browser ou idioma"):txt("Alterar dispositivo ou navegador","Alterar dispositivo ou browser"));pick.append(summary);
 const osSel=select(lib.osNames,Object.keys(lib.variants),os,value=>{os=value;browser=Object.keys(lib.variants[os])[0];index=0;large=false;render("install-os");},txt("Dispositivo"));
 const brSel=select(lib.browserNames,[...new Set([...Object.keys(lib.variants[os]),"other"])],browser,value=>{browser=value;index=0;large=false;render("install-browser");},txt("Navegador","Browser"));
 osSel.lastChild.id="install-os";brSel.lastChild.id="install-browser";pick.append(osSel,brSel);
 if(chromeWindows){
   device.append(el("small"," · "+lib.captureLanguages[chosenLanguage]));
   const language=select(lib.captureLanguages,Object.keys(lib.captureLanguages),chosenLanguage,value=>{uiLanguage=value;large=false;render("install-language");},txt("Idioma dos menus do Chrome","Idioma dos menus do Chrome"));language.lastChild.id="install-language";pick.append(language,el("small",txt("O idioma detectado é uma sugestão. Escolha o que aparece nos menus do seu Chrome.","O idioma detetado é uma sugestão. Escolha o que aparece nos menus do Chrome.")));
 }
 if(["install-os","install-browser","install-language"].includes(focusId))pick.open=true;env.append(device,pick);
 const counter=el("p","Passo "+(index+1)+" de "+guide.steps.length,"install-counter");
 const dots=el("nav");dots.setAttribute("aria-label","Passos do guia");dots.className="install-dots";
 guide.steps.forEach((s,i)=>{const b=button(String(i+1),()=>move(i,"install-step-"+i));b.id="install-step-"+i;b.setAttribute("aria-label","Passo "+(i+1)+" · "+s.title);if(i===index)b.setAttribute("aria-current","step");dots.append(b);});
 const figure=el("figure"),visual=el("div",null,"install-visual"),caption=el("figcaption");let photo=step.photo?.app===app?step.photo:null;
 function symbol(failed=false){visual.replaceChildren(icon(step.glyph),el("strong",step.cue));caption.textContent=failed?txt("Imagem indisponível. Siga as instruções deste passo.","Imagem indisponível. Siga as instruções deste passo."):"Ilustração do passo · "+txt("sem captura do navegador","sem captura do browser");}
 if(photo){const img=el("img");img.alt=photo.alt[locale];img.loading="lazy";img.decoding="async";img.addEventListener("error",()=>symbol(true),{once:true});img.src=photo.src;visual.append(img);caption.textContent=photo.label;}else symbol();
 const zoom=button(large?"Reduzir":"Ampliar",()=>{large=!large;render("install-zoom");},"search");zoom.id="install-zoom";zoom.setAttribute("aria-expanded",String(large));figure.classList.toggle("install-large",large);figure.append(visual,caption,zoom);
 if(step.compactMenu){const hint=el("div",null,"install-compact-hint"),bar=el("div",null,"install-compact-bar"),mark=el("span","≡","install-compact-mark");mark.setAttribute("aria-hidden","true");bar.append(mark,el("span","toplinkagency.github.io"),el("span","↻"));hint.append(el("small","Barra compacta · ilustração"),bar,el("p","Menu Página → Partilhar"),el("small","Se o botão Partilhar já estiver visível, siga a captura abaixo."));figure.prepend(hint);}
 if(step.extraPhoto?.app===app){
 const notes={
   chromeAndroid:[txt("Instalar ou criar atalho?"),txt("Escolha Instalar para abrir como aplicativo. Criar atalho abre o site em uma aba.","Escolha Instalar para abrir como aplicação. Criar atalho abre o site num separador.")],
   safariShare:[txt("Se o botão Compartilhar estiver visível","Se o botão Partilhar estiver visível"),txt("Na barra clássica do Safari, toque diretamente no ícone Compartilhar.","Na barra clássica do Safari, toque diretamente no ícone Partilhar.")],
   iosAdd:[txt("Onde fica Adicionar à Tela de Início?","Onde fica Adicionar ao ecrã principal?"),txt("Depois de Ver Mais, encontre e toque nesta opção. Se ela já estiver visível, não precisa tocar em Ver Mais.","Depois de Ver mais, encontre e toque nesta opção. Se já estiver visível, ignore Ver mais.")],
   confirm:[txt("Se aparecer ","Se surgir ")+(lib.chromeLabels[chosenLanguage]?.next||txt("Avançar","Seguinte")),step.description]
 };
 const [heading,directions]=notes[step.id],extra=el("details"),summary=el("summary",heading),words=el("p",directions),box=el("div",null,"install-visual");extra.append(summary,words,box);const loadExtra=()=>{if(!extra.open||box.childElementCount)return;const img=el("img");img.alt=step.extraPhoto.alt[locale];img.loading="lazy";img.addEventListener("error",()=>box.replaceChildren(el("small",txt("Imagem indisponível."))),{once:true});img.src=step.extraPhoto.src;box.append(img);};extra.addEventListener("toggle",loadExtra);if(step.id==="iosAdd"){extra.open=true;loadExtra();}figure.append(extra);}
 const content=el("section"),title=el("h3",step.title);title.id="install-step-title";title.tabIndex=-1;content.append(title,el("p",step.description));
 if(guide.kind==="external"||guide.kind==="alternative"||guide.id.endsWith("-edge")&&["iphone","ipad"].includes(os)||["iphone","ipad"].includes(os)&&browser==="firefox"){const status=el("p");status.setAttribute("role","status");content.append(button(txt("Copiar link","Copiar ligação"),()=>copyLink(status),"copy"),status);}
 const controls=el("footer"),prev=button(txt("Voltar","Anterior"),()=>move(index-1),"left");prev.disabled=index===0;
 const last=index===guide.steps.length-1;const next=button(last?"Entendi":txt("Próximo","Seguinte"),()=>last?dialog.close():move(index+1),last?"check-circle":"right");next.className="install-next";controls.append(prev,next);
 if(last)content.append(button("Rever instruções",()=>move(0),"refresh-cw"));
 if(admin&&last)content.append(el("small","Se a aplicação pedir autenticação, inicie sessão normalmente. As outras sessões mantêm-se."));
 const grid=el("div",null,"install-grid");grid.append(figure,content);
 body.replaceChildren(env,counter,dots,grid,controls);
 if(focusId)body.querySelector("#"+focusId)?.focus({preventScroll:true});
}
function move(n,focus="install-step-title"){index=n;large=false;render(focus);dialog.querySelector(".install-grid")?.scrollIntoView({block:"nearest"});}
async function show(from){
 if(installed||standalone())return;if(!dialog)make();
 anchor=from;({os,browser}=environment());uiLanguage=null;index=0;large=false;
 if(!dialog.open)dialog.showModal();
 const body=dialog.querySelector("#install-body");body.textContent=txt("Carregando instruções…","A carregar instruções…");dialog.querySelector(".install-close").focus({preventScroll:true});
 try{await loadGuides();if(dialog.open)render();}
 catch{body.replaceChildren(el("p",txt("Não foi possível carregar o guia. Confira a conexão e tente novamente.","Não foi possível carregar o guia. Verifique a ligação e tente novamente.")),button("Tentar novamente",()=>show(from),"refresh-cw"));}
}
async function install(){
 if(busy||standalone()||installed)return;
 if(!deferred){await show(trigger);return;}
 const native=deferred;deferred=null;busy=true;sync();let manual=false;
 try{await native.prompt();const choice=await native.userChoice;manual=choice?.outcome!=="accepted";}catch{manual=true;}
 finally{busy=false;sync();}
 if(manual&&!installed&&!standalone())await show(trigger);
}
trigger.addEventListener("click",install);help?.addEventListener("click",()=>show(help));sync();
})();
