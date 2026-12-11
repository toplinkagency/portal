import test from 'node:test';import assert from 'node:assert/strict';import {seed,change,usage} from './catalog.mjs';
const add=(s,k,v)=>change(s,k,'add',null,v,()=> 'new-id');
test('initial catalogs',()=>{const s=seed();assert.equal(s.methods.length,7);assert.equal(s.categories.length,9)});
test('new method and category usable',()=>{let s=add(seed(),'methods',{name:'Cartão',type:'money'});s=change(s,'categories','add',null,{name:'Operações'},()=> 'new-cat');s=add(s,'beneficiaries',{name:'Demo novo',methodId:'new-id',categoryId:'new-cat'});assert.equal(usage(s,'methods','new-id'),1)});
test('duplicates ignore case and spaces',()=>{assert.throws(()=>add(seed(),'methods',{name:' pix ',type:'money'}),/existe/)});
test('archive preserves reference; unavailable for new records',()=>{let s=change(seed(),'methods','archive','m6');assert.equal(s.beneficiaries[0].methodId,'m6');assert.throws(()=>add(s,'beneficiaries',{name:'Demo',methodId:'m6',categoryId:'c0'}));assert.equal(change(s,'methods','restore','m6').methods.find(x=>x.id==='m6').active,true)});
test('delete unused, block referenced',()=>{assert.throws(()=>change(seed(),'methods','delete','m6'));assert.equal(change(seed(),'methods','delete','m1').methods.length,6)});
test('edit stable identity; invalid ID denied',()=>{const s=change(seed(),'categories','edit','c0',{name:'Apresentações'});assert.equal(s.categories[0].id,'c0');assert.throws(()=>add(s,'beneficiaries',{name:'Teste',poppo:'abc',methodId:'m0',categoryId:'c0'}))});
