import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { createApp } from '../dist/app.js';
import { provisionFirstAdmin } from '../dist/auth/provisionAdmin.js';
import { registerCustomer } from '../dist/auth/service.js';

test('homepage settings persist on the server', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), db = connection.db;
  const password = randomBytes(24).toString('hex');
  await provisionFirstAdmin(connection, { name: 'Test Admin', email: 'admin@example.test', password });
  await registerCustomer({ name: 'Test Customer', email: 'buyer@example.test', password });
  const app = await createApp({ ...env, TRUST_PROXY: '127.0.0.1' }, connection);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  function client() {
    let cookie = '', csrf = '';
    return async (path, method = 'GET', body, extra = {}) => {
      const response = await fetch(base + path, { method, headers: { Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https',
        Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json', ...extra },
      body: body === undefined ? undefined : JSON.stringify(body) });
      if (response.headers.has('set-cookie')) cookie = response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
      const data = response.status === 204 ? null : await response.json();
      if (data?.csrfToken) csrf = data.csrfToken;
      return { status: response.status, data };
    };
  }
  const guest = client(), buyer = client(), admin = client();
  for (const [request, email] of [[buyer, 'buyer@example.test'], [admin, 'admin@example.test']]) {
    await request('/auth/csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1' });
    assert.equal((await request('/auth/login', 'POST', { email, password })).status, 200);
  }
  const now = new Date();
  for (const id of ['board', 'gpu']) await db.collection('products').insertOne({ _id: id, sku: id.toUpperCase(), name: id, categoryId: 'boards',
    priceMinor: 100, stock: 1, published: true, archived: false, createdAt: now, updatedAt: now });
  assert.deepEqual((await guest('/storefront')).data, { revision: 0, settings: null });
  const settings = { sections: [{ id: 'deals', title: 'Deals', enabled: true, order: 0, itemLimit: 4 }],
    announcement: { enabled: true, text: 'Open Sunday', linkUrl: '/shop' }, featuredProductIds: ['gpu', 'board'], dealProductIds: ['board'] };
  const body = { revision: 0, settings };
  assert.equal((await guest('/admin/storefront', 'PATCH', body)).status, 401);
  assert.equal((await buyer('/admin/storefront', 'PATCH', body)).status, 403);
  assert.equal((await admin('/admin/storefront', 'PATCH', body, { 'X-CSRF-Token': '' })).status, 403);
  for (const bad of [{ featuredProductIds: ['missing'] }, { featuredProductIds: ['gpu', 'gpu'] }, { extra: 1 },
    { announcement: { enabled: true, text: 'x', linkUrl: 'javascript:alert(1)' } }, { announcement: { enabled: true, text: 'x', linkUrl: '//evil.test' } },
    { announcement: { enabled: true, text: 'x'.repeat(301) } }, { announcement: { enabled: true, text: 'x', linkText: 'y'.repeat(61) } }])
    assert.equal((await admin('/admin/storefront', 'PATCH', { revision: 0, settings: { ...settings, ...bad } })).status, 400);
  assert.deepEqual((await admin('/admin/storefront', 'PATCH', body)).data, { revision: 1 });
  assert.equal((await admin('/admin/storefront', 'PATCH', body)).status, 409, 'stale revision');
  assert.deepEqual((await guest('/storefront')).data, { revision: 1, settings });
  // The longest text the admin form accepts must save.
  const longest = { ...settings, announcement: { enabled: true, text: 'x'.repeat(300), linkText: 'y'.repeat(60) } };
  assert.equal((await admin('/admin/storefront', 'PATCH', { revision: 1, settings: longest })).status, 200);
  assert.equal((await admin('/admin/storefront', 'PATCH', { revision: 2, settings })).status, 200);
  await db.collection('products').updateOne({ _id: 'gpu' }, { $set: { published: false } });
  assert.deepEqual((await guest('/storefront')).data.settings.featuredProductIds, ['board']);
});
