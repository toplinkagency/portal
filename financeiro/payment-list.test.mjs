import test from 'node:test';import assert from 'node:assert/strict';import {buildPaymentList,summarizePaymentBalances} from './payment-list.mjs';
const a={id:'a',beneficiaryId:'b',name:'Demo',holder:'Titular Demo',identifier:'demo@example.invalid',identifierType:'Email',currency:'USD',balance:'30.00',extra:'private-demo'};
const data={method:'PIX',detailKind:'pix',until:'2026-12-11',rows:[a,{...a,id:'c',balance:'20.00'},{...a,id:'d',currency:'BRL',balance:'10.00'},{...a,id:'e',beneficiaryId:'missing',identifier:null}]};
test('group by beneficiary and currency, exclude missing details',()=>{const r=buildPaymentList(data,['a','c','d','e']);assert.equal(r.entries,2);assert.equal(r.missing.length,1);assert.match(r.text,/US\$ 50,00/);assert.match(r.text,/R\$ 10,00/);assert.doesNotMatch(r.text,/private-demo|\*\*/)});
test('PIX conversion uses precise decimal and groups BRL',()=>{const r=buildPaymentList(data,['a','c','d'],'5,123456');assert.equal(r.entries,1);assert.match(r.text,/R\$ 266,17/);assert.doesNotMatch(r.text,/Origem:/);assert.throws(()=>buildPaymentList(data,['a'],'0'))});
test('selection, missing and unsupported currency never copy',()=>{assert.equal(buildPaymentList(data,['e']).text,'');const r=buildPaymentList({...data,rows:[{...a,currency:'EUR'}]},['a'],'5');assert.equal(r.text,'');assert.equal(r.missing.length,1)});
test('no markdown injection or internal data',()=>{const r=buildPaymentList({...data,rows:[{...a,name:'Demo*\n_new_',purpose:'secret purpose'}]},['a']);assert.doesNotMatch(r.text,/secret purpose|_new_/);assert.match(r.text,/Demo new/)});

test('recipient identifiers retain exact underscores and punctuation',()=>{const r=buildPaymentList({...data,rows:[{...a,identifier:'first_last+test@example.invalid'}]},['a']);assert.match(r.text,/first_last\+test@example\.invalid/)})

test('early and unassessed obligations are explicitly labeled, all dates and totals are supported',()=>{const r=buildPaymentList({...data,until:null,rows:[{...a,advance:true,workState:'pending',balance:'50.00'}]},['a']);assert.doesNotMatch(r.text,/sem limite|antecipado|por avaliar/);assert.deepEqual(r.totals,['US$ 50,00']);assert.doesNotMatch(r.text,/undefined|NaN|já pagáveis/)});

test('method overview totals include every positive balance without leaking identifiers',()=>{assert.deepEqual(summarizePaymentBalances([{...a,balance:'0.01'},{...a,balance:'9.99',identifier:null},{...a,currency:'BRL',balance:'1.00'}]),['US$ 10,00','R$ 1,00'])});

test('approved WhatsApp format is exact; counts underlying rows',()=>{const r=buildPaymentList({...data,method:'Pix',rows:[{...a,name:'Demo',balance:'30',advance:true},{...a,id:'c',balance:'20'}]},['a','c']);assert.equal(r.text,['📋 *SOLICITAÇÃO DE PAGAMENTOS TLA*','💳 Método: PIX','','01. *Demo | US$ 50,00*','Titular: Titular Demo','Chave PIX: demo@example.invalid','','💰 *TOTAL A PAGAR: US$ 50,00*','Beneficiários: 1 | Lançamentos: 2'].join('\n'))});
