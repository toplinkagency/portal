"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const path=require("node:path");
const root=path.join(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name),"utf8");
const {validate}=require("../tools/validate-changelog.cjs");
const history=JSON.parse(read("docs/changelog.json"));
test("Organizer release notes expose only reviewed copy, version and publication date",async()=>{
 const {organizerHistory}=await import("../supabase/functions/tla-security/organizer-history.mjs");
 const current=history.releases[0].version;
 const {releases}=organizerHistory({version:current,date:"2026-12-09",history});
 assert.equal(releases.length,history.releases.filter(entry=>entry.organizerSummary).length);
 assert.ok(releases.length>5);
 for(const entry of releases)assert.deepEqual(Object.keys(entry).sort(),["date","summary","version"]);
 const first=history.releases.find(entry=>entry.organizerSummary);
 assert.equal(releases[0].date,first.version===current?"2026-12-09":first.publication?.date??null);
 assert.equal(organizerHistory({version:first.version,date:"2026-12-09",history}).releases[0].date,"2026-12-09");
 assert.deepEqual(organizerHistory({version:current,date:null,history:{releases:[{version:current,title:"interno",changes:[],prs:[58]}]}}),{releases:[]});
});
test("Release completeness, categories, links and semantic ordering",()=>{
 const current=JSON.parse(read("events/app-version.json")).appVersion;
 assert.equal(validate(history,current),history.releases.length);
 for(const mutate of [d=>d.releases.shift(),d=>d.releases.reverse(),d=>d.releases[0].commits.push("https://example.com"),
 d=>d.releases[0].changes.push({...d.releases[0].changes[0]}),d=>d.releases[0].changes[0].type="other",
 d=>d.releases[0].publication={date:"not a date",run:-1}]){const copy=structuredClone(history);mutate(copy);assert.throws(()=>validate(copy,current));}
});
test("Details appear only for a meaningful participation requirement",()=>{
 const node=(tag,text)=>({tag,text,children:[],append(...items){this.children.push(...items);}});
 const window={TLARequirement:{el:node,icon:()=>node("svg")}};
 vm.runInNewContext(read("events/tla-requirement-admin.js"),{window});
 const {appendInfo,states}=window.TLARequirementAdmin;
 for(const state of [null,{}, {state:"exempt"},{state:"unknown"},{state:"toString"}]){const row=node("div");appendInfo(row,state);assert.deepEqual(row.children,[]);}
 for(const state of ["prior","participant","admin"]){const row=node("div");appendInfo(row,{state});assert.equal(row.children[0].children[0].children[1].text,states[state]);}
});
test("Authenticated catalogue stays outside the Pages distribution",()=>{
 const code=read("events/tla-changelog.js");assert.ok(!code.includes("raw.githubusercontent"));assert.ok(!code.includes(history.releases.at(-1).commits[0]));
 assert.ok(!read("events/index.html").includes("tla-changelog"));
});
test("Admin and recovery use device-local sign-out",()=>{
 for(const page of ["admin","reset-password"])assert.doesNotMatch(read("events/"+page+".html"),/\.auth\.signOut\(\s*\)/);
});
