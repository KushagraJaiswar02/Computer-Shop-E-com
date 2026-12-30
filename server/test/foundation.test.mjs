import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { test } from 'node:test';
import argon2 from 'argon2';
import express from 'express';
import session from 'express-session';
import { readEnvironment } from '../dist/config/env.js';
import { parseTrustedProxies } from '../dist/config/proxy.js';
import { sessionOptions } from '../dist/config/session.js';
import { User } from '../dist/models/User.js';

const source = {
  NODE_ENV: 'test',
  FRONTEND_ORIGINS: 'https://store.example.test, https://admin.example.test',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/test?directConnection=true',
  SESSION_SECRET: randomBytes(32).toString('hex'),
};
const account = {
  name: 'Test Customer', email: '  Customer@Example.Test  ',
  passwordHash: await argon2.hash(randomBytes(24), { type: argon2.argon2id }),
};

test('email is trimmed and lowercased', async () => {
  const user = new User(account);
  await user.validate();
  assert.equal(user.email, 'customer@example.test');
});

test('new users are active, unverified customers', () => {
  const user = new User(account);
  assert.equal(user.role, 'customer');
  assert.equal(user.isActive, true);
  assert.equal(user.emailVerified, false);
});

test('invalid roles and invalid emails are rejected', async () => {
  await assert.rejects(new User({ ...account, role: 'owner' }).validate(), /role/);
  await assert.rejects(new User({ ...account, email: 'invalid' }).validate(), /email/);
});

test('users require an Argon2id hash and hide it from serialized results', async () => {
  for (const passwordHash of [undefined, 'plaintext', account.passwordHash.replace('argon2id', 'argon2i')]) {
    await assert.rejects(new User({ ...account, passwordHash }).validate(), /passwordHash/);
  }
  const user = new User(account);
  assert.equal(user.toJSON().passwordHash, undefined);
  assert.equal(user.toObject().passwordHash, undefined);
  assert.throws(() => new User({ ...account, password: 'plaintext' }), /strict mode/);
});

test('missing configuration fails with field names only', () => {
  for (const key of ['NODE_ENV', 'MONGODB_URI', 'SESSION_SECRET', 'FRONTEND_ORIGINS']) {
    assert.throws(() => readEnvironment({ ...source, [key]: undefined }), {
      message: 'Invalid server environment: ' + key,
    });
  }
});

test('invalid URIs, origins, secrets, cookie options and ports are rejected', () => {
  const invalid = [
    { NODE_ENV: 'production', MONGODB_URI: 'mongodb://db.example.test/data' },
    { NODE_ENV: 'production', MONGODB_URI: 'mongodb://db.example.test/data?tls=true&tlsInsecure=true' },
    ...['/?tls=true', '/shop?tls=true&readPreference=secondaryPreferred', '/shop?tls=true&w=1'].map(path =>
      ({ NODE_ENV: 'production', FRONTEND_ORIGINS: 'https://store.example.test', MONGODB_URI: 'mongodb://db.example.test' + path })),
    { TRUST_PROXY: '0.0.0.0/0' }, { DEBUG: '*' }, { NODE_ENV: 'prod' }, { MONGODB_URI: 'https://localhost/test' },
    { SESSION_SECRET: 'weak' }, { PORT: '65536' }, { PORT: '' }, { TRUST_PROXY: 'true' },
    { FRONTEND_ORIGINS: '*' }, { FRONTEND_ORIGINS: 'https://*.test' },
    { FRONTEND_ORIGINS: 'https://name:pass@store.test' }, { FRONTEND_ORIGINS: 'https://store.test/path' },
    { NODE_ENV: 'production', FRONTEND_ORIGINS: 'http://store.test' },
    { SESSION_SAME_SITE: 'none' }, { SESSION_MAX_AGE_SECONDS: '0' },
  ];
  for (const override of invalid) assert.throws(() => readEnvironment({
    ...source, FRONTEND_ORIGINS: 'https://store.example.test', ...override,
  }), /Invalid server environment/);
  assert.throws(() => readEnvironment({ ...source, NODE_ENV: 'production' }), /FRONTEND_ORIGINS/);
  assert.equal(readEnvironment({ ...source, FRONTEND_ORIGINS: 'https://store.example.test', NODE_ENV: 'production', MONGODB_URI: 'mongodb://db.example.test/data?tls=true' }).NODE_ENV, 'production');
  for (const flag of ['tlsAllowInvalidHostnames', 'tlsAllowInvalidCertificates']) {
    assert.throws(() => readEnvironment({ ...source, NODE_ENV: 'production', FRONTEND_ORIGINS: 'https://store.example.test',
      MONGODB_URI: 'mongodb://db.example.test/data?tls=true&' + flag + '=true' }), /MONGODB_URI/);
  }
  for (const dbName of [
    'compshop_dev', 'compshop-dev', 'compshop_test', 'compshop-test',
    'dev_compshop', 'dev-compshop', 'test_compshop', 'test-compshop',
    'test', 'dev', 'store_dev', 'store_test', 'admin', 'local', 'config',
  ]) {
    assert.throws(() => readEnvironment({
      ...source,
      NODE_ENV: 'production',
      FRONTEND_ORIGINS: 'https://store.example.test',
      MONGODB_URI: `mongodb://db.example.test/${dbName}?tls=true`,
    }), /MONGODB_URI/);
  }
  for (const dbName of ['compshop', 'compshop_prod']) {
    assert.equal(readEnvironment({
      ...source,
      NODE_ENV: 'production',
      FRONTEND_ORIGINS: 'https://store.example.test',
      MONGODB_URI: `mongodb://db.example.test/${dbName}?tls=true`,
    }).NODE_ENV, 'production');
  }
  assert.deepEqual(readEnvironment(source).FRONTEND_ORIGINS, ['https://store.example.test', 'https://admin.example.test']);
});

test('session defaults and production cookie restrictions', async () => {
  const store = new session.MemoryStore();
  const config = readEnvironment(source);
  const local = sessionOptions(config, store);
  assert.equal(local.store, store);
  assert.equal(local.rolling, true);
  assert.equal(local.name, 'compshop.sid');
  assert.equal(local.saveUninitialized, false);
  assert.equal(local.resave, false);
  assert.deepEqual(local.cookie, { httpOnly: true, secure: false, path: '/', sameSite: 'lax', maxAge: 28800000 });
  const prod = sessionOptions(readEnvironment({ ...source, FRONTEND_ORIGINS: 'https://store.example.test', MONGODB_URI: 'mongodb://127.0.0.1:27017/compshop?directConnection=true', NODE_ENV: 'production', SESSION_SAME_SITE: 'lax', SESSION_MAX_AGE_SECONDS: '900' }), store);
  assert.equal(prod.name, '__Host-compshop.sid');
  assert.deepEqual(prod.cookie, { httpOnly: true, secure: true, path: '/', sameSite: 'lax', maxAge: 900000 });
});

test('an unavailable database keeps the port open, reports not ready, and keeps credentials out of logs', async () => {
  const unavailable = createServer(socket => socket.destroy());
  await new Promise(resolve => unavailable.listen(0, '127.0.0.1', resolve));
  const spare = createServer(); await new Promise(resolve => spare.listen(0, '127.0.0.1', resolve));
  const port = spare.address().port; await new Promise(resolve => spare.close(resolve));
  const credentials = randomBytes(16).toString('hex');
  const uri = `mongodb://test:${credentials}@127.0.0.1:${unavailable.address().port}/test`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))],
    { env: { ...process.env, ...source, MONGODB_URI: uri, PORT: String(port) } });
  let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; });
  const closed = new Promise(resolve => child.once('exit', resolve));
  try {
    for (let i = 0; i < 100 && !output.includes('startup_failed'); i++) await new Promise(resolve => setTimeout(resolve, 200));
    assert.match(output, /startup_failed/);
    assert.equal(child.exitCode, null, 'the process keeps retrying instead of exiting');
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).status, 'starting');
    assert(!output.includes(credentials) && !output.includes(source.SESSION_SECRET));
    assert.doesNotMatch(output, /API listening/);
  } finally {
    child.kill(); await closed;
    await new Promise(resolve => unavailable.close(resolve));
  }
});

test('trusted proxies find the visitor and ignore addresses the visitor adds', async t => {
  const app = express(); app.set('trust proxy', parseTrustedProxies('private,cloudflare'));
  app.get('/', (req, res) => res.send(req.ip));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const seen = async forwarded => (await fetch(`http://127.0.0.1:${server.address().port}`, { headers: { 'X-Forwarded-For': forwarded } })).text();
  // Browser -> Cloudflare -> host load balancer -> app
  assert.equal(await seen('203.0.113.7, 172.68.1.1, 10.1.2.3'), '203.0.113.7');
  assert.equal(await seen('203.0.113.7, 172.68.1.1'), '203.0.113.7');
  assert.equal(await seen('203.0.113.7'), '203.0.113.7');
  assert.equal(await seen('2401:4900::5, 2400:cb00:1::1'), '2401:4900::5');
  assert.equal(await seen('1.2.3.4, 203.0.113.7, 172.68.1.1'), '203.0.113.7', 'spoofed entry is ignored');
  assert.equal(await seen('1.2.3.4, 2a06:98c0:3600::103, 172.68.1.1'), '2a06:98c0:3600::103', 'a Cloudflare Worker cannot vouch for an address');
  for (const bad of ['true', '1', '0.0.0.0/0', '10.0.0.0/33', '10.0.0.1/8/8', 'everyone', '']) assert.equal(parseTrustedProxies(bad), null, bad);
});

test('mail settings are complete or rejected, and codes are never logged in production', () => {
  const mail = { MAIL_PROVIDER: 'smtp', MAIL_FROM: 'Shop <orders@shop.example.test>', SMTP_HOST: 'smtp.example.test', SMTP_USER: 'u', SMTP_PASSWORD: 'p' };
  assert.deepEqual(readEnvironment({ ...source, ...mail, ADMIN_NOTIFICATION_EMAILS: 'A@example.test, b@example.test,' }).ADMIN_NOTIFICATION_EMAILS, ['a@example.test', 'b@example.test']);
  for (const key of ['MAIL_FROM', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'])
    assert.throws(() => readEnvironment({ ...source, ...mail, [key]: ' ' }), { message: 'Invalid server environment: ' + key });
  assert.throws(() => readEnvironment({ ...source, MAIL_PROVIDER: 'resend', MAIL_FROM: 'a@example.test' }), /RESEND_API_KEY/);
  assert.throws(() => readEnvironment({ ...source, ADMIN_NOTIFICATION_EMAILS: 'not-an-address' }), /ADMIN_NOTIFICATION_EMAILS/);
  assert.throws(() => readEnvironment({ ...source, NODE_ENV: 'production', FRONTEND_ORIGINS: 'https://shop.example.test',
    MONGODB_URI: 'mongodb://127.0.0.1/shop?directConnection=true', MAIL_PROVIDER: 'log' }), { message: 'Invalid server environment: MAIL_PROVIDER' });
});
