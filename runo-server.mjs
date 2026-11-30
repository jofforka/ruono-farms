import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCommerce } from './commerce.mjs';

const types = { html:'text/html; charset=utf-8', css:'text/css; charset=utf-8', js:'text/javascript; charset=utf-8', json:'application/json', png:'image/png', jpg:'image/jpeg', webp:'image/webp', avif:'image/avif' };
const digest = input => createHash('sha256').update(input).digest();
const reject = (message, status) => { throw Object.assign(new Error(message), { status }); };

async function readJson(request, limit) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) reject('Expected a JSON request.', 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) reject('Request is too large.', 413);
    chunks.push(chunk);
  }
  let parsed;
  try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { reject('Invalid JSON.', 400); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) reject('Expected a JSON object.', 400);
  return parsed;
}

export function makeServer({ commerce, adminToken, publicOrigin, files = fileURLToPath(new URL('.', import.meta.url)) }) {
  if (!adminToken || adminToken.length < 32) throw new Error('RUNO_ADMIN_TOKEN must contain at least 32 characters.');
  const adminHash = digest(`Bearer ${adminToken}`);
  const limits = new Map();
  function rateLimit(ip) {
    const now = Date.now();
    const windowMillis = 15 * 60 * 1000;
    for (const [key, value] of limits) if (value.expires < now) limits.delete(key);
    const record = limits.get(ip) ?? { count: 0, expires: now + windowMillis };
    if (++record.count > 10) reject('Too many order attempts. Try again later.', 429);
    limits.set(ip, record);
  }
  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    const json = (data, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const method = req.method;
      if (path.startsWith('/api/')) {
        if (req.headers.origin && req.headers.origin !== (publicOrigin ?? `http://${req.headers.host}`)) reject('Cross-origin request denied.', 403);
        if (path.startsWith('/api/admin/') && !timingSafeEqual(adminHash, digest(req.headers.authorization ?? ''))) reject('Admin authentication required.', 401);
        if (path === '/api/catalogue' && method === 'GET') return json(commerce.catalogue());
        if (path === '/api/quote' && method === 'POST') {
          const input = await readJson(req, 64000);
          return json(commerce.quote(input, input.fulfillment != null));
        }
        if (path === '/api/orders' && method === 'POST') {
          const input = await readJson(req, 64000);
          rateLimit(req.socket.remoteAddress);
          return json(commerce.order(input), 201);
        }
        if (path === '/api/track' && method === 'POST') {
          const input = await readJson(req, 1024);
          if (typeof input.id !== 'string' || !/^[\w-]{24}$/.test(input.id)) reject('Order not found.', 404);
          return json(commerce.track(input.id));
        }
        if (path === '/api/admin/catalogue' && method === 'GET') return json(commerce.read());
        if (path === '/api/admin/catalogue' && method === 'PUT') return json(commerce.update(await readJson(req, 4000000)));
        if (path === '/api/admin/orders' && method === 'GET') return json(commerce.orders());
        const orderPath = path.match(/^\/api\/admin\/orders\/([\w-]{24})$/);
        if (orderPath && method === 'PATCH') return json(commerce.setStatus(orderPath[1], (await readJson(req, 1024)).status));
        return json({ error: 'Endpoint not found.' }, 404);
      }
      const filename = path === '/' ? 'index.html' : path.slice(1);
      const type = types[filename.split('.').pop()];
      if (!['GET', 'HEAD'].includes(method) || !type || !/^[a-zA-Z0-9][\w.-]*$/.test(filename)) reject('Page not found.', 404);
      const fullPath = resolve(files, filename);
      const metadata = await stat(fullPath).catch(() => null);
      if (!metadata?.isFile()) reject('Page not found.', 404);
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': metadata.size, 'Cache-Control': 'no-cache' });
      if (method === 'HEAD') return res.end();
      createReadStream(fullPath).pipe(res);
    } catch (error) {
      if (!error.status) console.error('Runo Farms request failed:', error.code ?? error.name);
      if (!res.headersSent) json({ error: error.status ? error.message : 'Store temporarily unavailable.' }, error.status ?? 500);
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const filename = process.env.RUNO_DATABASE;
  if (!filename) throw new Error('Set RUNO_DATABASE to a path on a persistent private volume.');
  const origin = process.env.RUNO_PUBLIC_ORIGIN;
  if (process.env.NODE_ENV === 'production' && (!origin || new URL(origin).protocol !== 'https:')) {
    throw new Error('Production requires an HTTPS RUNO_PUBLIC_ORIGIN.');
  }
  const commerce = openCommerce(filename);
  const server = makeServer({ commerce, adminToken: process.env.RUNO_ADMIN_TOKEN, publicOrigin: origin });
  server.listen(Number(process.env.PORT ?? 8080), process.env.HOST ?? '127.0.0.1');
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => { commerce.close(); process.exit(0); }));
}
