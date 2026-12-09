(() => {
  "use strict";
  // Icon choices are restricted to interface controls. Participant and event names stay untouched.
  const glyphs={
    add:"M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M19 6v6m-3-3h6",
    remove:"M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M16 9h6",
    unlock:"M6 10V7a5 5 0 0 1 10-1M4 10h16v11H4z",lock:"M7 10V7a5 5 0 0 1 10 0v3M4 10h16v11H4z",
    pause:"M8 5v14m8-14v14",play:"m7 4 13 8-13 8z",stop:"M5 5h14v14H5z",
    layers:"m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
    users:"M3 20v-2a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M17 4a4 4 0 0 1 0 7m2 4a4 4 0 0 1 3 4",
    external:"M14 3h7v7m0-7L10 14M10 5H4v15h15v-6",
    listPlus:"M3 5h15M3 11h10M3 17h8m7-3v7m-3.5-3.5h7",
    listMinus:"M3 5h15M3 11h10M3 17h8m4 0h7",
    transfer:"M2 7h18l-4-4m4 4-4 4M22 17H4l4 4m-4-4 4-4",
    repeat:"M3 10V8a3 3 0 0 1 3-3h13l-3-3m3 3-3 3M21 14v2a3 3 0 0 1-3 3H5l3 3m-3-3 3-3",
    pencil:"m3 16 13-13 5 5L8 21H3z",save:"M3 3h15l3 3v15H3zM7 3v6h9V3M7 21v-8h10v8",
    archive:"M3 3h18v5H3zM5 8v13h14V8m-10 4h6",trash:"M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7",
    download:"M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6",copy:"M8 8h13v13H8zM16 5V2H2v14h3",
    down:"m6 9 6 6 6-6",up:"m6 15 6-6 6 6",check:"m4 12 5 5L21 5",search:"M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6",
    sliders:"M3 6h18M3 18h18M8 3v6m8 6v6",x:"m5 5 14 14m0-14L5 19"
  };
  const rules=[
    [/eliminar|excluir evento/,"trash","danger"],[/fechar evento|encerrar evento/,"stop","danger"],[/^bloquear|^suspender/,"lock","danger"],
    [/rejeitar|remover participante|remover da lista/,"remove","danger"],[/pausar/,"pause","warning"],[/retomar|reabrir evento/,"play","primary"],
    [/desativar lista/,"listMinus"],[/ativar lista/,"listPlus","primary"],
    [/desativar inscrições|fechar inscrições gerais/,"remove"],[/ativar inscrições|abrir inscrições gerais/,"add","primary"],
    [/^fechar/,"lock"],[/^abrir/,"unlock"],[/participante.*adicionar|adicionar participante/,"add","primary"],
    [/substituir/,"repeat"],[/transferir|libertar|converter/,"transfer","warning"],[/arquivar/,"archive","warning"],
    [/guardar|salvar/,"save","primary"],[/confirmar|aprovar|atribuir vaga|iniciar sessão|^entrar$|publicar evento/,"check","primary"],
    [/editar|alterar nome/,"pencil"],[/copiar|whatsapp/,"copy"],[/csv|exportar|descarregar/,"download"],
    [/ver participantes|participantes/,"users"],[/gerir rondas|gerir grupos/,"layers"],
    [/página pública/,"external"],[/recolher|ocultar/,"up","neutral"],[/expandir|gerir evento/,"down"],
    [/atualizar|recarregar/,"repeat","neutral"],[/cancelar|voltar/,"x","neutral"],[/consultar|pesquisar/,"search","neutral"],
    [/filtros|configurar/,"sliders"]
  ];
  const cleaned=new WeakMap();
  function decorate(control){
    if(control.matches(".header-action,.install-help")||control.closest(".install-assistant"))return;
    const text=control.textContent.trim();
    const label=(control.getAttribute("aria-label")||text).trim();
    const quick=control.closest(".v498-bulk-block")?.dataset.block||"";
    if(cleaned.get(control)===quick+"|"+label+"|"+text)return;
    const canonical=label.toLocaleLowerCase("pt").replace(/^[^\p{L}\p{N}]+/u,"");
    const rule=rules.find(([re])=>re.test(canonical));
    if(!rule){
      delete control.dataset.control;delete control.dataset.actionGlyph;
      control.style.removeProperty("--action-glyph");control.dataset.standardControl="";
      cleaned.set(control,quick+"|"+label+"|"+text);return;
    }
    delete control.dataset.standardControl;
    // Existing inline SVG and icon-only controls retain their original accessible names.
    const [,glyph,tone="secondary"]=rule;
    control.dataset.control=tone;
    if(["general","groups","queue"].includes(quick)&&!control.children.length){
      const short=/^(Ativar|Desativar|Abrir|Fechar)\b/i.exec(label)?.[1];
      if(short&&short!==text){
        control.setAttribute("aria-label",label);control.title=label;control.textContent=short;
      }
    }
    if(!control.querySelector("svg,img") && text && !control.matches(".v498-menu-trigger,.v497-more-trigger")){
      const first=control.firstChild;
      if(first?.nodeType===Node.TEXT_NODE)first.textContent=first.textContent.replace(/^\s*(?:[\p{Extended_Pictographic}\uFE0F\u200D↗⏸▶▣⏹✓✔]+)\s*/u,"");
      const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+glyphs[glyph]+'"/></svg>';
      control.style.setProperty("--action-glyph",'url("data:image/svg+xml,'+encodeURIComponent(svg)+'")');
      control.dataset.actionGlyph="";
    }else{delete control.dataset.actionGlyph;}
    cleaned.set(control,quick+"|"+label+"|"+control.textContent.trim());
  }
  const selector='button,a.public-event-link';
  function scan(node){
    if(node.nodeType!==1)return;
    if(node.matches(selector))decorate(node);
    node.querySelectorAll(selector).forEach(decorate);
  }
  scan(document.body);
  new MutationObserver(records=>{
    for(const mutation of records){
      const owner=mutation.target.parentElement?.closest(selector)||mutation.target.closest?.(selector);
      if(owner)decorate(owner);
      mutation.addedNodes.forEach(scan);
    }
  }).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["aria-label"]});
})();
