"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {plan}=require("../tools/disaster-recovery/cleanup-artifacts.cjs");
const now=Date.parse("2026-12-16T12:00:00Z");
const artifact=(id,name,days,run=id)=>({id,name,created_at:new Date(now-days*86400000).toISOString(),expired:false,expires_at:new Date(now+5*86400000).toISOString(),size_in_bytes:100,workflow_run:{id:run}});
const success={status:"completed",conclusion:"success",head_branch:"dev"};
const official={...success,head_branch:"main",path:".github/workflows/tla-disaster-backup.yml"};
test("legacy cleanup removes only allowlisted expired-policy artifacts and preserves recovery",()=>{
 const items=[artifact(1,"tla-disaster-backup-1",20),artifact(2,"tla-disaster-backup-2",1),artifact(3,"tla-disaster-backup-3",0.1),artifact(4,"tla-v49-browser-screenshots",3),artifact(5,"tla-public-windows",4),artifact(6,"github-pages",20),artifact(7,"unknown",30),artifact(8,"tla-574-native-ios-safari-after",4),artifact(9,"tla-v49-browser-screenshots",3)];
 const runs=new Map([[1,success],[2,official],[3,official],[4,success],[5,{...success,conclusion:"failure"}],[8,success],[9,{...success,head_branch:"main"}]]);
 assert.deepEqual(plan(items,runs,now).map(x=>x.id).sort(),[1,4,8]);
 runs.delete(3);
 assert.deepEqual(plan(items,runs,now).map(x=>x.id).sort(),[4,8]);
});

test("V5.7.15: backup deletion requires two recent successful official runs with expiry margin and is bounded",()=>{
 const recent=[artifact(21,"tla-disaster-backup-21",0.1),artifact(22,"tla-disaster-backup-22",1)];
 const old=Array.from({length:8},(_,i)=>artifact(30+i,"tla-disaster-backup-"+(30+i),20+i));
 const runs=new Map([[21,official],[22,official]]);
 assert.equal(plan([...recent,...old],runs,now).length,3);
 runs.set(22,success);assert.equal(plan([...recent,...old],runs,now).length,0);
 runs.set(22,official);recent[1].expires_at=new Date(now+3600000).toISOString();assert.equal(plan([...recent,...old],runs,now).length,0);
});
