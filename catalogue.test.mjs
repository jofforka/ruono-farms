import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { openCommerce } from './commerce.mjs';
import { sourceCatalogue } from './runo-catalogue.js';

test('Kadiri source matches the generated 11-category catalogue with Runo Specials', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('./catalogue-build.mjs', import.meta.url)), '--check']);
  const counts = [
    ['pantry',11,34], ['nibbles',5,16], ['spices',8,23], ['essentials',4,15],
    ['seafood',20,50], ['specialty',1,5], ['greens',1,11], ['traditional',3,6],
    ['sweeteners',7,10], ['flours',8,19], ['protein',21,81], ['runo-specials',0,0]
  ];
  assert.deepEqual(sourceCatalogue.categories.map(category => category.id), counts.map(([id]) => id));
  const offers = item => item.variants.length + item.variants.filter(variant => variant.tierStart).length;
  for (const [id, products, entries] of counts) {
    const category = sourceCatalogue.products.filter(product => product.category === id);
    assert.equal(category.length, products, id);
    assert.equal(category.reduce((sum, product) => sum + offers(product), 0), entries, id);
  }
  const unpriced = sourceCatalogue.products.flatMap(product => product.variants
    .filter(variant => variant.priceKobo === null).map(variant => [product.name, variant.name, variant.priceNote]));
  assert.deepEqual(unpriced, [
    ['Authentic Ofada Rice','50kg','Available for wholesalers & bulk buyers'],
    ['Spicy Kuli Kuli','Bags','Available'],
    ['Chin Chin','500g','Price available on request'],
    ['Chin Chin','Bucket','Price available on request']
  ]);
  assert(sourceCatalogue.products.every(product => product.variants.every(variant => variant.stock === null)));
  for (const list of ['baskets','packaging','hampers','delivery']) assert.equal(sourceCatalogue[list].length, 0);
});

test('seed exposes pack sizes and exact kobo, refuses unknown stock, and prices cashews at the verified breakpoint', t => {
  const store = openCommerce(':memory:');
  t.after(() => store.close());
  const catalogue = store.catalogue();
  assert.equal(catalogue.products.length, 89);
  assert.equal(catalogue.products.find(p => p.id === 'turkey-wings').variants.find(v => v.name === 'Quarter Carton').priceKobo, 2725000);
  assert.equal(catalogue.products.find(p => p.id === 'fresh-cow-meat').variants[0].packSize, '124kg');
  const cart = (...quantities) => ({ lines:quantities.map(quantity => ({ kind:'product', sku:'cashew-nuts-1', quantity })) });
  assert.throws(() => store.quote(cart(1)), /confirmed stock/);
  assert.throws(() => store.quote({ lines:[{ kind:'product', sku:'authentic-ofada-rice-4', quantity:1 }] }), /Request a price/);
  const admin = store.read();
  admin.products.find(p => p.id === 'cashew-nuts').variants[0].stock = 20;
  store.update(admin);
  assert.equal(store.quote(cart(9)).totalKobo, 7650000);
  assert.equal(store.quote(cart(10)).totalKobo, 8000000);
  assert.equal(store.quote(cart(6,4)).totalKobo, 8000000);
  assert.throws(() => store.quote(cart(12,9)), /confirmed stock/);
});
