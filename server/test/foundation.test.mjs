import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createServer } from 'node:net';
import { promisify } from 'node:util';
import { test } from 'node:test';
import argon2 from 'argon2';
import session from 'express-session';
import { readEnvironment } from '../dist/config/env.js';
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

test('an unavailable database prevents startup and keeps credentials out of logs', async () => {
  const unavailable = createServer(socket => socket.destroy());
  await new Promise(resolve => unavailable.listen(0, '127.0.0.1', resolve));
  try {
    const credentials = randomBytes(16).toString('hex');
    const uri = `mongodb://test:${credentials}@127.0.0.1:${unavailable.address().port}/test`;
    const serverEntry = fileURLToPath(new URL('../dist/server.js', import.meta.url));
    await assert.rejects(promisify(execFile)(process.execPath, [serverEntry], {
      env: { ...process.env, ...source, MONGODB_URI: uri, PORT: '3001' }, timeout: 20000,
    }), err => {
      assert.equal(err.code, 1);
      assert.match(err.stderr, /startup failed/i);
      assert.doesNotMatch(err.stdout, /listening/i);
      assert(!err.stderr.includes(credentials) && !err.stderr.includes(source.SESSION_SECRET));
      return true;
    });
  } finally {
    await new Promise(resolve => unavailable.close(resolve));
  }
});
