import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { commerceHandler } from './supabase/functions/ruono-commerce/index.mjs';

const root = 'https://example.test/ruono-commerce/';
const actor = randomUUID();

test('a simultaneous POS retry returns its receipt after the original sale consumes the remaining stock', async () => {
  const input = {
    requestId: randomUUID(),
    paymentMethod: 'cash',
    expectedKobo: 50000,
    lines: [{ kind: 'product', sku: 'sample', quantity: 1 }]
  };
  const receipt = { id: randomUUID(), actor_id: actor, total_kobo: input.expectedKobo };
  const requestHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  let originalCommitted = false;
  const handler = commerceHandler({
    authenticate: async () => ({ id: actor }),
    db: async path => {
      if (path.startsWith('ruono_staff_members?')) return [{ role: 'operations_staff' }];
      if (path.startsWith('ruono_catalogue?')) {
        originalCommitted = true;
        return [{ revision: 2, data: { products: [] } }];
      }
      if (path.startsWith('ruono_pos_sales?')) {
        return originalCommitted ? [{ ...receipt, request_hash: requestHash }] : [];
      }
      assert.fail('A replay must never write a second sale');
    }
  });
  const response = await handler(new Request(root + 'management/pos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff' },
    body: JSON.stringify(input)
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), receipt);
});

test('edge order history uses the verified customer ID and exposes only the public order fields', async () => {
  const customer = randomUUID();
  const row = {
    id: 'sample-order', status: 'pending_confirmation', created_at: '2026-12-02T12:00:00Z',
    data: { totalKobo: 50000, customer: { address: 'Private address' } }
  };
  const handler = commerceHandler({
    authenticate: async authorization => authorization === 'Bearer customer' ? { id: customer } : null,
    db: async path => {
      const query = new URLSearchParams(path.split('?')[1]);
      assert.equal(query.get('customer_user_id'), 'eq.' + customer);
      return [row];
    }
  });
  const anonymous = await handler(new Request(root + 'customer/orders?customer_user_id=' + randomUUID()));
  assert.equal(anonymous.status, 401);
  const signedIn = await handler(new Request(root + 'customer/orders?customer_user_id=' + randomUUID(), {
    headers: { Authorization: 'Bearer customer' }
  }));
  assert.equal(signedIn.status, 200);
  assert.deepEqual(await signedIn.json(), [{
    id: row.id, status: row.status, createdAt: row.created_at, totalKobo: row.data.totalKobo
  }]);
});
