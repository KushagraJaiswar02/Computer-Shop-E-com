import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import argon2 from 'argon2';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { createApp } from '../dist/app.js';
import { registerCustomer } from '../dist/auth/service.js';
import { createLoginProtection, LOGIN_POLICY as policy } from '../dist/auth/loginProtection.js';

const WINDOW = policy.windowSeconds * 1000;
function solve({ token, difficulty }) {
  for (let n = 0; ; n++) {
    const digest = createHash('sha256').update(token + ':' + n).digest();
    if (digest.readUInt32BE(0) >>> (32 - difficulty) === 0) return { token, solution: String(n) };
  }
}

test('login protection', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t);
  const app = await createApp({ ...env, TRUST_PROXY: '127.0.0.1' }, connection);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/auth/';

  // A clock the test controls, starting at the beginning of a fresh quota window.
  let clock = Math.ceil(Date.now() / WINDOW) * WINDOW + 1000;
  t.mock.method(Date, 'now', () => clock);
  const nextWindow = () => { clock = Math.ceil((clock + 1) / WINDOW) * WINDOW + 1000; };
  t.mock.method(console, 'warn', () => {});

  let addresses = 0;
  const address = () => '10.' + (++addresses >> 8) + '.' + (addresses & 255) + '.7';
  /** A browser with its own cookie jar; `ip` can change between calls. */
  function browser() {
    const jar = new Map(); let csrf = '';
    async function request(path, body, ip, extra = {}) {
      const response = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers: {
        Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': ip, 'Content-Type': 'application/json',
        Cookie: [...jar].map(pair => pair.join('=')).join('; '), 'X-CSRF-Token': csrf, ...extra } });
      for (const cookie of response.headers.getSetCookie()) {
        const [name, value] = cookie.split(';')[0].split('=');
        if (value) jar.set(name, value); else jar.delete(name);
      }
      const data = response.status === 204 ? null : await response.json();
      if (data?.csrfToken) csrf = data.csrfToken;
      return { status: response.status, data, headers: response.headers };
    }
    return {
      jar,
      async login(email, password, ip = address(), challenge) {
        await request('csrf', {}, ip, { 'X-CSRF-Bootstrap': '1' });
        return request('login', { email, password, ...(challenge && { challenge }) }, ip);
      },
    };
  }
  /** Signs in the way the shop's own page does: solve whatever is asked, once. */
  async function verified(client, email, password, ip = address()) {
    let result = await client.login(email, password, ip);
    if (result.status === 403 && result.data.challenge) result = await client.login(email, password, ip, solve(result.data.challenge));
    return result;
  }
  const password = randomBytes(18).toString('hex'), wrong = 'wrong-password-value';
  async function account(name) {
    const email = name + '@example.test';
    await registerCustomer({ name: 'Test Customer', email, password });
    return email;
  }
  async function attack(email, attempts = policy.accountUnverified) {
    for (let i = 0; i < attempts; i++) assert.equal((await browser().login(email, wrong)).status, 401, 'attempt ' + i);
  }

  await t.test('distributed guessing must verify after 50 failures from any number of networks', async () => {
    nextWindow();
    const email = await account('distributed');
    await attack(email);
    const ip = address(), client = browser();
    const gated = await client.login(email, password, ip);
    assert.equal(gated.status, 403, 'even the right password is not checked without verification');
    assert.equal(gated.data.user, undefined);
    assert.equal(gated.data.challenge.difficulty, policy.challengeBits);

    const answer = solve(gated.data.challenge);
    assert.equal((await client.login(email, wrong, ip, answer)).status, 401);
    assert.equal((await client.login(email, wrong, ip, answer)).status, 403, 'a solution works once');
    const forged = { ...answer, token: answer.token.replace(/\.\d+\./, '.1.') };
    assert.equal((await client.login(email, wrong, ip, solve({ token: forged.token, difficulty: 1 }))).status, 403);
    const other = await account('bystander');
    const theirs = solve((await client.login(email, wrong, ip)).data.challenge);
    await attack(other);
    assert.equal((await client.login(other, wrong, address(), theirs)).status, 403, 'bound to one account');
    const stale = solve((await client.login(email, wrong, ip)).data.challenge);
    clock += policy.challengeSeconds * 1000 + 1000;
    assert.equal((await client.login(email, wrong, ip, stale)).status, 403, 'expired');
  });

  await t.test('knowing an email address does not lock its owner out, window after window', async () => {
    nextWindow();
    const email = await account('victim'), owner = browser(), home = address();
    assert.equal((await owner.login(email, password, home)).status, 200);
    assert([...owner.jar.keys()].some(name => name.includes('.device.')));
    for (let round = 0; round < 3; round++) {
      nextWindow();
      await attack(email);
      // The device that signed in before is not even asked to verify, on any network.
      assert.equal((await owner.login(email, password, address())).status, 200);
      // A new device verifies once and gets in.
      assert.equal((await verified(browser(), email, password)).status, 200);
    }
  });

  await t.test('a password change or suspension revokes recognised devices', async () => {
    nextWindow();
    const email = await account('revoked'), owner = browser();
    assert.equal((await owner.login(email, password, address())).status, 200);
    await attack(email);
    assert.equal((await owner.login(email, password, address())).status, 200, 'recognised before the change');
    const changed = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
    await connection.db.collection('users').updateOne({ email }, { $set: { passwordHash: changed } });
    assert.equal((await owner.login(email, password, address())).status, 403, 'an old device verifies again');
    assert.equal((await verified(owner, email, password)).status, 200);
    assert.equal((await owner.login(email, password, address())).status, 200, 'and is recognised afresh');
    await connection.db.collection('users').updateOne({ email }, { $set: { securityVersion: 'f'.repeat(64) } });
    assert.equal((await owner.login(email, password, address())).status, 403);
  });

  await t.test('an unrecognised source gets three tries once the account is under attack', async () => {
    nextWindow();
    const email = await account('targeted');
    await attack(email);
    const ip = address();
    for (let i = 0; i < policy.sourceAttemptsUnderAttack; i++) assert.equal((await verified(browser(), email, wrong, ip)).status, 401);
    assert.equal((await verified(browser(), email, password, ip)).status, 429);
    assert.equal((await verified(browser(), email, password)).status, 200, 'another network is unaffected');
  });

  await t.test('one source is slowed progressively and recovers after the cooldown', async () => {
    nextWindow();
    const email = await account('slowed'), ip = address(), owner = browser();
    assert.equal((await owner.login(email, password, ip)).status, 200);
    const guesser = browser();
    for (let i = 0; i < policy.freeAttempts + 1; i++) assert.equal((await guesser.login(email, wrong, ip)).status, 401);
    for (const wait of [2, 4, 8]) {
      const refused = await guesser.login(email, password, ip);
      assert.equal(refused.status, 429);
      assert.equal(Number(refused.headers.get('retry-after')), wait);
      clock += wait * 1000 - 500;
      assert.equal((await guesser.login(email, password, ip)).status, 429, 'still cooling down');
      clock += 600;
      assert.equal((await guesser.login(email, wrong, ip)).status, 401);
    }
    // The owner's device on the same network has its own throttle.
    assert.equal((await owner.login(email, password, ip)).status, 200);
    clock += policy.throttleIdleSeconds * 1000;
    nextWindow();
    assert.equal((await browser().login(email, password, ip)).status, 200, 'legitimate recovery');
    for (let i = 0; i < policy.freeAttempts + 1; i++) assert.equal((await browser().login(email, wrong, ip)).status, 401, 'success reset the delay');
  });

  await t.test('a network failing across many accounts must verify, and keeps its hard limit', async () => {
    nextWindow();
    const ip = address();
    for (let i = 0; i < policy.networkUnverified; i++) assert.equal((await browser().login('spray' + i + '@example.test', wrong, ip)).status, 401);
    assert.equal((await browser().login('spray-next@example.test', wrong, ip)).status, 403);
    for (let i = 0; i < 19; i++) await browser().login('spray-more' + i + '@example.test', wrong, ip);
    const limited = await browser().login('spray-last@example.test', wrong, ip);
    assert.equal(limited.status, 429, 'the 30 per network limit still applies');
  });

  await t.test('known and unknown addresses are treated identically', async () => {
    nextWindow();
    const real = await account('exists'), missing = 'nobody@example.test';
    const run = async email => {
      const ip = address(), seen = [];
      for (let i = 0; i < 7; i++) {
        const result = await browser().login(email, wrong, ip);
        seen.push([result.status, result.data.error, result.headers.get('retry-after')]);
      }
      await attack(email, policy.accountUnverified - 5);
      const gated = await browser().login(email, wrong);
      seen.push([gated.status, gated.data.error, gated.data.challenge.difficulty]);
      return seen;
    };
    const first = await run(real);
    nextWindow();
    assert.deepEqual(await run(missing), first);
  });

  await t.test('a busy password service is not counted as a failed attempt', async t => {
    nextWindow();
    const failures = async () => (await connection.db.collection('loginFailures').find().toArray()).reduce((sum, row) => sum + row.failures, 0);
    const original = argon2.verify;
    let release, started = 0, both;
    const gate = new Promise(resolve => { release = resolve; }), entered = new Promise(resolve => { both = resolve; });
    t.mock.method(argon2, 'verify', async (...args) => { if (++started === 2) both(); await gate; return original(...args); });
    const before = await failures();
    const held = [browser().login('busy1@example.test', wrong), browser().login('busy2@example.test', wrong)];
    await entered;
    assert.equal((await browser().login('busy3@example.test', wrong)).status, 503);
    release();
    assert.deepEqual((await Promise.all(held)).map(result => result.status), [401, 401]);
    assert.equal(await failures() - before, 4, 'two rejected passwords, counted for account and network');
  });

  await t.test('counters are exact under concurrency across two instances', async () => {
    nextWindow();
    const make = () => createLoginProtection(connection.db, env.SESSION_SECRET, { name: 'd', cookie: {} });
    const [a, b] = [await make(), await make()];
    const gates = await Promise.all(Array.from({ length: 120 }, (_, i) => (i % 2 ? a : b).reserve('parallel@example.test', '192.0.2.' + i)));
    assert.deepEqual(gates.map(gate => gate.account).sort((x, y) => x - y), Array.from({ length: 120 }, (_, i) => i + 1));
    assert.equal(gates.filter(gate => gate.account <= policy.accountUnverified).length, policy.accountUnverified);

    const claim = instance => instance.throttle({ set() {} }, 'parallel@example.test', 'network:one');
    const burst = async () => (await Promise.allSettled(Array.from({ length: 20 }, (_, i) => claim(i % 2 ? a : b)))).filter(r => r.status === 'fulfilled').length;
    assert.equal(await burst(), policy.freeAttempts + 1, 'the free attempts, then a cooldown');
    assert.equal(await burst(), 0);
    clock += 2001;
    assert.equal(await burst(), 1, 'exactly one request takes each slot');

    const challenge = a.issueChallenge('parallel@example.test', 8), answer = solve(challenge);
    const uses = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).solved('parallel@example.test', 8, answer)));
    assert.equal(uses.filter(Boolean).length, 1);
    assert.equal(a.difficulty(51), 16);
    assert.equal(a.difficulty(101), 17);
    assert.equal(a.difficulty(100000), policy.maxChallengeBits);
  });
});
