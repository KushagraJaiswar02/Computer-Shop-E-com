import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { createApp } from '../dist/app.js';
import { registerCustomer } from '../dist/auth/service.js';

test('production refuses to reserve stock for an order that cannot be paid', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t);
  const password = randomBytes(24).toString('hex');
  await registerCustomer({ name: 'Buyer', email: 'buyer@example.test', password });
  const app = await createApp({ ...env, NODE_ENV: 'production', TRUST_PROXY: '127.0.0.1' }, connection);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  let cookie = '', csrf = '';
  async function request(path, method = 'GET', body, extra = {}) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, { method, headers: {
      Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https', Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json', ...extra,
    }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.headers.has('set-cookie')) cookie = response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
    const data = response.status === 204 ? null : await response.json();
    if (data?.csrfToken) csrf = data.csrfToken;
    return { status: response.status, data };
  }
  await request('/auth/csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1' });
  assert.equal((await request('/auth/login', 'POST', { email: 'buyer@example.test', password })).status, 200);
  const refused = await request('/checkout', 'POST', { checkoutRequestId: randomUUID() });
  assert.equal(refused.status, 503);
  assert.match(refused.data.error, /not available yet/);
  assert.equal(await connection.db.collection('orders').countDocuments(), 0);
});
