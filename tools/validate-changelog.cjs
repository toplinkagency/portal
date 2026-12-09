"use strict";
const fs=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const read=name=>JSON.parse(fs.readFileSync(path.join(root,name),"utf8"));
function semver(version){
  const m=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/.exec(version);
  assert.ok(m,"Versão inválida: "+version);return [+m[1],+m[2],+m[3],m[4]?["alpha","beta","rc"].indexOf(m[4]):3,Number(m[5]||0)];
}
function validate(doc,current){
  assert.equal(doc.format,1);assert.ok(doc.releases.some(r=>r.version===current),"Falta a entrada da release "+current);
  const versions=new Set(),types=new Set(["feature","improvement","fix","security","design","infra","removed"]);
  let previous;
  for(const r of doc.releases){
    const v=semver(r.version);
    assert.ok(doc.series[v[0]]&&!versions.has(r.version));
    if(previous){const index=v.findIndex((n,i)=>n!==previous[i]);assert.ok(index>=0&&previous[index]>v[index],"Ordem semântica inválida");}
    previous=v;versions.add(r.version);assert.ok(r.title.trim()&&r.changes.length);
    assert.equal(new Set(r.changes.map(c=>c.text.trim())).size,r.changes.length);
    for(const c of r.changes)assert.ok(types.has(c.type)&&c.text.trim()&&!/[<>]/.test(c.text));
    if(r.organizerSummary!==undefined){
      const s=r.organizerSummary;
      assert.ok(typeof s==="string" && s.trim() && s.length<=240 && !/(?:https?:|www\.|[<>]|\b(?:github|supabase|jwt|rpc)\b|\b[a-f\d]{40}\b)/i.test(s),"Resumo para organizadores inválido em "+r.version);
    }
    assert.ok(r.prs.length+r.commits.length);assert.ok(r.prs.every(n=>Number.isSafeInteger(n)&&n>0));
    assert.ok(r.commits.every(id=>/^[a-f0-9]{40}$/.test(id)));
    for(const dt of [r.integrated,r.publication?.date])if(dt)assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(dt)&&Number.isFinite(Date.parse(dt)));
    if(r.publication)assert.ok(Number.isSafeInteger(r.publication.run)&&r.publication.run>0&&r.publication.date);
  }
  return doc.releases.length;
}
if(require.main===module)console.log(validate(read("docs/changelog.json"),read("events/app-version.json").appVersion)+" atualizações validadas.");
module.exports={validate};
