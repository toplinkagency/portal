/* TLA Events V4.9.5 — accessible complex group/round selector.
 * The original <select> remains the only value/validation source.
 * Complex selectors open a consistent native <dialog> with a WAI-ARIA listbox.
 * Simple selectors remain native. No UA sniffing or external dependencies.
 */
(() => {
  "use strict";
  const instances=new WeakMap();
  const enhanced=new Set();
  const COMPLEX_IDS=new Set(["registration-round","v47-waitlist-group","ev-fee-select"]);
  const GROUP_PATTERN=/\b(?:Grupo|G)\s*(\d{1,2})\b/i;
  const CATEGORY=/\b(TLA|Sponsor|Público|Publico)\b/i;
  let dialog=null,heading=null,hint=null,list=null,feedback=null,active=null;
  let sequence=0;
  let scheduleQueued=false;
  const el=(tag,cls,text)=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!==undefined)node.textContent=text;
    return node;
  };
  function groupOption(select){
    const id=select.id||"";
    if(COMPLEX_IDS.has(id))return true;
    const label=(select.getAttribute("aria-label")||"")+
      " "+(select.closest("label")?.textContent?.slice(0,120)||"");
    const hasGroup=[...select.options].some(option=>GROUP_PATTERN.test(option.textContent||""));
    // Some admin dialogs insert an empty select and populate it asynchronously.
    // Label detection must not depend on options already being present.
    return /grupo|horário|horario|vaga de destino|preferência de grupo/i.test(label)
      || hasGroup;
  }
  function display(text){
    const raw=String(text||"").replace(/\s+/g," ").trim();
    const group=raw.match(GROUP_PATTERN);
    const time=raw.match(/\b(\d{1,2}:\d{2})\s*(BRT)?\b/i);
    const sponsorName=raw.match(/\bSponsor\s*·\s*(.+?)(?=\s+·\s+\d+\s+vaga|\s+[—–]\s+\d+\s+vaga|$)/i)?.[1];
    const category=sponsorName?"Sponsor · "+sponsorName:raw.match(CATEGORY)?.[1]||"";
    const count=raw.match(/\b(\d+)\s*vaga(?:\(s\)|s)?\b/i);
    const amount=count?Number(count[1]):null;
    const state=/\b(Lotado|Esgotado)\b/i.test(raw)?"Lotado":
      /inscri(?:ç|c)(?:ões|oes) fechadas/i.test(raw)?"Inscrições fechadas":"";
    const quantity=Number.isSafeInteger(amount)
      ?amount+" "+(amount===1?"vaga":"vagas"):"";
    if(!group||!time){
      return {first:raw,second:"",short:raw,category:"",empty:!raw};
    }
    const first="Grupo "+group[1]+" · "+time[1]+" BRT";
    const second=[category,quantity||state].filter(Boolean).join(" — ");
    const short="G"+group[1]+" · "+time[1]+" BRT"+
      (category?" · "+category:"")+(quantity?" · "+quantity:state?" · "+state:"");
    return {first,second,short,category:category.toLowerCase(),empty:false};
  }
  function labelOf(select){
    const explicit=select.getAttribute("aria-label");
    if(explicit?.trim())return explicit.trim();
    const label=select.labels?.[0]||select.closest("label");
    if(!label)return "Grupo e horário";
    // A native select nested inside <label> contributes the text of every
    // <option> to label.textContent. Keep only the actual label copy.
    const copy=label.cloneNode(true);
    copy.querySelectorAll("select,option,button,input,textarea,.tla-picker-announcement").forEach(node=>node.remove());
    return copy.textContent?.replace(/\s+/g," ").trim().slice(0,100)||"Grupo e horário";
  }
  function ensureDialog(){
    if(dialog)return;
    dialog=el("dialog","tla-choice-dialog");
    dialog.setAttribute("aria-labelledby","tla-choice-title");
    const head=el("div","tla-choice-header");
    heading=el("h2","tla-choice-title","Escolha um grupo");
    heading.id="tla-choice-title";
    hint=el("p","tla-choice-hint","Selecione uma opção. As vagas são confirmadas ao enviar.");
    head.append(heading,hint);
    list=el("div","tla-choice-list");
    list.id="tla-choice-options";
    list.tabIndex=0;
    list.setAttribute("role","listbox");
    list.setAttribute("aria-labelledby",heading.id);
    feedback=el("p","tla-choice-message");
    feedback.setAttribute("role","status");
    feedback.setAttribute("aria-live","polite");
    const cancel=el("button","tla-choice-cancel secondary","Cancelar");
    cancel.type="button";
    cancel.addEventListener("click",()=>dialog.close());
    dialog.append(head,list,feedback,cancel);
    document.body.append(dialog);
    dialog.addEventListener("close",()=>{
      const previous=active;
      active=null;
      list.removeAttribute("aria-activedescendant");
      if(previous){
        previous.button.setAttribute("aria-expanded","false");
        if(previous.button.isConnected&&!previous.button.disabled){
          previous.button.focus({preventScroll:true});
        }
      }
    });
    dialog.addEventListener("click",event=>{
      if(event.target===dialog)dialog.close();
    });
    dialog.addEventListener("keydown",event=>{
      if(!active)return;
      if(event.key==="Escape"){event.preventDefault();dialog.close();return;}
      if(document.activeElement!==list)return;
      const available=active.options.filter(item=>!item.disabled);
      if(!available.length)return;
      const index=available.findIndex(item=>item.index===active.highlighted);
      const nextKey=event.key==="ArrowDown"||event.key==="ArrowRight";
      const prevKey=event.key==="ArrowUp"||event.key==="ArrowLeft";
      let next=null;
      if(nextKey)next=available[(index+1+available.length)%available.length];
      else if(prevKey)next=available[(index-1+available.length)%available.length];
      else if(event.key==="Home")next=available[0];
      else if(event.key==="End")next=available[available.length-1];
      else if(event.key==="Enter"||event.key===" "){
        event.preventDefault();
        const chosen=active.options.find(item=>item.index===active.highlighted);
        if(chosen&&!chosen.disabled)commit(active,chosen.value);
        return;
      }else if(event.key.length===1&&!event.ctrlKey&&!event.altKey&&!event.metaKey){
        const typed=event.key.toLocaleLowerCase("pt");
        next=available.find(item=>
          item.first.toLocaleLowerCase("pt").includes(typed)&&item.index!==active.highlighted);
      }
      if(next){event.preventDefault();highlight(active,next.index);}
    });
  }
  function highlight(instance,index){
    instance.highlighted=index;
    for(const node of list.querySelectorAll('[role="option"]')){
      const on=Number(node.dataset.optionIndex)===index;
      node.classList.toggle("tla-choice-current",on);
    }
    const node=list.querySelector('[data-option-index="'+index+'"]');
    if(node){
      list.setAttribute("aria-activedescendant",node.id);
      node.scrollIntoView({block:"nearest"});
    }
  }
  function renderOptions(instance){
    if(active!==instance||!dialog?.open)return;
    list.replaceChildren();
    instance.options=[...instance.select.options].map((option,index)=>({
      index,value:option.value,first:display(option.textContent).first,
      disabled:option.disabled||instance.select.disabled
    }));
    let selectedIndex=-1;
    instance.options.forEach(entry=>{
      const option=instance.select.options[entry.index];
      const parsed=display(option.textContent);
      const row=el("div","tla-choice-option");
      row.id="tla-choice-option-"+(++sequence);
      row.dataset.optionIndex=String(entry.index);
      row.setAttribute("role","option");
      row.setAttribute("aria-selected",String(option.selected&&!option.disabled));
      row.setAttribute("aria-disabled",String(entry.disabled));
      row.classList.toggle("tla-choice-disabled",entry.disabled);
      if(parsed.category)row.dataset.category=parsed.category;
      const first=el("span","tla-choice-primary",parsed.first);
      row.append(first);
      if(parsed.second)row.append(el("span","tla-choice-secondary",parsed.second));
      if(option.selected&&!entry.disabled)selectedIndex=entry.index;
      if(!entry.disabled){
        row.addEventListener("click",()=>commit(instance,entry.value));
      }else{
        row.addEventListener("click",()=>{
          feedback.textContent="Esta opção não está disponível.";
          list.focus({preventScroll:true});
        });
      }
      list.append(row);
    });
    const firstAvailable=instance.options.find(item=>!item.disabled);
    if(firstAvailable){
      const preferred=instance.options.find(item=>item.index===instance.highlighted&&!item.disabled);
      highlight(instance,preferred?.index??(selectedIndex>=0?selectedIndex:firstAvailable.index));
      feedback.textContent="";
    }else{
      list.removeAttribute("aria-activedescendant");
      feedback.textContent="Não existem opções disponíveis neste momento.";
    }
  }
  function commit(instance,value){
    const option=[...instance.select.options].find(item=>item.value===value&&!item.disabled);
    if(!option||instance.select.disabled){
      feedback.textContent="Esta opção deixou de estar disponível. Escolha outra.";
      instance.sync();
      renderOptions(instance);
      return;
    }
    dialog.close();
    if(instance.select.value!==value){
      // A deliberate selection (including the empty option) supersedes the
      // stored value before input/change listeners run. Otherwise sync()
      // restores the old non-empty selection during the change event.
      instance.selected=value;
      instance.select.value=value;
      instance.select.dispatchEvent(new Event("input",{bubbles:true}));
      instance.select.dispatchEvent(new Event("change",{bubbles:true}));
    }
    instance.sync();
  }
  function open(instance){
    if(instance.select.disabled)return;
    ensureDialog();
    if(dialog.open)dialog.close();
    active=instance;
    instance.highlighted=-1;
    instance.button.setAttribute("aria-expanded","true");
    heading.textContent=labelOf(instance.select);
    hint.textContent=instance.select.id==="ev-fee-select"
      ?"A taxa será aplicada ao criar o evento."
      :"Selecione uma opção. As vagas são confirmadas ao enviar.";
    dialog.showModal();
    renderOptions(instance);
    list.focus({preventScroll:true});
  }
  function mount(select){
    if(instances.has(select)||!groupOption(select))return;
    const button=el("button","tla-picker-trigger secondary");
    button.type="button";
    button.setAttribute("aria-haspopup","dialog");
    button.setAttribute("aria-expanded","false");
    button.setAttribute("aria-controls","tla-choice-options");
    const value=el("span","tla-picker-value");
    const chevron=el("span","tla-picker-chevron","⌄");
    chevron.setAttribute("aria-hidden","true");
    const message=el("span","tla-picker-announcement");
    message.setAttribute("role","status");
    message.setAttribute("aria-live","polite");
    button.append(value,chevron);
    select.insertAdjacentElement("afterend",button);
    button.insertAdjacentElement("afterend",message);
    select.classList.add("tla-picker-native");
    select.setAttribute("aria-hidden","true");
    select.tabIndex=-1;
    const instance={
      select,button,value,message,highlighted:-1,options:[],
      selected:select.value,
      sync(){
        if(!select.isConnected)return;
        const old=this.selected;
        const valid=[...select.options].some(o=>o.value===old&&!o.disabled);
        if(old&&valid&&select.value!==old){
          // Repeated API refreshes can rebuild <option> elements and reset the
          // browser's selection even when the original slot remains available.
          select.value=old;
        }else if(old&&!valid&&!select.disabled){
          select.value="";
          message.textContent="A seleção anterior deixou de estar disponível. Escolha um novo grupo.";
        }
        const current=[...select.options].find(o=>o.value===select.value&&!o.disabled);
        const info=current?display(current.textContent):null;
        value.textContent=info
          ?(window.matchMedia("(max-width: 600px)").matches?info.short:
             current.textContent.replace(/\s+/g," ").trim())
          :"Selecione um grupo e horário";
        button.setAttribute("aria-label",labelOf(select)+": "+value.textContent);
        button.disabled=select.disabled||![...select.options].some(o=>!o.disabled);
        this.selected=select.value;
        if(active===this&&dialog.open)renderOptions(this);
      }
    };
    instances.set(select,instance);
    enhanced.add(instance);
    select.addEventListener("change",()=>{instance.sync();message.textContent="";});
    select.addEventListener("invalid",event=>{
      event.preventDefault();
      message.textContent="Selecione um grupo disponível antes de continuar.";
      button.focus();
    });
    button.addEventListener("click",()=>{instance.sync();open(instance);});
    const changes=new MutationObserver(()=>instance.sync());
    changes.observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:["disabled","selected","label"]});
    select.form?.addEventListener("reset",()=>queueMicrotask(()=>instance.sync()));
    instance.sync();
  }
  function scan(root){
    if(root.nodeType===1&&root.matches?.("select"))mount(root);
    for(const select of root.querySelectorAll?.("select")||[])mount(select);
  }
  function sweep(){
    for(const instance of enhanced){
      if(instance.select.isConnected)continue;
      if(active===instance&&dialog?.open)dialog.close();
      instance.button.remove();
      instance.message.remove();
      enhanced.delete(instance);
    }
  }
  function scheduleScan(){
    if(scheduleQueued)return;
    scheduleQueued=true;
    queueMicrotask(()=>{scheduleQueued=false;scan(document);sweep();});
  }
  function init(){
    ensureDialog();
    scan(document);
    const watcher=new MutationObserver(records=>{
      const hasNewSelect=records.some(record=>
        [...record.addedNodes].some(node=>
          node.nodeType===1 &&
          (node.matches?.("select") || Boolean(node.querySelector?.("select")))
        )
      );
      if(hasNewSelect)scheduleScan();
      if(records.some(record=>record.removedNodes.length))sweep();
    });
    watcher.observe(document.body,{childList:true,subtree:true});
    window.addEventListener("resize",()=>{
      for(const instance of enhanced)instance.sync();
    });
    window.TLA_GROUP_SELECT=Object.freeze({
      refresh:select=>instances.get(select)?.sync(),
      open:select=>{const instance=instances.get(select);if(instance)open(instance);},
      isEnhanced:select=>instances.has(select)
    });
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
})();