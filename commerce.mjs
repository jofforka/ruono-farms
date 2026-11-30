import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { sourceCatalogue } from './runo-catalogue.js';
import { unitPriceKobo } from './variant-price.js';

export const collections = ['family', 'festive', 'corporate', 'premium', 'seasonal'];
const fields = ['categories', 'products', 'baskets', 'packaging', 'hampers', 'delivery'];
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const need = (condition, message, status) => { if (!condition) fail(message, status); };
const key = value => typeof value === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(value);
const integer = (n, min = 0, max = 1000000000) => Number.isSafeInteger(n) && n >= min && n <= max;
const string = (value, limit = 120) => typeof value === 'string' && value.trim().length <= limit;
const named = value => string(value) && value.trim().length > 0;
const hash = value => createHash('sha256').update(value).digest('hex');
const mapById = list => new Map(list.map(row => [row.id, row]));
const canShow = item => item && item.active === true;
const image = value => {
  if (!value) return true;
  if (typeof value !== 'string') return false;
  if (/^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(?:png|jpe?g|webp|avif)$/i.test(value)) return true;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; }
};
const gift = data => {
  const { recipient = '', phone = '', message = '' } = data ?? {};
  need(string(recipient, 120) && string(message, 320), 'Gift details exceed the allowed length.');
  need(string(phone, 25) && (!phone.trim() || /^[+0-9 ()-]{7,25}$/.test(phone.trim())), 'Enter a valid recipient phone number.');
  return { recipient: recipient.trim(), phone: phone.trim(), message: message.trim() };
};
const cost = (kobo, label) => need(integer(kobo), `Enter ${label} as whole kobo.`);

function validate(config) {
  need(config && typeof config === 'object', 'Catalogue must be an object.');
  for (const field of fields) {
    const rows = config[field];
    need(Array.isArray(rows) && rows.length <= 3000, `Invalid ${field} list.`);
    need(rows.every(row => row && key(row.id) && named(row.name)), `Each ${field} entry needs a valid ID and name.`);
    need(mapById(rows).size === rows.length, `Duplicate IDs in ${field}.`);
  }
  const categories = mapById(config.categories);
  need(categories.get('runo-specials')?.name === 'Runo Specials', 'Keep the Runo Specials category.');
  const skus = new Set();
  for (const product of config.products) {
    need(categories.has(product.category) && product.category !== 'runo-specials', `Choose a category for ${product.name}.`);
    need(image(product.image) && string(product.description ?? '', 1500), `Invalid image or description for ${product.name}.`);
    need(Array.isArray(product.variants) && product.variants.length > 0 && product.variants.length <= 200, `Add at least one variant to ${product.name}.`);
    for (const variant of product.variants) {
      need(variant && key(variant.id) && !skus.has(variant.id) && named(variant.name), 'Variant IDs must be unique across products.');
      skus.add(variant.id);
      need(variant.priceKobo === null || integer(variant.priceKobo, 1), 'Enter a positive variant price in kobo or leave it blank for enquiries.');
      need(string(variant.packSize ?? '', 100) && string(variant.priceNote ?? '', 150), 'Invalid pack quantity or price note.');
      if (variant.tierStart != null || variant.tierPriceKobo != null) {
        need(integer(variant.priceKobo, 1) && integer(variant.tierStart, 2, 99) &&
          integer(variant.tierPriceKobo, 1, variant.priceKobo) && string(variant.tierLabel ?? '', 100),
        'A bulk rate needs a valid minimum quantity and unit price.');
      }
      need(variant.stock === null || integer(variant.stock), 'Set variant stock to an integer or null.');
      need(variant.hamperUnits == null || integer(variant.hamperUnits, 1, 10000), 'Invalid capacity units per variant.');
      need(!variant.storageClass || key(variant.storageClass), 'Invalid storage class.');
    }
  }
  const baskets = mapById(config.baskets);
  const packages = mapById(config.packaging);
  for (const basket of baskets.values()) {
    cost(basket.priceKobo, 'basket price');
    need(integer(basket.capacity, 1, 10000), 'A basket needs a positive capacity.');
    need(Array.isArray(basket.storageClasses) && basket.storageClasses.length && basket.storageClasses.every(key), 'Choose the storage classes the basket supports.');
    need(basket.allowMixed === undefined || typeof basket.allowMixed === 'boolean', 'Mixed storage must be true or false.');
  }
  for (const packaging of packages.values()) {
    cost(packaging.priceKobo, 'packaging price');
    need(Array.isArray(packaging.basketIds) && packaging.basketIds.length && packaging.basketIds.every(id => baskets.has(id)), 'Packaging must reference compatible basket sizes.');
  }
  for (const hamper of config.hampers) {
    cost(hamper.priceKobo, 'ready-made hamper price');
    need(collections.includes(hamper.collection), 'Choose a hamper collection.');
    need(image(hamper.image) && string(hamper.description ?? '', 1500), 'Invalid hamper image or description.');
    need(Array.isArray(hamper.components) && hamper.components.length > 0 && hamper.components.length <= 100, 'Add component products to the hamper.');
    need(hamper.components.every(row => row && skus.has(row.sku) && integer(row.quantity, 1, 999)), 'Invalid ready-made hamper component.');
  }
  for (const zone of config.delivery) cost(zone.priceKobo, 'delivery charge');
  return Object.fromEntries(fields.map(field => [field, config[field]]));
}

function resolve(config, input, shipping = false) {
  const skus = new Map();
  for (const product of config.products.filter(canShow)) for (const variant of product.variants.filter(canShow)) {
    skus.set(variant.id, { ...variant, productId: product.id, productName: product.name });
  }
  need(Array.isArray(input.lines) && input.lines.length && input.lines.length <= 100, 'Add items to your cart.');
  const directQuantities = new Map();
  for (const line of input.lines) {
    need(line && integer(line.quantity, 1, 99), 'Choose a valid cart quantity.');
    if (line.kind === 'product') directQuantities.set(line.sku, (directQuantities.get(line.sku) ?? 0) + line.quantity);
  }
  const stock = new Map();
  const addComponents = (rows, multiplier, tierQuantity) => {
    need(Array.isArray(rows) && rows.length && rows.length <= 100, 'Select hamper products.');
    const quantities = new Map();
    for (const row of rows) {
      need(row && integer(row.quantity, 1, 999), 'Choose a valid product quantity.');
      quantities.set(row.sku, (quantities.get(row.sku) ?? 0) + row.quantity);
    }
    return [...quantities].map(([id, quantity]) => {
      const item = skus.get(id);
      need(item, 'A selected product is no longer available.', 409);
      need(item.priceKobo !== null, `Request a price for ${item.productName} before ordering.`, 409);
      stock.set(item.id, (stock.get(item.id) ?? 0) + quantity * multiplier);
      return { sku:item.id, product:item.productName, variant:item.name, packSize:item.packSize ?? '',
        quantity, unitPriceKobo:unitPriceKobo(item, tierQuantity ?? quantity) };
    });
  };
  const lines = input.lines.map(line => {
    const { quantity, kind } = line;
    if (kind === 'product') {
      const [item] = addComponents([{ sku:line.sku, quantity:1 }], quantity, directQuantities.get(line.sku));
      return { kind, quantity, name:item.product, unitPriceKobo:item.unitPriceKobo, components:[item] };
    }
    if (kind === 'ready') {
      const hamper = config.hampers.find(row => row.id === line.id && canShow(row));
      need(hamper, 'This ready-made hamper is unavailable.', 409);
      return { kind, quantity, name: hamper.name, unitPriceKobo: hamper.priceKobo, components: addComponents(hamper.components, quantity), gift: gift(line.gift) };
    }
    need(kind === 'custom', 'Unsupported cart item.');
    const basket = config.baskets.find(row => row.id === line.basketId && canShow(row));
    const packaging = config.packaging.find(row => row.id === line.packagingId && canShow(row));
    need(basket && packaging?.basketIds.includes(basket.id), 'Choose an available basket and compatible packaging.', 409);
    const components = addComponents(line.components, quantity);
    const classes = new Set();
    let used = 0;
    for (const component of components) {
      const sku = skus.get(component.sku);
      need(sku.hamperUnits && basket.storageClasses.includes(sku.storageClass), `${component.product} is incompatible with this basket.`, 409);
      classes.add(sku.storageClass);
      used += sku.hamperUnits * component.quantity;
    }
    need(used <= basket.capacity && (classes.size < 2 || basket.allowMixed), 'The selected products exceed the basket capacity or cannot be packed together.', 409);
    const unitPriceKobo = basket.priceKobo + packaging.priceKobo + components.reduce((sum, row) => sum + row.unitPriceKobo * row.quantity, 0);
    return { kind, quantity, name: 'Custom hamper', basket: basket.name, packaging: packaging.name, unitPriceKobo, components, gift: gift(line.gift) };
  });
  for (const [sku, quantity] of stock) {
    const available = skus.get(sku).stock;
    need(available !== null && quantity <= available, `Insufficient confirmed stock for ${skus.get(sku).productName}.`, 409);
  }
  let deliveryKobo = 0;
  let deliveryZone = null;
  if (shipping && input.fulfillment === 'Delivery') {
    const zone = config.delivery.find(row => row.id === input.zone && canShow(row));
    need(zone, 'Select a configured delivery zone.', 409);
    deliveryKobo = zone.priceKobo;
    deliveryZone = zone.name;
  } else if (shipping) need(input.fulfillment === 'Pickup', 'Select a fulfillment method.');
  const subtotalKobo = lines.reduce((sum, line) => sum + line.unitPriceKobo * line.quantity, 0);
  need(Number.isSafeInteger(subtotalKobo + deliveryKobo), 'Order total is too large.');
  return { lines, stock, subtotalKobo, deliveryKobo, deliveryZone, totalKobo: subtotalKobo + deliveryKobo };
}

function takeStock(config, counts, direction) {
  for (const product of config.products) for (const variant of product.variants) {
    if (counts.has(variant.id)) variant.stock += direction * counts.get(variant.id);
  }
}

export function openCommerce(filename, { seed = sourceCatalogue } = {}) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS catalogue (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, request_hash TEXT NOT NULL, status TEXT NOT NULL,
      data TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);
  db.prepare('INSERT OR IGNORE INTO catalogue VALUES (1, 0, ?)').run(JSON.stringify(validate(seed)));
  const read = () => {
    const row = db.prepare('SELECT revision,data FROM catalogue WHERE id=1').get();
    return { revision: row.revision, ...JSON.parse(row.data) };
  };
  const write = config => {
    db.prepare('UPDATE catalogue SET revision=revision+1,data=? WHERE id=1')
      .run(JSON.stringify(Object.fromEntries(fields.map(field => [field, config[field]]))));
  };
  function transaction(callback) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const loadOrder = id => db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  const present = row => ({ id: row.id, status: row.status, createdAt: row.created_at, ...JSON.parse(row.data) });
  const publicOrder = row => {
    const order = present(row);
    return { id: order.id, status: order.status, totalKobo: order.totalKobo };
  };
  return {
    read,
    catalogue() {
      const config = read();
      return {
        categories: config.categories,
        products: config.products.filter(canShow).map(p => ({
          id:p.id, name:p.name, category:p.category, image:p.image, description:p.description, featured:p.featured,
          variants:p.variants.filter(canShow).map(v => ({
            id:v.id, name:v.name, packSize:v.packSize, priceKobo:v.priceKobo, priceNote:v.priceNote, stock:v.stock,
            tierStart:v.tierStart, tierPriceKobo:v.tierPriceKobo, tierLabel:v.tierLabel,
            hamperUnits:v.hamperUnits, storageClass:v.storageClass
          }))
        })).filter(p => p.variants.length),
        baskets: config.baskets.filter(canShow),
        packaging: config.packaging.filter(canShow),
        hampers: config.hampers.filter(canShow),
        delivery: config.delivery.filter(canShow)
      };
    },
    update(next) {
      return transaction(() => {
        const current = read();
        need(next?.revision === current.revision, 'The catalogue changed. Reload before saving.', 409);
        const checked = validate(next);
        const nextStock = new Map(checked.products.flatMap(p => p.variants.map(v => [v.id, v.stock])));
        const activeOrders = db.prepare("SELECT data FROM orders WHERE status IN ('pending_confirmation','confirmed','packed')").all();
        for (const row of activeOrders) for (const [sku] of JSON.parse(row.data).stock) {
          need(Number.isInteger(nextStock.get(sku)), 'Keep variants with open orders in inventory. They may be made inactive.', 409);
        }
        write(checked);
        return read();
      });
    },
    quote(input, shipping = false) {
      const { stock, ...quote } = resolve(read(), input, shipping);
      return quote;
    },
    order(input) {
      return transaction(() => {
        need(typeof input.requestId === 'string' && /^[a-f0-9-]{36}$/i.test(input.requestId), 'Invalid order request key.');
        const requestHash = hash(JSON.stringify(input));
        const previous = db.prepare('SELECT * FROM orders WHERE request_id=?').get(input.requestId);
        if (previous) {
          need(previous.request_hash === requestHash, 'This request key already belongs to another order.', 409);
          return publicOrder(previous);
        }
        const { customer } = input;
        need(customer && named(customer.name) && typeof customer.phone === 'string' && /^[+0-9 ()-]{7,25}$/.test(customer.phone), 'Enter a customer name and phone.');
        need(string(customer.address ?? '', 300) && string(customer.note ?? '', 600), 'Invalid delivery details.');
        if (input.fulfillment === 'Delivery') need(Boolean(customer.address?.trim()), 'Enter the delivery address.');
        const config = read();
        const quote = resolve(config, input, true);
        need(input.expectedKobo === quote.totalKobo, 'The order total changed. Review the new quote before placing the order.', 409);
        takeStock(config, quote.stock, -1);
        write(config);
        const id = randomBytes(18).toString('base64url');
        db.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?)').run(id, input.requestId, requestHash, 'pending_confirmation',
          JSON.stringify({ ...quote, stock: [...quote.stock], fulfillment: input.fulfillment, customer: { name: customer.name.trim(), phone: customer.phone.trim(), address: customer.address?.trim() ?? '', note: customer.note?.trim() ?? '' } }), new Date().toISOString());
        return publicOrder(loadOrder(id));
      });
    },
    track(id) {
      const row = loadOrder(id);
      need(row, 'Order not found.', 404);
      return publicOrder(row);
    },
    orders() {
      return db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 100').all().map(present);
    },
    setStatus(id, status) {
      const transitions = { pending_confirmation: ['confirmed', 'cancelled'], confirmed: ['packed', 'cancelled'], packed: ['fulfilled', 'cancelled'] };
      return transaction(() => {
        const row = loadOrder(id);
        need(row, 'Order not found.', 404);
        if (status === row.status) return publicOrder(row);
        need(transitions[row.status]?.includes(status), 'This order status transition is invalid.', 409);
        if (status === 'cancelled') {
          const config = read();
          takeStock(config, new Map(JSON.parse(row.data).stock), 1);
          write(config);
        }
        db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, id);
        return publicOrder(loadOrder(id));
      });
    },
    close: () => db.close()
  };
}
