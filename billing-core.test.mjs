import test from 'node:test';
import assert from 'node:assert/strict';
import {decimal,phoneNumber,calculate,message} from './billing-core.mjs';
test('fractional weight and exact kobo rounding',()=>{assert.deepEqual(calculate([{name:'Rice',quantity:1.5,unitKobo:10001}],500,100),{subtotal:15002,total:15402});assert.equal(decimal('0.01',2,100),1);});
test('reject bad inputs',()=>{assert.throws(()=>decimal('1.001',2,1000));assert.throws(()=>calculate([{name:'Rice',quantity:-1,unitKobo:100}],0,0));assert.throws(()=>calculate([{name:'Rice',quantity:1,unitKobo:100}],0,101));assert.throws(()=>phoneNumber('123'));});
test('Nigerian phone and receipt formatting',()=>{assert.equal(phoneNumber('08012345678'),'2348012345678');const b={id:'test',customer_name:'Test',items:[{name:'Rice',quantity:2,unitKobo:500}],delivery_kobo:0,discount_kobo:0,total_kobo:1000,bank_snapshot:{bank_name:'Bank',account_number:'0000000000',account_name:'Test'}};assert.match(message(b),/0000000000/);assert.doesNotMatch(message({...b,paid_at:'now'}),/0000000000/);assert.throws(()=>message({...b,total_kobo:1}));});
