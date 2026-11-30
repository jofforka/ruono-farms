import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { openCommerce } from './commerce.mjs';
import { makeServer } from './runo-server.mjs';

function fixture(t) {
  const store = openCommerce(':memory:', { seed:{ categories:[{ id:'runo-specials', name:'Runo Specials' }], products:[], baskets:[], packaging:[], hampers:[], delivery:[] } });
  t.after(() => store.close());
  const config = store.read();
  const item = (id, priceKobo, storageClass, stock = 12) => ({
    id, name:id, packSize:'1 kg', priceKobo, stock, active:true, storageClass, hamperUnits:2
  });
  config.categories.push({ id:'fixture', name:'Fixture category' });
  config.products.push({
    id:'fixture-product', name:'Fixture product', category:'fixture', active:true,
    variants:[item('dry', 145050, 'ambient'), item('cold', 240000, 'cold'), item('unknown', 12000, 'ambient', null)]
  });
  config.baskets.push({ id:'small', name:'Fixture basket', priceKobo:15000, capacity:6, storageClasses:['ambient'], active:true });
  config.packaging.push({ id:'wrap', name:'Fixture wrapping', priceKobo:5000, basketIds:['small'], active:true });
  config.hampers.push({ id:'family', name:'Fixture hamper', collection:'family', priceKobo:400000, active:true, components:[{ sku:'dry', quantity:2 }] });
  config.delivery.push({ id:'zone', name:'Fixture delivery', priceKobo:22500, active:true });
  store.update(config);
  return store;
}
const product = (quantity = 1, sku = 'dry') => ({ kind:'product', quantity, sku });
const ready = (quantity = 1) => ({ kind:'ready', quantity, id:'family' });
const custom = (components = [{ sku:'dry', quantity:2 }]) => ({
  kind:'custom', quantity:1, basketId:'small', packagingId:'wrap', components,
  gift:{ recipient:'Recipient', message:'Enjoy!' }
});
const checkout = (store, lines, fulfillment = 'Pickup') => {
  const input = { lines, fulfillment, zone:'zone' };
  return { ...input, requestId:randomUUID(), expectedKobo:store.quote(input, true).totalKobo,
    customer:{ name:'Test Customer', phone:'08000000000', address:'Fixture address' } };
};

test('exact variant, configured hamper and delivery prices', t => {
  const store = fixture(t);
  const q = store.quote({ lines:[product(2), ready(), custom()], fulfillment:'Delivery', zone:'zone' }, true);
  assert.equal(q.subtotalKobo, 1000200);
  assert.equal(q.totalKobo, 1022700);
  assert.equal(q.lines[2].basket, 'Fixture basket');
  assert.equal(q.lines[2].gift.message, 'Enjoy!');
  assert.equal(q.lines[2].components[0].quantity, 2);
});

test('rejects incompatible items, excess capacity, unknown stock and absent charges', t => {
  const store = fixture(t);
  assert.throws(() => store.quote({ lines:[custom([{ sku:'cold', quantity:1 }])] }), /incompatible/);
  assert.throws(() => store.quote({ lines:[custom([{ sku:'dry', quantity:2 }, { sku:'dry', quantity:2 }])] }), /capacity/);
  assert.throws(() => store.quote({ lines:[product(1, 'unknown')] }), /stock/);
  assert.throws(() => store.quote({ lines:[product()], fulfillment:'Delivery', zone:'missing' }, true), /delivery zone/);
  assert.throws(() => store.quote({ lines:[product(9), ready(2)] }), /stock/);
});

test('deducts once, rejects stale quotes, restores once, and blocks stale admin edits', t => {
  const store = fixture(t);
  const staleConfig = store.read();
  const input = checkout(store, [product(2), ready(), custom()]);
  assert.throws(() => store.order({ ...input, expectedKobo:1 }), /total changed/);
  assert.equal(store.read().products[0].variants[0].stock, 12);
  const order = store.order(input);
  assert.deepEqual(store.order(input), order);
  assert.throws(() => store.order({ ...input, zone:'different' }), /another order/);
  assert.equal(store.read().products[0].variants[0].stock, 6);
  assert.throws(() => store.update(staleConfig), /catalogue changed/);
  assert.deepEqual(store.orders()[0].stock, [['dry', 6]]);
  const active = store.read();
  active.products[0].variants[0].stock = null;
  assert.throws(() => store.update(active), /open orders/);
  store.setStatus(order.id, 'cancelled');
  store.setStatus(order.id, 'cancelled');
  assert.equal(store.read().products[0].variants[0].stock, 12);
  assert.throws(() => store.setStatus(order.id, 'confirmed'), /invalid/);
});

test('HTTP public routes, admin authorization, checkout retries, order privacy and static pages', async t => {
  const store = fixture(t);
  const token = 'fixture-token-with-32-characters-minimum';
  const server = makeServer({ commerce:store, adminToken:token });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (route, data, method = 'POST', headers = {}) => fetch(base + route, {
    method, headers:{ 'Content-Type':'application/json', ...headers }, body:JSON.stringify(data)
  });
  assert.equal((await fetch(base + '/api/admin/orders')).status, 401);
  assert.equal((await fetch(base + '/api/admin/orders', { headers:{ Authorization:`Bearer ${token}` } })).status, 200);
  assert.equal((await post('/api/quote', { lines:[product()] }, 'POST', { Origin:'https://other.example' })).status, 403);
  assert.equal((await (await fetch(base + '/api/catalogue')).json()).categories.length, 2);
  const input = checkout(store, [ready()]);
  const submit = await post('/api/orders', input);
  assert.equal(submit.status, 201);
  const order = await submit.json();
  assert.equal((await (await post('/api/orders', input)).json()).id, order.id);
  assert.deepEqual(Object.keys(await (await post('/api/track', { id:order.id })).json()).sort(), ['id','status','totalKobo']);
  assert.equal((await fetch(base + '/specials.html')).status, 200);
  assert.equal((await fetch(base + '/admin.html')).status, 200);
  assert.equal((await fetch(base + '/commerce.mjs')).status, 404);
});
