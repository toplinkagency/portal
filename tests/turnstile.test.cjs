"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function element() {
  const handlers = {};
  return {
    hidden:false,
    disabled:false,
    style:{},
    dataset:{},
    textContent:"",
    replaceChildren(){},
    addEventListener(type, cb){handlers[type]=cb;},
    click(){handlers.click?.();},
  };
}

(async()=>{
  const ids=[
    "registration-confirmation","tla-security-widget","tla-security-status",
    "tla-security-retry","confirmation-submit"
  ];
  const elements=Object.fromEntries(ids.map(id=>[id,element()]));
  let lastToken="";
  const rendered=[];
  let removed=0;
  const widget={
    render(container,options){rendered.push(options);return "widget-"+rendered.length;},
    remove(){removed++;},
    getResponse(){return lastToken;}
  };
  const doc={
    readyState:"complete",
    getElementById: id=>elements[id]??null,
    addEventListener(){},
  };
  const win={turnstile:widget,setTimeout(){return 1},clearTimeout(){}};
  const source=fs.readFileSync("events/tla-turnstile.js","utf8");
  vm.runInNewContext(source,{window:win,document:doc,console,Date,Promise,Error});

  const manager=win.TLA_TURNSTILE;
  assert.ok(manager,"Coordinator exported");
  assert.equal(elements["confirmation-submit"].disabled,true,"No approval without captcha");

  await manager.prepare();
  assert.equal(rendered.length,1,"Widget rendered on confirmation");
  assert.equal(manager.getToken(),"","Missing token rejected");
  lastToken="valid-token-test-one";
  rendered[0].callback(lastToken);
  assert.equal(manager.getToken(),"valid-token-test-one");
  assert.equal(elements["confirmation-submit"].disabled,false);

  rendered[0]["expired-callback"]();
  assert.equal(elements["confirmation-submit"].disabled,true);
  assert.equal(manager.getToken(),"");

  const second=manager.prepare();
  await second;
  assert.equal(rendered.length,2,"Fresh widget after expiry");
  lastToken="valid-token-test-two";
  rendered[1].callback(lastToken);
  assert.equal(manager.getToken(),"valid-token-test-two");

  manager.onResult(false);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(elements["confirmation-submit"].disabled,true,"Retry invalidates used token");

  await manager.prepare();
  assert.ok(rendered.length>=3);
  lastToken="valid-token-test-three";
  const current=rendered[rendered.length-1];
  current.callback(lastToken);
  assert.equal(manager.getToken(),"valid-token-test-three");
  manager.onBack();
  assert.equal(manager.getToken(),"");
  assert.ok(removed>=1,"Widget removed on back");

  console.log("Turnstile verification flow and token lifecycle: PASS");
})().catch(err=>{console.error(err);process.exitCode=1;});
