import test from 'node:test';import assert from 'node:assert/strict';import {buildPaymentList} from './payment-list.mjs';
const a={id:'a',beneficiaryId:'b',name:'Demo',holder:'Titular Demo',identifier:'demo@example.invalid',identifierType:'Email',currency:'USD',balance:'30.00',extra:'private-demo'};
const data={method:'PIX',detailKind:'pix',until:'2026-12-11',rows:[a,{...a,id:'c',balance:'20.00'},{...a,id:'d',currency:'BRL',balance:'10.00'},{...a,id:'e',beneficiaryId:'missing',identifier:null}]};
test('group by beneficiary and currency, exclude missing details',()=>{const r=buildPaymentList(data,['a','c','d','e']);assert.equal(r.entries,2);assert.equal(r.missing.length,1);assert.match(r.text,/US\$ 50,00/);assert.match(r.text,/R\$ 10,00/);assert.doesNotMatch(r.text,/private-demo|\*\*/)});
test('PIX conversion uses precise decimal and groups BRL',()=>{const r=buildPaymentList(data,['a','c','d'],'5,123456');assert.equal(r.entries,1);assert.match(r.text,/R\$ 266,17/);assert.match(r.text,/US\$ 50,00/);assert.throws(()=>buildPaymentList(data,['a'],'0'))});
test('selection, missing and unsupported currency never copy',()=>{assert.equal(buildPaymentList(data,['e']).text,'');const r=buildPaymentList({...data,rows:[{...a,currency:'EUR'}]},['a'],'5');assert.equal(r.text,'');assert.equal(r.missing.length,1)});
test('no markdown injection or internal data',()=>{const r=buildPaymentList({...data,rows:[{...a,name:'Demo*\n_new_',purpose:'secret purpose'}]},['a']);assert.doesNotMatch(r.text,/secret purpose|_new_/);assert.match(r.text,/Demo new/)});

test('recipient identifiers retain exact underscores and punctuation',()=>{const r=buildPaymentList({...data,rows:[{...a,identifier:'first_last+test@example.invalid'}]},['a']);assert.match(r.text,/first_last\+test@example\.invalid/)})
