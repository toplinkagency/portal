import test from 'node:test';import assert from 'node:assert/strict';import {createFinanceApi,isDenied} from './api.mjs';
const snapshot={methods:[],categories:[],beneficiaries:[],settings:{version:'1'}};
const mock=(response={data:snapshot,error:null})=>{const calls=[];return {calls,db:{rpc:async (...args)=>{calls.push(args);return response}}}};
test('read uses only checked RPC',async()=>{const {db,calls}=mock();assert.equal(await createFinanceApi(db).read(),snapshot);assert.deepEqual(calls[0],['tla_finance_catalog',{p_action:'read',p_kind:null,p_id:null,p_expected:null,p_values:{}}])});
test('mutation sends expected version exactly',async()=>{const {db,calls}=mock();await createFinanceApi(db).change('methods','edit',{id:'demo',version:'9007199254740993'},{name:'PIX'});assert.equal(calls[0][1].p_expected,'9007199254740993')});
test('settings use original decimal strings',async()=>{const {db,calls}=mock();await createFinanceApi(db).settings('1',{coinsPerUsd:'9900.123456'});assert.equal(calls[0][1].p_values.coinsPerUsd,'9900.123456')});
test('authorization failures never return data',async()=>{for(const code of ['42501','PT401','PGRST301']){const {db}=mock({data:snapshot,error:{code}});await assert.rejects(createFinanceApi(db).read(),isDenied)}});
test('conflicts returned as explicit error',async()=>{const {db}=mock({data:null,error:{code:'40001'}});await assert.rejects(createFinanceApi(db).read(),e=>e.code==='40001')});
test('malformed response fails closed',async()=>{const {db}=mock({data:{methods:[]},error:null});await assert.rejects(createFinanceApi(db).read(),e=>e.code==='PROTOCOL')});

test('revision is a bounded authorized token',async()=>{const token='0123456789abcdef0123456789abcdef';const {db,calls}=mock({data:token,error:null});assert.equal(await createFinanceApi(db).revision(),token);assert.deepEqual(calls[0],['tla_finance_revision',{}]);await assert.rejects(createFinanceApi(mock({data:{},error:null}).db).revision(),e=>e.code==='PROTOCOL')});

test('scoped UI sends only authorized scoped reads and writes',async()=>{const {db,calls}=mock();const api=createFinanceApi(db,{scoped:true});await api.read();await api.report('2026-12');await api.expense('pay','r',{id:'e',version:'2'},{amount:'50',_proof:'p'});assert.deepEqual(calls[0],['tla_finance_view',{p_scope:'workbench',p_month:null}]);assert.deepEqual(calls[1],['tla_finance_view',{p_scope:'report',p_month:'2026-12-01'}]);assert.equal(calls[2][0],'tla_finance_workbench_mutation');assert.equal(calls[2][1].p_values._proof,'p')});
