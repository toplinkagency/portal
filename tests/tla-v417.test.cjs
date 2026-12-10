"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name),"utf8");

function harness(options={}){
  const events=new Map();
  class Element{
    constructor(tag="div"){
      this.tagName=tag.toUpperCase();this.children=[];
      this.dataset={};this.hidden=false;this.open=false;this.disabled=false;
      this.textContent="";this.className="";this.attributes=new Map();
      this.classList={
        toggle:()=>{},add:()=>{},remove:()=>{}
      };
    }
    append(...nodes){this.children.push(...nodes)}
    prepend(...nodes){this.children.unshift(...nodes)}
    replaceChildren(...nodes){this.children=[...nodes]}
    setAttribute(k,v){this.attributes.set(k,String(v))}
    getAttribute(k){return this.attributes.get(k)||null}
    querySelector(){return null}
    addEventListener(event,fn){this["on"+event]=fn}
    scrollIntoView(){}
    focus(){}
  }
  const elements=new Map();
  const ids=[
    "v496-notifications-panel","v496-notification-list",
    "v496-notification-status","v496-notifications-badge",
    "v496-notifications-zero","v496-mark-all-read",
    "v496-refresh-notifications","v417-notifications-more",
    "admin-panel","admin-role"
  ];
  for(const id of ids)elements.set(id,new Element());
  const $=id=>elements.get(id)||null;
  $("v496-notifications-panel").hidden=true;
  $("admin-panel").hidden=true;
  $("admin-role").textContent=options.role==="super"?"Super Administrador":"Administrador";
  const calls=[];
  const api={
    rpc:async(name,args)=>{
      calls.push(["rpc",name,args]);
      if(options.error)throw new Error("Falha de comunicação");
      if(name==="tla_v44_pending_summary")
        return {data:options.pending||[],error:null};
      if(name==="tla_v576_pending_withdrawals")return {data:{items:options.withdrawals||[],pending_count:(options.withdrawals||[]).length,summaries:[]},error:null};
      if(name==="tla_v496_notifications")
        return {data:{items:options.durable||[],
          unread_count:options.unread||0},error:null};
      return {data:{success:true},error:null};
    },
    functions:{
      invoke:async(name,args)=>{
        calls.push(["invoke",name,args]);
        return {data:{success:true,items:options.github||[],
          unread_count:options.githubUnread||0},error:null};
      }
    }
  };
  const doc={
    getElementById:$,createElement:tag=>new Element(tag),
    addEventListener:()=>{},querySelectorAll:()=>[],hidden:false
  };
  const win={
    tlaV4Supabase:api,TLA_V415_ADMIN_DESIGN:{icon:()=>null},
    addEventListener:()=>{},setInterval:()=>{},setTimeout:()=>{}
  };
  vm.runInNewContext(read("events/tla-v496-notifications.js"),{
    document:doc,window:win,Intl,Date,Number,Array,String,Math,
    Error,MutationObserver:class{},Event:class{}
  },{timeout:1000});
  $("admin-panel").hidden=false;
  return {elements,calls,options,ui:win.TLA_V496_NOTIFICATIONS,$};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test("V4.17 organizer: only scoped pending RPCs, initially expanded when work exists",async()=>{
 const h=harness({role:"organizer",pending:[{
   event_id:"event-1",event_name:"TLA TEST",pending_count:3,flagged_count:0
 }]});
 h.ui.show(false);
 await tick();
 assert.equal(h.$("v496-notifications-panel").hidden,false);
 assert.equal(h.$("v496-notifications-panel").open,true);
 assert.equal(h.$("v496-notifications-badge").textContent,"1 nova");
 assert.equal(h.$("v496-notification-list").children.length,1);
 assert.equal(h.$("v496-mark-all-read").hidden,true);
 assert.deepEqual(h.calls.map(x=>x[1]),["tla_v44_pending_summary","tla_v576_pending_withdrawals"]);
});
test("V4.17 organizer: empty state collapsed and no stale pending cards",async()=>{
 const h=harness({role:"organizer"});
 h.ui.show(false);await tick();
 assert.equal(h.$("v496-notifications-panel").open,false);
 assert.equal(h.$("v496-notifications-badge").hidden,true);
 assert.equal(h.$("v496-notification-list").children.length,1);
 const pending=h.options.pending=[{
   event_id:"event-2",event_name:"Evento",pending_count:1,flagged_count:0
 }];
 await h.ui.refresh();
 assert.equal(h.$("v496-notifications-panel").open,false,
   "Subsequent refresh must not override manually controlled state");
 h.options.pending=[];
 await h.ui.refresh();
 assert.equal(h.$("v496-notifications-badge").hidden,true);
 assert.equal(h.$("v496-notification-list").children.length,1);
});
test("V4.17 Super Admin: collapsed by default, receives full authorized channels",async()=>{
 const h=harness({role:"super",pending:[{
   event_id:"event-1",event_name:"Evento",pending_count:1,flagged_count:0
 }],durable:[{
   id:"abc",kind:"event_archived",event_id:"event-2",
   event_name:"Evento B",actor_name:"Admin",read_at:null,created_at:"2026-12-06T17:00:00Z"
 }],unread:1,github:[{
   id:"github:test",kind:"github_capacity",read_at:null,
   created_at:"2026-12-06T18:00:00Z",level:"critical"
 }],githubUnread:1});
 h.ui.show(true);await tick();
 assert.equal(h.$("v496-notifications-panel").open,false);
 assert.equal(h.$("v496-notifications-badge").textContent,"3 novas");
 assert.equal(h.$("v496-mark-all-read").hidden,false);
 assert.equal(h.$("v496-notification-list").children.length,3);
 assert.deepEqual(h.calls.map(x=>x[1]),[
   "tla_v44_pending_summary","tla_v576_pending_withdrawals","tla_v496_notifications","tla-github-capacity"
 ]);
});
test("V4.17 limited list and read-only empty backend failures",async()=>{
 const rows=Array.from({length:12},(_,i)=>({
   event_id:"event-"+i,event_name:"Evento "+i,pending_count:1,flagged_count:0
 }));
 const h=harness({role:"organizer",pending:rows});
 h.ui.show(false);await tick();
 assert.equal(h.$("v496-notification-list").children.length,10);
 assert.equal(h.$("v417-notifications-more").hidden,false);
 h.$("v417-notifications-more").onclick();
 assert.equal(h.$("v496-notification-list").children.length,12);
 h.options.error=true;
 await h.ui.refresh();
 assert.equal(h.$("v496-notification-list").children.length,12,
   "Preserve last valid items on refresh failure");
 assert.match(h.$("v496-notification-status").textContent,/Falha de comunicação/);
});
test("V4.17 security: organizer queries use existing event-scoped RPC",()=>{
 const sql=read("supabase/v4/003_events_v44.sql");
 const prior=read("supabase/migrations/20261206083000_tla_v496_super_archive_notifications.sql");
 const js=read("events/tla-v496-notifications.js");
 const html=read("events/admin.html");
 const css=read("events/tla-v417-notifications.css");
 assert.match(sql,/tla_v44_pending_summary\(\)/);
 assert.match(sql,/ep\.event_id=e\.id AND ep\.user_id=v_actor AND ep\.can_manage=true/);
 assert.match(sql,/a\.role IN \('super_admin','organizer'\)/);
 assert.match(prior,/AND a\.role='super_admin'/);
 assert.match(js,/if\(role==="super"\)/);
 assert.match(js,/role!=="super"/);
 assert.doesNotMatch(js,/\.from\("tla_event_notifications"\)/);
 assert.doesNotMatch(js,/innerHTML/);
 assert.match(html,/id="v496-notifications-zero"/);
 assert.match(html,/id="v417-notifications-more"/);
 assert.match(html,/tla-v417-notifications\.css/);
 assert.doesNotMatch(html,/Conclusões e arquivos efetuados pelos administradores/);
 assert.match(css,/@media\(max-width:600px\)/);
 assert.match(css, /min-height:44px/);
 assert.doesNotThrow(()=>new vm.Script(js));
});

test("V5.7.6 read withdrawal stays actionable until decision",async()=>{
 const h=harness({role:"organizer",withdrawals:[{id:"request-1",event_id:"event-1",event_name:"Evento",read_at:"2026-12-10T18:00:00Z"}]});
 h.ui.show(false);await tick();
 assert.equal(h.$("v496-notifications-panel").open,true);
 assert.equal(h.$("v496-notification-list").children.length,1);
 assert.equal(h.$("v496-notifications-badge").textContent,"1 nova");
 h.options.withdrawals=[];await h.ui.refresh();
 assert.equal(h.$("v496-notifications-badge").hidden,true);
});
