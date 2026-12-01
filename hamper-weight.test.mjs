import test from 'node:test';
import assert from 'node:assert/strict';
import { validate, resolve, publishCatalogue } from './commerce-rules.mjs';

function fixture() {
  return {categories:[{id:'runo-specials',name:'Runo Specials'},{id:'food',name:'Food'}],
    products:[{id:'rice',name:'Rice',category:'food',active:true,variants:[{id:'rice-1',name:'Rice pack',active:true,priceKobo:100000,stock:20,hamperUnits:1,packingWeightGrams:1000,storageClass:'ambient'}]}],
    baskets:[{id:'small',name:'Small',active:true,priceKobo:200000,capacity:20,maxWeightGrams:5000,storageClasses:['ambient']}],
    packaging:[{id:'wrap',name:'Wrap',active:true,priceKobo:10000,basketIds:['small']}],hampers:[],delivery:[]};
}
const order = quantity => ({lines:[{kind:'custom',quantity:1,basketId:'small',packagingId:'wrap',components:[{sku:'rice-1',quantity}]}]});
test('exact weight boundary accepted with correct total',()=> {
  const config=validate(fixture());
  assert.equal(resolve(config,order(5)).totalKobo,710000);
});
test('overweight rejected despite remaining physical capacity',()=>assert.throws(()=>resolve(fixture(),order(6)),/weight limit/));
test('unknown packed weight rejected',()=> {
  const config=fixture(); delete config.products[0].variants[0].packingWeightGrams;
  assert.throws(()=>resolve(config,order(1)),/verified packing weight/);
});
test('invalid fractional weights rejected',()=> {
  const config=fixture(); config.products[0].variants[0].packingWeightGrams=1.5;
  assert.throws(()=>validate(config),/whole grams/);
});
test('legacy capacity still enforced',()=> {
  const config=fixture(); delete config.baskets[0].maxWeightGrams;
  config.baskets[0].capacity=2;
  assert.throws(()=>resolve(config,order(3)),/capacity/);
});
test('physical capacity remains independent of weight',()=> {
  const config=fixture(); config.baskets[0].capacity=2;
  assert.throws(()=>resolve(config,order(3)),/capacity/);
});
test('public catalogue includes verified weights',()=> {
  const config=publishCatalogue(fixture());
  assert.equal(config.products[0].variants[0].packingWeightGrams,1000);
  assert.equal(config.baskets[0].maxWeightGrams,5000);
});
test('duplicate component rows cannot bypass weight limit',()=> {
  const input=order(3); input.lines[0].components.push({sku:'rice-1',quantity:3});
  assert.throws(()=>resolve(fixture(),input),/weight limit/);
});
