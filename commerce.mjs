import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { sourceCatalogue } from './runo-catalogue.js';
import { fields, need, validate, resolve, takeStock, publishCatalogue, orderCustomer, transitions } from './commerce-rules.mjs';
export { collections } from './commerce-rules.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');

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
      return publishCatalogue(config);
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
        const customer = orderCustomer(input);
        const config = read();
        const quote = resolve(config, input, true);
        need(input.expectedKobo === quote.totalKobo, 'The order total changed. Review the new quote before placing the order.', 409);
        takeStock(config, quote.stock, -1);
        write(config);
        const id = randomBytes(18).toString('base64url');
        db.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?)').run(id, input.requestId, requestHash, 'pending_confirmation',
          JSON.stringify({ ...quote, stock: [...quote.stock], fulfillment: input.fulfillment, customer }), new Date().toISOString());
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
