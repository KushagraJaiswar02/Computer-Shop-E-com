import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { createApp } from '../dist/app.js';
import { registerCustomer } from '../dist/auth/service.js';
import { adminMfaRequired, totp } from '../dist/auth/mfa.js';
import { readEnvironment } from '../dist/config/env.js';

function fromBase32(text) {
  const bits = [...text].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
}

test('one-time codes follow RFC 6238', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.equal(totp(secret, Math.floor(59 / 30)), '287082');
  assert.equal(totp(secret, Math.floor(1111111109 / 30)), '081804');
});

test('a deployment cannot switch the requirement off', () => {
  const parsed = readEnvironment({ NODE_ENV: 'production', adminMfaOptional: 'true', MONGODB_URI: 'mongodb://127.0.0.1:27017/shop?directConnection=true',
    FRONTEND_ORIGINS: 'https://shop.example.test', SESSION_SECRET: 'a'.repeat(64) });
  assert.equal(adminMfaRequired(parsed), true);
});

test('administrator two-step verification', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t);
  // Enforcement applies in production, so the server runs that way behind a trusted proxy.
  const app = await createApp({ ...env, adminMfaOptional: false, TRUST_PROXY: '127.0.0.1' }, connection);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  let clock = Date.now(); t.mock.method(Date, 'now', () => clock);
  const step = () => Math.floor(clock / 30000);
  let hosts = 0;
  function browser() {
    const jar = new Map(); let csrf = ''; const ip = '10.9.0.' + (++hosts);
    async function request(method, path, body, extra = {}) {
      const response = await fetch(base + path, { method, ...(body && { body: JSON.stringify(body) }), headers: {
        Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': ip, 'Content-Type': 'application/json',
        Cookie: [...jar].map(pair => pair.join('=')).join('; '), 'X-CSRF-Token': csrf, ...extra } });
      for (const cookie of response.headers.getSetCookie()) {
        const [name, value] = cookie.split(';')[0].split('=');
        if (value) jar.set(name, value); else jar.delete(name);
      }
      const data = response.status === 204 ? null : await response.json();
      if (data?.csrfToken) csrf = data.csrfToken;
      return { status: response.status, data };
    }
    return { request, async login(email, password, code) {
      await request('POST', 'auth/csrf', {}, { 'X-CSRF-Bootstrap': '1' });
      return request('POST', 'auth/login', { email, password, ...(code && { code }) });
    } };
  }
  const password = randomBytes(18).toString('hex'), email = 'staff@example.test', shopper = 'shopper@example.test';
  await registerCustomer({ name: 'Staff Member', email, password });
  await registerCustomer({ name: 'Shopper', email: shopper, password });
  await connection.db.collection('users').updateOne({ email }, { $set: { role: 'admin' } });

  const first = browser(), second = browser();
  assert.equal((await first.login(email, password)).status, 200);
  assert.equal((await second.login(email, password)).status, 200);
  let secret, recovery;

  await t.test('an administrator without it cannot use the admin area', async () => {
    const refused = await first.request('GET', 'admin/orders?page=1&limit=5');
    assert.equal(refused.status, 403);
    assert.match(refused.data.error, /two-step/i);
    assert.deepEqual((await first.request('GET', 'auth/mfa')).data, { enabled: false, required: true });
  });

  await t.test('setup needs the password and a working code', async () => {
    assert.equal((await first.request('POST', 'auth/mfa/setup', { password: 'not-the-password' })).status, 403);
    const setup = await first.request('POST', 'auth/mfa/setup', { password });
    assert.equal(setup.status, 200);
    secret = fromBase32(setup.data.secret);
    assert.equal((await first.request('POST', 'auth/mfa/enable', { code: totp(secret, step() + 10) })).status, 400);
    const done = await first.request('POST', 'auth/mfa/enable', { code: totp(secret, step()) });
    assert.equal(done.status, 200);
    recovery = done.data.recoveryCodes;
    assert.equal(recovery.length, 10);
    const stored = await connection.db.collection('adminMfa').findOne({});
    assert.equal(stored.secret.includes(setup.data.secret), false);
    assert.equal(stored.recovery.includes(recovery[0]), false);
    assert.equal((await first.request('GET', 'admin/orders?page=1&limit=5')).status, 200);
    assert.equal((await second.request('GET', 'auth/me')).status, 401, 'password-only sessions ended');
    assert.equal((await first.request('POST', 'auth/mfa/setup', { password })).status, 409);
  });

  await t.test('signing in needs a fresh code, and each code works once', async () => {
    clock += 60000;
    const prompt = await browser().login(email, password);
    assert.equal(prompt.status, 403);
    assert.equal(prompt.data.mfa, true);
    assert.equal((await browser().login(email, password, '000000' === totp(secret, step()) ? '111111' : '000000')).status, 401);
    assert.equal((await browser().login(email, 'not-the-password', totp(secret, step()))).status, 401);
    const code = totp(secret, step());
    const results = await Promise.all([browser().login(email, password, code), browser().login(email, password, code)]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 401], 'no replay, even concurrently');
  });

  await t.test('a recovery code works once', async () => {
    assert.equal((await browser().login(email, password, recovery[0])).status, 200);
    assert.equal((await browser().login(email, password, recovery[0])).status, 401);
  });

  await t.test('customers are not asked and cannot enrol', async () => {
    const customer = browser();
    assert.equal((await customer.login(shopper, password)).status, 200);
    assert.equal((await customer.request('GET', 'auth/mfa')).status, 403);
    assert.equal((await customer.request('POST', 'auth/mfa/setup', { password })).status, 403);
  });
});
