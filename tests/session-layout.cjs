"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
const root=path.join(__dirname,"..");
const admin=fs.readFileSync(path.join(root,"events/admin.html"),"utf8");
const history=JSON.parse(fs.readFileSync(path.join(root,"docs/changelog.json")));
const extract=id=>admin.match(new RegExp('<details id="'+id+'"[\\s\\S]*?</details>'))[0];
const styles=admin.match(/<link\b[^>]*rel="stylesheet"[^>]*>/gi).filter(s=>!s.includes("https:"));
const html='<!doctype html><html lang="pt-PT"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<base href="http://127.0.0.1:8765/">'+styles.join("")+'</head><body class="admin-page"><main id="admin-panel">'+
  '<section class="panel">'+extract("security-sessions")+'</section>'+extract("version-history-panel")+'</main></body></html>';
const out=path.join(root,"test-results");
fs.mkdirSync(out,{recursive:true});
async function exercise(browser,engine,width){
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  try{
    await page.setContent(html);
    for(const name of ["tla-changelog.js","tla-security.js"])await page.addScriptTag({path:path.join(root,"events",name)});
    await page.evaluate(history=>{
      window.sample={version:history.releases[0].version,sha:"a".repeat(40),date:null,history};
      window.requests=0;
      const stamp="2026-12-01T10:00:00Z";
      window.fakeClient={
        rpc:async(name)=>({data:name==="tla_session_touch"?true:{devices:[{id:"fixture",current:true,started:stamp,
          activity:stamp,expires:stamp,browser:"Chrome",platform:"Windows",status:"active"}],history:[]}}),
        functions:{invoke:async(_name,{body})=>{
          window.requests++;
          if(body.action==="organizer-history")return {data:{releases:history.releases.filter(r=>r.organizerSummary).map(r=>({version:r.version,summary:r.organizerSummary,date:null}))}};
          return window.requests===1?{error:{}}:{data:window.sample};
        }}
      };
      TLASecurity.start(fakeClient,"fixture",true);
    },history);
    const panel=page.locator("#version-history-panel");
    const devices=page.locator("#security-sessions");
    assert.equal(await panel.evaluate(n=>n.open),false);
    assert.equal(await page.evaluate(()=>window.requests),0);
    await panel.locator("summary").first().click();
    await panel.getByRole("button",{name:"Tentar novamente"}).click();
    const search=panel.getByRole("searchbox");
    await search.waitFor();
    assert.equal(await search.evaluate(n=>n===document.activeElement),false);
    assert.equal(await panel.locator("details[open]").count(),0);
    await search.fill("5.6.0");
    await panel.getByText("1 atualização encontrada",{exact:true}).waitFor();
    assert.ok(await panel.locator("details details[open]").count()>0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    const capture=engine==="chromium" && [393,1440].includes(width);
    if(capture)await panel.screenshot({path:path.join(out,"v56-history-"+width+".png")});
    await search.fill("zz-sem-resultado");
    await panel.getByText("Nenhuma atualização corresponde à pesquisa.").waitFor();
    await panel.getByRole("button",{name:"Limpar pesquisa"}).click();
    assert.equal(await panel.locator("details[open]").count(),0);
    await panel.locator("summary").first().click();
    await devices.locator("summary").first().click();
    await devices.getByText("1 sessão ativa",{exact:true}).waitFor();
    if(capture)await devices.screenshot({path:path.join(out,"v56-sessions-"+width+".png")});
    await page.evaluate(()=>TLASecurity.start(fakeClient,"organizer",false));
    assert.equal(await panel.isVisible(),true);
    assert.equal(await panel.locator(".history-content").innerText(),"");
    await panel.locator("summary").first().click();
    const publicRelease=history.releases.find(r=>r.organizerSummary);
    await panel.getByText(publicRelease.organizerSummary,{exact:true}).waitFor();
    if(!history.releases[0].organizerSummary)assert.equal(await panel.getByText(history.releases[0].title,{exact:true}).count(),0);
    assert.equal(await panel.locator("a").count(),0);
    assert.equal(await panel.locator("li").count(),5);
    await panel.getByRole("button",{name:"Ver versões anteriores"}).click();
    assert.equal(await panel.locator("li").count(),10);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(capture)await panel.screenshot({path:path.join(out,"v56-organizer-history-"+width+".png")});
    await page.evaluate(()=>TLASecurity.stop());
    assert.equal(await panel.isHidden(),true);
    assert.equal(await panel.locator(".history-content").innerText(),"");
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
}
(async()=>{
  for(const [name,type] of Object.entries({chromium,firefox,webkit})){
    const browser=await type.launch();
    try{for(const width of [320,360,393,430,768,1024,1280,1440,1920])await exercise(browser,name,width);}
    finally{await browser.close();}
  }
  console.log("Session and changelog UI passed across 27 browser/viewport combinations.");
})().catch(error=>{console.error(error);process.exitCode=1;});
