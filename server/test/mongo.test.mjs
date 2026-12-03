import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { test } from 'node:test';
import argon2 from 'argon2';
import express from 'express';
import session from 'express-session';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { connectDatabase } from '../dist/config/database.js';
import mongoose from 'mongoose';
import { User } from '../dist/models/User.js';
import { createApp } from '../dist/app.js';
import { createSessionStore, sessionOptions } from '../dist/config/session.js';

test('MongoDB and HTTP integration', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t, { existingUsers: true });

  await t.test('accounts, sessions and cleanup share primary reads and majority journaled writes', () => {
    for (const collection of [connection.db.collection('users'), connection.db.collection('sessions')]) {
      assert.equal(collection.readPreference.mode, 'primary');
      assert.equal(collection.readConcern.level, 'majority');
      assert.equal(collection.writeConcern.w, 'majority');
      assert.equal(collection.writeConcern.journal, true);
    }
  });

  await t.test('unique index rejects equivalent emails and queries exclude password hashes', async () => {
    const passwordHash = await argon2.hash(randomBytes(32), { type: argon2.argon2id });
    const account = { name: 'Test Customer', email: 'customer@example.test', passwordHash };
    const saved = await User.create(account);
    assert(saved.createdAt instanceof Date && saved.updatedAt instanceof Date);
    await assert.rejects(User.create({ ...account, email: ' CUSTOMER@example.test ' }), { code: 11000 });
    assert.equal((await User.findById(saved.id).lean()).passwordHash, undefined);
    const selected = await User.findById(saved.id).select('+passwordHash');
    assert.equal(selected.passwordHash, passwordHash);
    assert.equal(selected.toJSON().passwordHash, undefined);
    await assert.rejects(User.bulkWrite([{ updateOne: { filter: { _id: saved.id }, update: { passwordHash: 'plaintext' } } }]), { code: 121 });
    await assert.rejects(User.bulkWrite([{ updateOne: { filter: { _id: saved.id }, update: { role: 'owner' } } }]), { code: 121 });
    await assert.rejects(User.updateOne({ _id: saved.id }, { passwordHash: 'plaintext' }), /passwordHash/);
    assert.equal((await User.findById(saved.id).select('+passwordHash')).passwordHash, passwordHash);
  });

  await t.test('only the configured proxy can establish a secure forwarded request', async () => {
    for (const [trusted, secure] of [[undefined, false], ['192.0.2.8', false], ['127.0.0.1', true]]) {
      const app = await createApp({ ...env, TRUST_PROXY: trusted }, connection);
      const request = Object.assign(Object.create(app.request), {
        socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-proto': 'https' },
      });
      assert.equal(request.secure, secure);
    }
  });

  await t.test('health, credentialed CORS, security headers, body limits and 404s', async () => {
    const app = await createApp({ ...env, NODE_ENV: 'development' }, connection);
    const http = app.listen(0, '127.0.0.1');
    await once(http, 'listening');
    try {
      const base = 'http://127.0.0.1:' + http.address().port;
      const origin = env.FRONTEND_ORIGINS[0];
      const health = await fetch(base + '/health', { headers: { Origin: origin } });
      assert.equal(health.status, 200);
      assert.deepEqual(await health.json(), { status: 'ok' });
      assert.equal(health.headers.get('access-control-allow-origin'), origin);
      assert.equal(health.headers.get('access-control-allow-credentials'), 'true');
      assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(health.headers.get('set-cookie'), null);
      const other = await fetch(base + '/health', { headers: { Origin: 'https://other.example.test' } });
      assert.equal(other.headers.get('access-control-allow-origin'), null);
      assert.equal(other.headers.get('access-control-allow-credentials'), null);
      const preflight = await fetch(base + '/health', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
      assert.equal((await fetch(base + '/health?unexpected=1')).status, 400);
      assert.equal((await fetch(base + '/unknown')).status, 404);
      for (const [body, status] of [['{', 400], [JSON.stringify({ text: 'x'.repeat(33000) }), 413]]) {
        const response = await fetch(base + '/unknown', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
        assert.equal(response.status, status);
        assert.deepEqual(Object.keys(await response.json()), ['error']);
      }
    } finally {
      await promisify(http.close.bind(http))();
    }
  });

  await t.test('production cookie and persisted sessions survive middleware recreation', async () => {
    const servers = [];
    try {
      let cookie;
      for (const count of [1, 2]) {
        const app = express();
        app.set('trust proxy', 'loopback');
        const store = await createSessionStore(connection, env);
        app.use(session(sessionOptions(env, store)));
        app.get('/', (req, res) => {
          req.session.visits = (req.session.visits ?? 0) + 1;
          res.json(req.session.visits);
        });
        app.get('/read', (req, res) => { res.json(req.session.visits ?? null); });
        const release = Promise.withResolvers();
        app.locals.release = release;
        app.get('/slow', async (req, res) => { app.locals.started.resolve(); await release.promise; res.json(req.session.visits); });
        app.locals.started = Promise.withResolvers();
        const http = app.listen(0, '127.0.0.1');
        http.locals = app.locals;
        servers.push(http);
        await once(http, 'listening');
        const headers = { 'X-Forwarded-Proto': 'https' };
        if (cookie) headers.Cookie = cookie;
        const response = await fetch('http://127.0.0.1:' + http.address().port, { headers });
        assert.equal(await response.json(), count);
        if (!cookie) {
          const set = response.headers.get('set-cookie');
          assert.match(set, /^__Host-compshop\.sid=/);
          for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert(set.includes(attribute));
          assert(!set.includes('Domain='));
          cookie = set.split(';')[0];
        }
      }
      const sessions = connection.db.collection('sessions');
      assert.equal(await sessions.countDocuments(), 1);
      const original = await sessions.findOne();
      await new Promise(resolve => setTimeout(resolve, 1100));
      const read = () => fetch('http://127.0.0.1:' + servers[0].address().port + '/read', {
        headers: { Cookie: cookie, 'X-Forwarded-Proto': 'https' },
      });
      const renewed = await read();
      assert.equal(await renewed.json(), 2);
      const expires = /Expires=([^;]+)/.exec(renewed.headers.get('set-cookie'))[1];
      const refreshed = await sessions.findOne();
      assert(refreshed.expires > original.expires);
      assert(Math.abs(Date.parse(expires) - refreshed.expires.getTime()) < 1000);
      await sessions.updateOne({ _id: original._id }, { $set: { expires: new Date(Date.now() - 1000) } });
      const expired = await read();
      assert.equal(await expired.json(), null);
      assert.equal(expired.headers.get('set-cookie'), null);
      await sessions.updateOne({ _id: original._id }, { $set: { expires: new Date(Date.now() + 60000) } });
      const slow = fetch('http://127.0.0.1:' + servers[0].address().port + '/slow', { headers: { Cookie: cookie, 'X-Forwarded-Proto': 'https' } });
      await servers[0].locals.started.promise;
      await sessions.updateOne({ _id: original._id }, { $set: { expires: new Date(0) } });
      servers[0].locals.release.resolve();
      assert.equal(await (await slow).json(), 2);
      assert.equal(await (await read()).json(), null);
      for (const update of [{ $unset: { expires: '' } }, { $set: { expires: 'invalid' } }]) {
        await sessions.updateOne({ _id: original._id }, update);
        assert.equal(await (await read()).json(), null);
      }
      assert(refreshed.expires instanceof Date);
      assert((await sessions.indexes()).some(index => index.key.expires === 1 && index.expireAfterSeconds === 0));
    } finally {
      await Promise.all(servers.map(http => promisify(http.close.bind(http))()));
    }
  });
  await t.test('incompatible imported accounts stop migration without exposing credentials', async () => {
    await connection.db.collection('users').insertOne({ email: 'Legacy', passwordHash: 'unsupported' }, { bypassDocumentValidation: true });
    await mongoose.disconnect();
    await assert.rejects(connectDatabase(env.MONGODB_URI), { message: 'Existing users require migration before startup' });
  });
});
