/* TLA Events V4.1 — Bulk round configuration, preserving legacy Save. */
(() => {
  "use strict";
  function init() {
    const panel=document.getElementById("rounds-panel");
    const form=document.getElementById("rounds-form");
    const rows=document.getElementById("rounds-list");
    const add=document.getElementById("add-round");
    const message=document.getElementById("rounds-message");
    const builder=window.TLA_RoundBuilder;
    if(!panel||!form||!rows||!add||!message||!builder) return;

    const style=document.createElement("style");
    style.textContent=[
      ".tla-generator{border:1px solid #5c447e;padding:18px;border-radius:14px;margin:16px 0 24px;min-width:0;background:#15102b}",
      ".tla-generator legend{color:#efc66c;font-weight:800;padding:0 6px}",
      ".tla-generator-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}",
      ".tla-generator-grid label{display:grid;gap:7px;align-content:start}",
      ".tla-generator-grid input,.tla-generator-grid select{box-sizing:border-box;width:100%;min-width:0}",
      ".tla-generator-grid button{align-self:end}",
      ".tla-round-heading{font-size:15px;color:#efc66c;font-weight:700;margin:0 0 14px}",
      ".tla-generator [hidden]{display:none!important}",
      "@media(max-width:850px){.tla-generator-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}",
      "@media(max-width:500px){.tla-generator-grid{grid-template-columns:1fr}}"
    ].join("\n");
    document.head.append(style);
    const el=(tag,text)=>{
      const node=document.createElement(tag);
      if(text!==undefined) node.textContent=text;
      return node;
    };
    function field(label,kind,value,settings={}) {
      const wrap=el("label");
      wrap.append(el("span",label));
      const input=document.createElement(kind==="select"?"select":"input");
      if(kind!=="select") input.type=kind;
      if(settings.min!==undefined) input.min=String(settings.min);
      if(settings.max!==undefined) input.max=String(settings.max);
      if(settings.step!==undefined) input.step=String(settings.step);
      if(kind==="select") {
        for(const [v,t] of settings.values||[]) input.add(new Option(t,v));
      }else if(value!==undefined) input.value=String(value);
      wrap.append(input);
      return {wrap,input};
    }
    const fieldset=el("fieldset");
    fieldset.className="tla-generator";
    fieldset.append(el("legend","Gerador automático de rondas"));
    const intro=el("p","Define os parâmetros uma única vez. Os horários são calculados em Brasília. Podes personalizar qualquer ronda antes de guardar.");
    intro.className="muted";
    fieldset.append(intro);

    const top=el("div");top.className="tla-generator-grid";
    const count=field("Número de rondas (1–20)","number",8,{min:1,max:20,step:1});
    const first=field("Início da 1.ª ronda (Brasília)","datetime-local","",{step:60});
    const spacing=field("Intervalo entre rondas","select","",{values:[["20","20 minutos"],["30","30 minutos"],["custom","Personalizado"]]});
    const custom=field("Intervalo personalizado (min)","number",40,{min:1,max:240,step:1});
    custom.wrap.hidden=true;
    top.append(count.wrap,first.wrap,spacing.wrap,custom.wrap);
    fieldset.append(top);

    const caption=el("p","Distribuição padrão de vagas — replicada em todas as rondas");
    caption.className="muted";caption.style.marginTop="18px";
    fieldset.append(caption);
    const slots=el("div");slots.className="tla-generator-grid";
    const tla=field("Vagas TLA","number",4,{min:0,max:8,step:1});
    const sponsor=field("Vagas Sponsor","number",2,{min:0,max:8,step:1});
    const publicSlots=field("Vagas Público","number",2,{min:0,max:8,step:1});
    const generate=el("button","Gerar rondas");generate.type="button";
    slots.append(tla.wrap,sponsor.wrap,publicSlots.wrap,generate);
    fieldset.append(slots);
    document.addEventListener("tla:sponsor-round-config",({detail:cfg})=>{
      slots.querySelector(".sponsor-quantities")?.remove();sponsor.wrap.hidden=cfg.mode==="none";
      if(cfg.mode==="multiple")window.TLASponsorAdmin.quantities(sponsor.input,cfg);
      if(cfg.mode==="none")sponsor.input.value="0";
      refreshCapacity();
    });
    const capacity=el("p","Total por grupo: 8 vagas (de 1 a 8). Igual em todas as rondas.");
    capacity.className="muted";
    capacity.setAttribute("role","status");
    slots.after(capacity);
    function refreshCapacity(){
      const total=Number(tla.input.value||0)+Number(sponsor.input.value||0)+Number(publicSlots.input.value||0);
      capacity.textContent="Total por grupo: "+total+" vaga"+(total===1?"":"s")+
        " · mínimo 1, máximo 8 · igual em todos os grupos";
      capacity.style.color=total>=1&&total<=8?"#afdcc8":"#ffb0b8";
    }
    for(const input of [tla.input,sponsor.input,publicSlots.input]){
      input.addEventListener("input",refreshCapacity);
    }
    refreshCapacity();
    const note=el("p","Após gerar, pode ajustar horários e a distribuição entre TLA, Sponsor e Público, mantendo o mesmo total de vagas em todos os grupos.");
    note.className="muted";note.style.marginTop="12px";
    fieldset.append(note);
    const feedback=el("p");feedback.setAttribute("role","status");feedback.setAttribute("aria-live","polite");fieldset.append(feedback);
    const heading=el("h3","Rondas geradas — edição individual");
    form.insertBefore(fieldset,rows);form.insertBefore(heading,rows);

    let eventDate="";
    function labelRows(){
      const all=[...rows.querySelectorAll(":scope > .round-row")];
      all.forEach((row,index)=>{
        let title=row.querySelector(".tla-round-heading");
        if(!title){title=el("p");title.className="tla-round-heading";row.insertBefore(title,row.firstChild)}
        title.textContent="Ronda "+(index+1);
      });
      add.disabled=all.length>=builder.MAX_ROUNDS;
    }
    new MutationObserver(labelRows).observe(rows,{childList:true});
    labelRows();
    function reset(){
      const start=rows.querySelector(".round-start")?.value;
      if(!start) return;
      eventDate=start.slice(0,10);
      first.input.value=start;
      count.input.value="8";
      spacing.input.value="20";
      custom.wrap.hidden=true;
      custom.input.value="40";
      tla.input.value="4";publicSlots.input.value="2";
      if(!sponsor.wrap.hidden)sponsor.input.value="2";
      feedback.textContent="";
      refreshCapacity();
    }
    let shown=!panel.hidden;
    new MutationObserver(()=>{
      const now=!panel.hidden;
      if(now&&!shown) reset();
      shown=now;
    }).observe(panel,{attributes:true,attributeFilter:["hidden"]});
    if(shown) reset();
    spacing.input.addEventListener("change",()=>{custom.wrap.hidden=spacing.input.value!=="custom"});

    generate.addEventListener("click",()=>{
      feedback.textContent="";feedback.style.color="#ffb0b8";
      try {
        const minutes=spacing.input.value==="custom"?Number(custom.input.value):Number(spacing.input.value);
        const plan=builder.generateSchedule({
          eventDate,firstStart:first.input.value,count:Number(count.input.value),intervalMinutes:minutes,
          tla:Number(tla.input.value),sponsor:Number(sponsor.input.value),publicSlots:Number(publicSlots.input.value)
        });
        if(rows.children.length&&!window.confirm(
          "Gerar "+plan.length+" ronda(s)?\n\nIsto substitui a lista atual e os ajustes manuais ainda não guardados."
        )) return;
        rows.replaceChildren();
        // Re-enable manual add synchronously after replacing a fully populated set.
        add.disabled=false;
        for(const entry of plan) {
          add.click();
          const row=rows.lastElementChild;
          if(!row||!row.classList.contains("round-row")) throw new Error("Falha ao criar ronda.");
          row.querySelector(".round-start").value=entry.start;
          row.querySelector(".round-tla").value=String(entry.tla);
          row.querySelector(".round-sponsor").value=String(entry.sponsor);
          for(const input of row.querySelectorAll("[data-sponsor-id]")){
            input.value=[...slots.querySelectorAll("[data-sponsor-id]")].find(n=>n.dataset.sponsorId===input.dataset.sponsorId)?.value||"0";
            input.dispatchEvent(new Event("input",{bubbles:true}));
          }
          row.querySelector(".round-public").value=String(entry.publicSlots);
        }
        labelRows();
        feedback.style.color="#7de2ae";
        feedback.textContent=plan.length+" rondas geradas. Personaliza se necessário e clica em Guardar rondas.";
        message.textContent="";
      }catch(error){feedback.textContent=error?.message||"Falha ao gerar rondas.";}
    });
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
})();