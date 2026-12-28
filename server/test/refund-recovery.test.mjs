import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { createApp } from '../dist/app.js';
import { provisionFirstAdmin } from '../dist/auth/provisionAdmin.js';
import { Carts } from '../dist/cart/service.js';
import { Orders } from '../dist/orders/service.js';
import { createRazorpayService } from '../dist/payments/razorpay.js';
import { Payments } from '../dist/payments/service.js';

test('external refunds and refund recovery', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t);
  const config = { ...env, TRUST_PROXY: '127.0.0.1', RAZORPAY_MODE: 'test', RAZORPAY_KEY_ID: 'rzp_test_fixture',
    RAZORPAY_KEY_SECRET: randomBytes(32).toString('hex'), RAZORPAY_WEBHOOK_SECRET: randomBytes(32).toString('hex') };
  const db = connection.db, orders = new Orders(connection), carts = new Carts(db);
  const remote = new Map(), payments = new Map(), providerRefunds = new Map();
  let lookupDown = false;
  const connect = () => ({
    orders: {
      create: async request => { const item = { ...request, id: 'order_' + randomBytes(8).toString('hex') }; remote.set(request.receipt, item); return item; },
      all: async ({ receipt }) => ({ items: remote.has(receipt) ? [remote.get(receipt)] : [] }),
      fetch: async id => [...remote.values()].find(row => row.id === id),
      fetchPayments: async () => ({ count: 0, items: [] }),
    },
    payments: {
      fetch: async id => payments.get(id),
      fetchMultipleRefund: async id => {
        if (lookupDown) throw Error('offline');
        const items = providerRefunds.get(id) ?? [];
        return { count: items.length, items };
      },
    },
    refunds: { fetch: async id => [...providerRefunds.values()].flat().find(row => row.id === id) },
  });
  const app = await createApp(config, connection, connect);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const worker = () => new Payments(db, orders, createRazorpayService(config, db, connect), config.RAZORPAY_KEY_ID);
  const service = worker();
  const sign = (key, value) => createHmac('sha256', key).update(value).digest('hex');
  const body = (entity, kind, event = entity.status) =>
    Buffer.from(JSON.stringify({ event: kind + '.' + event, created_at: 12345, payload: { [kind]: { entity } } }));
  const deliver = (raw, id = randomUUID()) => service.webhook(raw, sign(config.RAZORPAY_WEBHOOK_SECRET, raw), id);

  const password = randomBytes(24).toString('hex');
  await provisionFirstAdmin(connection, { name: 'Test Admin', email: 'admin@example.test', password });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  function client() {
    let cookie = '', csrf = '';
    return async (path, method = 'GET', data, extra = {}) => {
      const response = await fetch(base + path, { method, headers: { Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https',
        Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json', ...extra },
      body: data === undefined ? undefined : JSON.stringify(data) });
      if (response.headers.has('set-cookie')) cookie = response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
      const json = response.status === 204 ? null : await response.json();
      if (json?.csrfToken) csrf = json.csrfToken;
      return { status: response.status, data: json };
    };
  }
  const guest = client(), admin = client();
  await admin('/auth/csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1' });
  assert.equal((await admin('/auth/login', 'POST', { email: 'admin@example.test', password })).status, 200);

  async function reserve() {
    const owner = randomBytes(12).toString('hex'), sku = 'board-' + owner, now = new Date();
    await db.collection('products').insertOne({ _id: sku, sku, name: 'Board', categoryId: 'boards', priceMinor: 12000, stock: 1,
      published: true, archived: false, createdAt: now, updatedAt: now });
    await carts.set(owner, sku, 1, true);
    const { quoteFingerprint } = await orders.preview(owner);
    const { order } = await orders.checkout(owner, { checkoutRequestId: randomUUID(), quoteFingerprint, paymentMethod: 'online',
      shippingAddress: { fullName: 'Buyer', street: 'Test street', city: 'Pune', state: 'MH', postalCode: '411001', phone: '9123456789' } });
    const launch = await service.start(order.id, owner, order.id);
    const payment = { id: 'pay_' + randomBytes(8).toString('hex'), order_id: launch.order_id, amount: 12000, currency: 'INR', status: 'captured' };
    payments.set(payment.id, payment);
    return { owner, id: order.id, payment };
  }
  async function paid() {
    const row = await reserve();
    await deliver(body(row.payment, 'payment'));
    assert.equal((await orders.detail(row.id, row.owner)).status, 'confirmed');
    return row;
  }
  const refund = (payment, amount = 12000, status = 'processed', extra = {}) =>
    ({ id: 'rfnd_' + randomBytes(8).toString('hex'), payment_id: payment.id, amount, currency: 'INR', status, ...extra });
  const dispatch = id => admin('/admin/orders/' + id + '/status', 'PATCH', { action: 'dispatched' });
  const external = id => db.collection('razorpayExternalRefunds').find({ orderId: id }).toArray();
  const job = id => db.collection('razorpayRefunds').findOne({ _id: id });
  const due = id => db.collection('razorpayRefunds').updateOne({ _id: id }, { $set: { nextAttempt: new Date(0) } });

  await t.test('full external refund is recorded once and blocks dispatch', async () => {
    const b = await paid(), r = refund(b.payment), raw = body(r, 'refund'), eventId = randomUUID();
    await Promise.all([deliver(raw, eventId), deliver(raw, eventId)]);
    await deliver(raw);
    await deliver(body({ ...r, status: 'pending' }, 'refund', 'created'));
    assert.deepEqual((await external(b.id)).map(row => [row.amount, row.status]), [[12000, 'processed']]);
    assert.equal(await db.collection('orderHistory').countDocuments({ orderId: b.id, action: /^external_refund_/ }), 1);
    assert.equal((await dispatch(b.id)).status, 409);
    assert.equal((await service.summary(b.id, false)).refundStatus, 'processed');
    const exceptions = (await admin('/admin/payment-exceptions?limit=100')).data.exceptions;
    assert(exceptions.some(row => row.orderId === b.id && row.kind === 'external_refund'));
    await assert.rejects(service.allowFulfilment(r.id, 'admin', 'no'), { status: 409 });
    assert.equal((await admin('/admin/overview')).data.refunds.amount, 12000);
    // Cancelling afterwards must not send the money again.
    await orders.adminCancel(b.id, 'admin', 'refunded in dashboard');
    assert.equal(await job(b.id), null);
  });

  await t.test('partial external refund holds dispatch until staff release it', async () => {
    const b = await paid(), r = refund(b.payment, 2000);
    await deliver(body(r, 'refund'));
    assert.equal((await service.summary(b.id, false)).refundStatus, 'partially_refunded');
    assert.equal((await dispatch(b.id)).status, 409);
    const path = '/admin/external-refunds/' + r.id + '/allow-fulfilment';
    assert.equal((await guest(path, 'POST', { reason: 'x' })).status, 401);
    assert.equal((await admin(path, 'POST', { reason: 'x' }, { 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await admin(path, 'POST', {})).status, 400);
    assert.equal((await admin(path, 'POST', { reason: 'Price adjustment' })).status, 204);
    providerRefunds.set(b.payment.id, [r]);
    assert.equal((await dispatch(b.id)).status, 200);
  });

  await t.test('cancelling after a partial external refund queues only the remainder', async () => {
    const b = await paid();
    await deliver(body(refund(b.payment, 2000), 'refund'));
    await orders.adminCancel(b.id, 'admin', 'customer request');
    assert.equal((await job(b.id)).amount, 10000);
  });

  await t.test('dispatch checks the provider when no webhook arrived', async () => {
    const b = await paid();
    providerRefunds.set(b.payment.id, [refund(b.payment)]);
    lookupDown = true;
    assert.equal((await dispatch(b.id)).status, 503);
    assert.equal((await orders.detail(b.id, b.owner)).status, 'confirmed');
    lookupDown = false;
    assert.equal((await dispatch(b.id)).status, 409);
    assert.equal((await external(b.id)).length, 1);
  });

  await t.test('refund arriving before its capture is held and applied later', async () => {
    const b = await reserve();
    await assert.rejects(deliver(body(refund(b.payment), 'refund')), { status: 503 });
    await deliver(body(b.payment, 'payment'));
    await service.sweep();
    assert.equal((await external(b.id)).length, 1);
    assert.equal((await dispatch(b.id)).status, 409);
  });

  await t.test('refund for a shipped order is recorded and delivery can still be noted', async () => {
    const b = await paid();
    assert.equal((await dispatch(b.id)).status, 200);
    await deliver(body(refund(b.payment), 'refund'));
    assert.equal((await external(b.id)).length, 1);
    assert.equal((await orders.fulfil(b.id, 'delivered', 'admin')).status, 'delivered');
  });

  await t.test('invalid signature changes nothing', async () => {
    const b = await paid();
    await assert.rejects(service.webhook(body(refund(b.payment), 'refund'), '0'.repeat(64), randomUUID()), { status: 400 });
    assert.equal((await external(b.id)).length, 0);
  });

  async function cancelled() {
    const b = await paid();
    await orders.cancel(b.id, b.owner);
    return b;
  }

  await t.test('transient failures back off, survive restart, stop at the limit and can be retried', async () => {
    const b = await cancelled();
    const send = t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 502 }));
    await worker().sweep();
    let row = await job(b.id);
    assert.equal(row.sendAttempts, 1); assert.equal(row.lastError.kind, 'transient'); assert.equal(row.stoppedAt, undefined);
    const calls = send.mock.callCount();
    await worker().sweep();
    assert.equal(send.mock.callCount(), calls, 'not due yet');
    for (let i = 0; i < 20; i++) { await due(b.id); await worker().sweep(); }
    row = await job(b.id);
    assert.equal(row.sendAttempts, 16); assert(row.stoppedAt);
    assert.equal(send.mock.callCount(), 16);
    send.mock.restore();
    const path = '/admin/refunds/' + b.id + '/retry';
    assert.equal((await guest(path, 'POST', {})).status, 401);
    assert.equal((await admin(path, 'POST', {}, { 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await admin(path, 'POST', {})).status, 204);
    assert.equal((await admin(path, 'POST', {})).status, 409);
    row = await job(b.id);
    assert.equal(row.sendAttempts, 0); assert.equal(row.stoppedAt, undefined);
    await db.collection('razorpayRefunds').deleteOne({ _id: b.id }); // Keep later sweeps to their own job.
  });

  await t.test('permanent rejection stops at once; a retry adopts a refund the provider already holds', async () => {
    const b = await cancelled(), real = globalThis.fetch;
    const send = t.mock.method(globalThis, 'fetch', async (url, init) => String(url).startsWith('https://api.razorpay.com') ?
      new Response(JSON.stringify({ error: { description: 'Not enough balance' } }), { status: 400 }) : real(url, init));
    await service.sweep();
    let row = await job(b.id);
    assert.equal(row.lastError.kind, 'permanent'); assert.match(row.lastError.message, /Not enough balance/); assert(row.stoppedAt);
    await due(b.id); await service.sweep();
    assert.equal(send.mock.callCount(), 1);
    providerRefunds.set(b.payment.id, [refund(b.payment, 12000, 'processed', { receipt: b.id })]);
    assert.equal((await admin('/admin/refunds/' + b.id + '/retry', 'POST', {})).status, 204);
    await service.sweep();
    assert.equal((await job(b.id)).status, 'processed');
    assert.equal(send.mock.calls.filter(call => String(call.arguments[0]).startsWith('https://api.razorpay.com')).length, 1,
      'no second refund request');
    send.mock.restore();
  });

  await t.test('retrying a provider-failed refund uses a new idempotency key', async () => {
    const b = await cancelled(), keys = [], sent = [];
    const send = t.mock.method(globalThis, 'fetch', async (url, init) => {
      if (!String(url).startsWith('https://api.razorpay.com')) return real(url, init);
      keys.push(init.headers['X-Refund-Idempotency']);
      const r = refund(b.payment, 12000, 'pending', { receipt: JSON.parse(init.body).receipt });
      sent.push(r);
      return new Response(JSON.stringify(r), { status: 200 });
    });
    const real = send.mock.original ?? globalThis.fetch;
    await service.sweep();
    providerRefunds.set(b.payment.id, [{ ...sent[0], status: 'failed' }]);
    await deliver(body({ ...sent[0], status: 'failed' }, 'refund'));
    assert.equal((await job(b.id)).status, 'failed');
    await service.retryRefund(b.id, 'admin');
    await service.sweep();
    assert.deepEqual(keys, [b.id, b.id + '-r1']);
    await deliver(body({ ...sent[0], status: 'failed' }, 'refund'));
    const row = await job(b.id);
    assert.equal(row.providerRefundId, sent[1].id); assert.equal(row.status, 'pending');
    assert.equal((await external(b.id)).length, 0);
    send.mock.restore();
  });

  const real = globalThis.fetch;
  /** Stands in for the refund endpoint and records the amounts the shop asked Razorpay to return. */
  const refundEndpoint = sent => t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (!String(url).startsWith('https://api.razorpay.com')) return real(url, init);
    const request = JSON.parse(init.body); sent.push(request.amount);
    const payment = String(url).split('/').at(-2);
    const r = refund({ id: payment }, request.amount, 'processed', { receipt: request.receipt });
    providerRefunds.set(payment, [...(providerRefunds.get(payment) ?? []), r]);
    return new Response(JSON.stringify(r), { status: 200 });
  });
  const flagged = async id => (await admin('/admin/payment-exceptions?limit=100')).data.exceptions
    .some(row => row.orderId === id && row.issues.includes('refund_payment_mismatch'));
  const run = async id => { for (let i = 0; i < 3; i++) { await due(id); await service.sweep(); } };

  await t.test('a Dashboard refund after queueing sends only what is still owed', async () => {
    const b = await cancelled(), sent = [];
    await deliver(body(refund(b.payment, 2000), 'refund'));
    const send = refundEndpoint(sent);
    await run(b.id);
    assert.deepEqual(sent, [10000]);
    assert.equal((await job(b.id)).status, 'processed');
    assert.equal(await flagged(b.id), false, 'a correct remainder is not an exception');
    send.mock.restore();
  });

  await t.test('a pending Dashboard refund that fails before sending restores the full amount', async () => {
    const b = await paid(), sent = [], r = refund(b.payment, 2000, 'pending');
    await deliver(body(r, 'refund', 'created'));
    await orders.adminCancel(b.id, 'admin', 'x');
    await deliver(body({ ...r, status: 'failed' }, 'refund'));
    const send = refundEndpoint(sent);
    await run(b.id);
    assert.deepEqual(sent, [12000]);
    send.mock.restore();
  });

  await t.test('a shortfall after the remainder was sent stays visible to staff', async () => {
    const b = await paid(), sent = [], r = refund(b.payment, 2000, 'pending');
    await deliver(body(r, 'refund', 'created'));
    await orders.adminCancel(b.id, 'admin', 'x');
    const send = refundEndpoint(sent);
    await run(b.id);
    await deliver(body({ ...r, status: 'failed' }, 'refund'));
    assert.equal(await flagged(b.id), true);
    // Staff settle the difference in the Dashboard.
    await deliver(body(refund(b.payment, 2000), 'refund'));
    assert.equal(await flagged(b.id), false);
    send.mock.restore();
  });
});
