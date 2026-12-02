import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { test } from 'node:test';
import argon2 from 'argon2';
import { createApp } from '../dist/app.js';
import { User } from '../dist/models/User.js';
import { liveDatabase, liveOptions } from './live-database.mjs';

test('authentication HTTP contracts', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t);
  const app = await createApp({ ...env, TRUST_PROXY: '127.0.0.1' }, connection);
  const http = app.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(() => promisify(http.close.bind(http))());
  const base = 'http://127.0.0.1:' + http.address().port + '/api/auth/';
  const sessions = connection.db.collection('sessions');
  let clientNumber = 0;

  function client() {
    const ip = '192.0.2.' + ++clientNumber;
    const jar = { cookie: '', csrf: '' };
    async function request(route, method = 'GET', body, overrides = {}) {
      const headers = {
        Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': ip,
        'X-CSRF-Token': jar.csrf, Cookie: jar.cookie, ...overrides,
      };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(base + route, { method, headers, body: JSON.stringify(body) });
      const set = res.headers.get('set-cookie');
      if (set) jar.cookie = set.split(';')[0];
      const data = res.status === 204 ? null : await res.json();
      if (data?.csrfToken) jar.csrf = data.csrfToken;
      return { status: res.status, data, headers: res.headers };
    }
    async function bootstrap() {
      const res = await request('csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1' });
      assert.equal(res.status, 200);
      assert.match(jar.csrf, /^[a-f0-9]{64}$/);
      assert.match(jar.cookie, /^__Host-compshop\.sid=/);
    }
    return { jar, request, bootstrap };
  }
  const password = randomBytes(24).toString('hex');
  const email = 'customer@example.test';
  const credentials = { email, password };
  const registration = { ...credentials, name: 'Test Customer' };
  let userId;

  await t.test('bootstrap enforces the Origin, custom header and secure proxy transport', async () => {
    const browser = client();
    assert.equal((await browser.request('csrf', 'POST', {})).status, 403);
    for (const headers of [{ Origin: '' }, { Origin: 'https://other.example.test' }, { 'X-Forwarded-Proto': 'http' }]) {
      const response = await browser.request('csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1', ...headers });
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('set-cookie'), null);
    }
    assert.equal((await browser.request('me')).status, 401);
  });

  await t.test('registration rejects invalid inputs and every privileged field', async () => {
    for (const change of [{ role: 'admin' }, { isActive: false }, { emailVerified: true }, { passwordHash: 'unused' },
      { email: 'invalid' }, { password: 'short' }]) {
      const browser = client();
      await browser.bootstrap();
      assert.equal((await browser.request('register', 'POST', { ...registration, ...change })).status, 400);
    }
    assert.equal(await User.countDocuments(), 0);
  });

  await t.test('concurrent registration creates one normalized customer and returns only public fields', async () => {
    const browser = client();
    await browser.bootstrap();
    const results = await Promise.all([email, '  CUSTOMER@Example.Test  '].map(value =>
      browser.request('register', 'POST', { ...registration, email: value })));
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
    const user = results.find(r => r.status === 201).data.user;
    assert.deepEqual(Object.keys(user).sort(), ['email', 'emailVerified', 'id', 'isActive', 'name', 'role']);
    assert.equal(user.email, email);
    assert.equal(user.role, 'customer');
    assert.equal(user.emailVerified, false);
    userId = user.id;
    const saved = await User.findById(userId).select('+passwordHash');
    assert.match(saved.passwordHash, /^\$argon2id\$/);
    assert(await argon2.verify(saved.passwordHash, password));
    assert.equal((await browser.request('me')).status, 401);
  });

  await t.test('CSRF failures deny login, register, logout and password changes before mutation', async () => {
    const browser = client(), other = client();
    await browser.bootstrap();
    await other.bootstrap();
    for (const [route, method] of [['register','POST'], ['login','POST'], ['logout','POST'], ['change-password','PATCH']]) {
      for (const override of [{ 'X-CSRF-Token': '' }, { 'X-CSRF-Token': other.jar.csrf }, { Origin: 'https://other.example.test' }]) {
        assert.equal((await browser.request(route, method, {}, override)).status, 403);
      }
    }
  });

  await t.test('unknown email, wrong password and inactive accounts have the same login failure', async () => {
    const browser = client();
    await browser.bootstrap();
    const failures = [];
    for (const input of [{ ...credentials, email: 'absent@example.test' }, { ...credentials, password: 'wrong' }]) {
      failures.push(await browser.request('login','POST',input));
    }
    await User.updateOne({ _id: userId }, { isActive: false });
    failures.push(await browser.request('login','POST',credentials));
    await User.updateOne({ _id: userId }, { isActive: true });
    for (const response of failures) {
      assert.equal(response.status, 401);
      assert.deepEqual(response.data, { error: 'Invalid email or password' });
    }
  });

  async function signIn(input = credentials) {
    const browser = client();
    await browser.bootstrap();
    const before = { ...browser.jar };
    const res = await browser.request('login','POST',input);
    assert.equal(res.status, 200);
    assert.notEqual(browser.jar.cookie, before.cookie);
    assert.notEqual(browser.jar.csrf, before.csrf);
    assert.equal(res.data.user.passwordHash, undefined);
    return { browser, before };
  }

  await t.test('login replaces the anonymous session and CSRF token; logout destroys the new session', async () => {
    const { browser, before } = await signIn();
    assert.equal((await browser.request('me', 'GET', undefined, { Cookie: before.cookie })).status, 401);
    assert.equal((await browser.request('me')).data.user.id, userId);
    const stored = await sessions.findOne({ 'session.identity.userId': userId });
    assert.deepEqual(Object.keys(stored.session.identity).sort(), ['credentialTag', 'userId']);
    assert(!JSON.stringify(stored).includes('$argon2') && !JSON.stringify(stored).includes(password));
    const signedIn = browser.jar.cookie;
    assert.equal((await browser.request('logout','POST',{}, { 'X-CSRF-Token': before.csrf })).status, 403);
    const out = await browser.request('logout','POST',{});
    assert.equal(out.status, 204);
    assert.match(out.headers.get('set-cookie'), /^__Host-compshop\.sid=;/);
    for (const attr of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']) assert(out.headers.get('set-cookie').includes(attr));
    assert.equal((await browser.request('me','GET',undefined,{ Cookie: signedIn })).status, 401);
  });

  await t.test('active sessions stop working when the account expires, is deactivated or deleted', async () => {
    const expired = (await signIn()).browser;
    await sessions.updateOne({ 'session.identity.userId': userId }, { $set: { expires: new Date(0) } });
    assert.equal((await expired.request('me')).status, 401);
    const inactive = (await signIn()).browser;
    await User.updateOne({ _id: userId }, { isActive: false });
    assert.equal((await inactive.request('me')).status, 401);
    await User.updateOne({ _id: userId }, { isActive: true });
    const separate = { ...registration, email: 'delete@example.test' };
    const browser = client();
    await browser.bootstrap();
    const registered = await browser.request('register','POST',separate);
    const deleted = (await signIn({ email: separate.email, password })).browser;
    await User.deleteOne({ _id: registered.data.user.id });
    assert.equal((await deleted.request('me')).status, 401);
  });

  await t.test('password changes compare the current credential, revoke all sessions and require fresh login', async () => {
    const first = (await signIn()).browser, second = (await signIn()).browser;
    const priorSessions = await sessions.find({ 'session.identity.userId': userId }).toArray();
    const oldCookie = second.jar.cookie;
    const next = randomBytes(24).toString('hex');
    const change = { currentPassword: password, newPassword: next };
    assert.equal((await first.request('change-password','PATCH',{ ...change, currentPassword: 'wrong' })).status, 403);
    assert.equal((await first.request('change-password','PATCH',{ ...change, role: 'admin' })).status, 400);
    const competing = await Promise.all([first, second].map(c => c.request('change-password','PATCH',change)));
    assert.equal(competing.filter(r => r.status === 204).length, 1);
    assert([401,403].includes(competing.find(r => r.status !== 204)?.status));
    assert.equal(await sessions.countDocuments({ 'session.identity.userId': userId }), 0);
    for (const c of [first, second]) assert.equal((await c.request('me')).status, 401);
    // Even a stale storage write racing cleanup cannot restore authorization.
    await sessions.insertMany(priorSessions);
    assert.equal((await second.request('me','GET',undefined,{ Cookie: oldCookie })).status, 401);
    const fresh = client();
    await fresh.bootstrap();
    assert.equal((await fresh.request('login','POST',credentials)).status, 401);
    assert.equal((await fresh.request('login','POST',{ email, password: next })).status, 200);
  });

  await t.test('registration limits apply across anonymous sessions', async () => {
    const browser = client();
    for (let i = 0; i < 5; i++) {
      browser.jar.cookie = '';
      await browser.bootstrap();
      assert.equal((await browser.request('register','POST',{ ...registration, password: 'short' })).status, 400);
    }
    assert.equal((await browser.request('register','POST',registration)).status, 429);
  });

  await t.test('login quota applies across fresh sessions and reports a retry interval', async () => {
    const login = { email: 'quota@example.test', password };
    for (let i = 0; i < 10; i++) {
      const browser = client();
      await browser.bootstrap();
      assert.equal((await browser.request('login','POST',login)).status, 401);
    }
    const browser = client();
    await browser.bootstrap();
    const limited = await browser.request('login','POST',login);
    assert.equal(limited.status, 429);
    assert(Number(limited.headers.get('retry-after')) > 0);
  });
});
