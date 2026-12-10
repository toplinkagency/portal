"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {request}=require("./tla-v413-edge-smoke.cjs");
const timeout=()=>Object.assign(new Error("timeout"),{name:"TimeoutError"});
const fakeResponse=status=>({status,text:async()=>""});
test("Edge smoke retries a transport timeout once",async()=>{
 let calls=0,waits=0;
 const result=await request("OPTIONS",null,null,{fetcher:async()=>{if(++calls===1)throw timeout();return fakeResponse(204);},sleep:async()=>{waits++;}});
 assert.equal(result.response.status,204);assert.equal(calls,2);assert.equal(waits,1);
});
test("Edge smoke fails if the retry also times out",async()=>{
 let calls=0;
 await assert.rejects(request("OPTIONS",null,null,{fetcher:async()=>{calls++;throw timeout();},sleep:async()=>{}}),{name:"TimeoutError"});
 assert.equal(calls,2);
});
test("Edge smoke never retries HTTP errors",async()=>{
 let calls=0;
 const result=await request("OPTIONS",null,null,{fetcher:async()=>{calls++;return fakeResponse(503);},sleep:async()=>assert.fail("Unexpected retry")});
 assert.equal(result.response.status,503);assert.equal(calls,1);
});
test("Edge smoke never retries unexpected exceptions",async()=>{
 let calls=0;
 await assert.rejects(request("OPTIONS",null,null,{fetcher:async()=>{calls++;throw new Error("unexpected");},sleep:async()=>assert.fail("Unexpected retry")}),/unexpected/);
 assert.equal(calls,1);
});
