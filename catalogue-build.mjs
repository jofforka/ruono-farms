import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const source = new URL('./kadiri-2026-11-30.txt', import.meta.url);
const output = new URL('./runo-catalogue.js', import.meta.url);
const draft = { categories:[], products:[], baskets:[], packaging:[], hampers:[], delivery:[] };
const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const kobo = text => {
  assert.match(text, /^[0-9]+$/);
  const amount = Number(text) * 100;
  assert(Number.isSafeInteger(amount) && amount > 0);
  return amount;
};
const categoryIds = ['pantry','nibbles','spices','essentials','seafood','specialty','greens','traditional','sweeteners','flours','protein'];
const images = new Map([
  ['white-iron-beans-grade-1','white-iron-beans-grade-1.webp'],
  ['fresh-cow-meat','fresh-cow-meat-90-deboned-agemawo.webp'],
  ['meat-slots','cow-slots.webp'],
  ['fresh-chicken','fresh-chicken-carton-cuts.webp'],
  ['shawa-fish','shawa-fish.webp'],
  ['dried-catfish','dried-catfish.webp']
]);
let category;
let product;
for (const line of readFileSync(source, 'utf8').split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
  if (line.startsWith('# ')) {
    const index = draft.categories.length;
    category = { id:categoryIds[index], name:line.slice(2), position:index + 1 };
    draft.categories.push(category);
    product = undefined;
  } else if (line.startsWith('@ ')) {
    assert(category);
    const name = line.slice(2);
    const id = slug(name);
    product = { id, name, category:category.id, active:true, description:'', variants:[] };
    if (images.has(id)) product.image = images.get(id);
    draft.products.push(product);
  } else if (line.startsWith('! ')) {
    assert(product);
    product.description = line.slice(2);
  } else if (line.startsWith('> ')) {
    const variant = product.variants.at(-1);
    const [tierLabel, quantity, price] = line.slice(2).split('|');
    assert(variant && Number(quantity) > 1 && !variant.tierStart);
    Object.assign(variant, { tierLabel, tierStart:Number(quantity), tierPriceKobo:kobo(price) });
  } else {
    assert(product);
    const [label, amount, priceNote] = line.split('|');
    assert(label && (amount || priceNote));
    const [name, separatedSize] = label.split(' — ');
    const variant = { id:`${product.id}-${product.variants.length + 1}`, name, packSize:separatedSize ?? '', priceKobo:amount ? kobo(amount) : null, stock:null, active:true };
    if (priceNote) variant.priceNote = priceNote;
    product.variants.push(variant);
  }
}
assert.equal(draft.categories.length, 11);
assert(draft.products.every(product => product.variants.length));
assert.equal(new Set(draft.products.map(product => product.id)).size, draft.products.length);
draft.categories.push({ id:'runo-specials', name:'Runo Specials', position:12 });
const bytes = `// Generated from kadiri-2026-11-30.txt. Run node catalogue-build.mjs to update.\nexport const sourceCatalogue = ${JSON.stringify(draft, null, 2)};\n`;
if (process.argv.includes('--json')) process.stdout.write(JSON.stringify(draft, null, 2) + '\n');
else if (process.argv.includes('--check')) assert.equal(readFileSync(output, 'utf8'), bytes);
else writeFileSync(output, bytes);
