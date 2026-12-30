import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { provisionFirstAdmin } from '../dist/auth/provisionAdmin.js';
import { registerCustomer } from '../dist/auth/service.js';
import { User } from '../dist/models/User.js';
import { createApp } from '../dist/app.js';

test('CLI rejects production and unapproved database names before connecting', () => {
  const common = { ...process.env, MONGODB_URI: 'mongodb://127.0.0.1:1/other', NODE_ENV: 'development',
    SESSION_SECRET: randomBytes(32).toString('hex'), FRONTEND_ORIGINS: 'http://localhost:5173',
    ADMIN_CONFIRM_DATABASE: 'compshop_dev', ADMIN_NAME: 'Admin', ADMIN_EMAIL: 'admin@example.test',
    ADMIN_PASSWORD: randomBytes(24).toString('hex') };
  for (const env of [common, { ...common, NODE_ENV: 'production', MONGODB_URI: 'mongodb://127.0.0.1:1/compshop_dev?directConnection=true', FRONTEND_ORIGINS: 'https://store.example.test' }]) {
    const result = spawnSync(process.execPath, ['scripts/provision-admin.mjs'], { cwd: process.cwd(), env, encoding: 'utf8', timeout: 20000 });
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stderr, new RegExp(env.ADMIN_PASSWORD));
  }
});

test('production provisioning CLI rejects development mode, compshop_dev, and unconfirmed database names', () => {
  const password = randomBytes(24).toString('hex');
  const baseProd = {
    ...process.env,
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb://127.0.0.1:1/compshop?directConnection=true',
    SESSION_SECRET: randomBytes(32).toString('hex'),
    FRONTEND_ORIGINS: 'https://store.example.test',
    ADMIN_NAME: 'Prod Admin',
    ADMIN_EMAIL: 'admin@example.test',
    ADMIN_PASSWORD: password,
  };
  const cases = [
    { ...baseProd, NODE_ENV: 'development', FRONTEND_ORIGINS: 'http://localhost:5173', ADMIN_CONFIRM_DATABASE: 'compshop' },
    { ...baseProd, MONGODB_URI: 'mongodb://127.0.0.1:1/compshop_dev?directConnection=true', ADMIN_CONFIRM_DATABASE: 'compshop_dev' },
    { ...baseProd, ADMIN_CONFIRM_DATABASE: 'wrong_db' },
    { ...baseProd, ADMIN_CONFIRM_DATABASE: '' },
  ];
  for (const env of cases) {
    const result = spawnSync(process.execPath, ['scripts/provision-production-admin.mjs'], { cwd: process.cwd(), env, encoding: 'utf8', timeout: 20000 });
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(password));
  }
});

test('first administrator provisioning and admin authorization', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t);
  const password = randomBytes(24).toString('hex');
  const customer = { name: 'Customer', email: 'customer@example.test', password };
  await registerCustomer(customer);
  await assert.rejects(provisionFirstAdmin(connection, { ...customer, role: 'admin' }));
  await assert.rejects(provisionFirstAdmin(connection, customer));
  await assert.rejects(provisionFirstAdmin(connection, { name: 'Admin', email: 'bad', password }));
  assert.equal((await User.findOne({ email: customer.email })).role, 'customer');

  const attempts = await Promise.allSettled([
    provisionFirstAdmin(connection, { name: 'First Admin', email: 'admin@example.test', password }),
    provisionFirstAdmin(connection, { name: 'Second Admin', email: 'second@example.test', password }),
  ]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(await User.countDocuments({ role: 'admin' }), 1);
  const admin = await User.findOne({ role: 'admin' }).select('+passwordHash');
  assert.match(admin.passwordHash, /^\$argon2id\$/);
  assert.notEqual(admin.passwordHash, password);
  await assert.rejects(provisionFirstAdmin(connection, { name: 'Third Admin', email: 'third@example.test', password }));

  const app = await createApp({ ...env, TRUST_PROXY: '127.0.0.1' }, connection);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  function client() {
    let cookie = '', csrf = '';
    return async (path, method = 'GET', body, extra = {}) => {
      const response = await fetch(base + path, { method, headers: { Origin: env.FRONTEND_ORIGINS[0],
        'X-Forwarded-Proto': 'https', Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json', ...extra },
        body: body === undefined ? undefined : JSON.stringify(body) });
      if (response.headers.has('set-cookie')) cookie = response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
      const data = response.status === 204 ? null : await response.json();
      if (data?.csrfToken) csrf = data.csrfToken;
      return { status: response.status, data };
    };
  }
  const guest = client(), customerClient = client(), adminClient = client();
  assert.equal((await guest('/admin/products')).status, 401);
  assert.equal((await guest('/auth/me')).status, 401);
  for (const [request, email, capabilities] of [[customerClient, customer.email, undefined], [adminClient, admin.email, { adminPanel: true }]]) {
    await request('/auth/csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1' });
    const login = await request('/auth/login', 'POST', { email, password });
    assert.equal(login.status, 200);
    assert.deepEqual(login.data.user.capabilities, capabilities);
    assert.deepEqual((await request('/auth/me')).data.user.capabilities, capabilities);
  }
  assert.equal((await customerClient('/admin/products')).status, 403);
  assert.equal((await adminClient('/admin/products')).status, 200);
  assert.equal((await customerClient('/auth/register', 'POST', { ...customer, role: 'admin' })).status, 400);
  assert.equal((await customerClient('/auth/change-password', 'PATCH', { currentPassword: password, newPassword: password + '1', role: 'admin' })).status, 400);
  await User.updateOne({ _id: admin._id }, { $set: { role: 'customer' } });
  assert.equal((await adminClient('/auth/me')).data.user.capabilities, undefined);
  assert.equal((await adminClient('/admin/products')).status, 403);
});
