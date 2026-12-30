import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { createApp } from '../dist/app.js';
import { provisionFirstAdmin } from '../dist/auth/provisionAdmin.js';
import { registerCustomer } from '../dist/auth/service.js';

test('enquiries reach the admin and stay private', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), db = connection.db;
  const password = randomBytes(24).toString('hex');
  await provisionFirstAdmin(connection, { name: 'Test Admin', email: 'admin@example.test', password });
  await registerCustomer({ name: 'Test Customer', email: 'buyer@example.test', password });
  const app = await createApp({ ...env, TRUST_PROXY: '127.0.0.1' }, connection);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  function client(ip) {
    let cookie = '', csrf = '';
    const request = async (path, method = 'GET', body, extra = {}) => {
      const response = await fetch(base + path, { method, headers: { Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': ip, Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json', ...extra },
      body: body === undefined ? undefined : JSON.stringify(body) });
      if (response.headers.has('set-cookie')) cookie = response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
      const data = response.status === 204 ? null : await response.json();
      if (data?.csrfToken) csrf = data.csrfToken;
      return { status: response.status, data };
    };
    request.start = () => request('/auth/csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1' });
    return request;
  }
  const guest = client('192.0.2.1'), buyer = client('192.0.2.2'), admin = client('192.0.2.3');
  const form = (extra = {}) => ({ requestId: randomUUID(), customerName: 'Asha', email: 'Asha@Example.test', phone: '+91 91234 56789',
    enquiryType: 'component_availability', message: 'Do you have this board?', ...extra });
  assert.equal((await guest('/enquiries', 'POST', form())).status, 403, 'CSRF required');
  for (const request of [guest, buyer, admin]) await request.start();
  for (const [request, email] of [[buyer, 'buyer@example.test'], [admin, 'admin@example.test']])
    assert.equal((await request('/auth/login', 'POST', { email, password })).status, 200);

  const first = form(), sent = await guest('/enquiries', 'POST', first);
  assert.equal(sent.status, 201);
  assert.deepEqual(Object.keys(sent.data), ['id']);
  assert.equal((await guest('/enquiries', 'POST', first)).data.id, sent.data.id);
  assert.equal((await guest('/enquiries', 'POST', form())).data.id, sent.data.id, 'same content shortly after');
  assert.equal(await db.collection('enquiries').countDocuments(), 1);
  for (const bad of [{ status: 'Closed' }, { userId: 'x' }, { email: 'nope' }, { message: ' ' }, { message: 'x'.repeat(2001) }])
    assert.equal((await buyer('/enquiries', 'POST', form(bad))).status, 400);

  const own = await client('192.0.2.4');
  await own.start(); await own('/auth/login', 'POST', { email: 'buyer@example.test', password });
  assert.equal((await own('/enquiries', 'POST', form({ message: 'Signed-in request' }))).status, 201);
  assert.deepEqual((await own('/enquiries/mine')).data.enquiries.map(row => row.message), ['Signed-in request']);
  assert.equal((await client('192.0.2.5')('/enquiries/mine')).status, 401);

  assert.equal((await guest('/admin/enquiries')).status, 401);
  assert.equal((await own('/admin/enquiries')).status, 403);
  const listed = await admin('/admin/enquiries?status=open&q=board');
  assert.equal(listed.data.total, 1);
  assert.equal(listed.data.enquiries[0].email, 'asha@example.test');
  const path = '/admin/enquiries/' + sent.data.id;
  assert.equal((await own(path, 'PATCH', { status: 'Resolved' })).status, 403);
  assert.equal((await admin(path, 'PATCH', { status: 'Resolved' }, { 'X-CSRF-Token': '' })).status, 403);
  assert.equal((await admin(path, 'PATCH', { status: 'Gone' })).status, 400);
  assert.equal((await admin(path, 'PATCH', { status: 'Resolved' })).status, 204);
  assert.equal((await admin('/admin/enquiries?status=open')).data.total, 1);

  const spammer = client('198.51.100.7'); await spammer.start();
  const results = [];
  for (let i = 0; i < 6; i++) results.push((await spammer('/enquiries', 'POST', form({ message: 'spam ' + i }))).status);
  assert.deepEqual(results, [201, 201, 201, 201, 201, 429]);
});
