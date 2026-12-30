import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { addToCart, checkout, fakeGateway, razorpayEnv, startShop } from './http-client.mjs';
import { ExpiryWorker } from '../dist/orders/worker.js';

const lapse = async (shop, connection, id, minutesAgo = 0) => {
  await shop.db.collection('orders').updateOne({ _id: id }, { $set: { 'reservation.expiresAt': new Date(0) } });
  await new ExpiryWorker(connection).sweep();
  if (minutesAgo) await shop.db.collection('orders').updateOne({ _id: id }, { $set: { updatedAt: new Date(Date.now() - minutesAgo * 60000) } });
};

test('an account that lets holds lapse has to wait, and paying clears its record', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), gateway = fakeGateway();
  const shop = await startShop(t, { ...env, ...razorpayEnv() }, connection, { gateway: gateway.connect });
  await shop.product('board', 10);
  const buyer = await shop.customer('buyer'), honest = await shop.customer('honest');
  const hold = async () => { await addToCart(buyer, 'board', 1); return checkout(buyer); };
  for (let i = 0; i < 3; i++) {
    const held = await hold(); assert.equal(held.status, 201, 'a few unpaid orders are normal');
    await lapse(shop, connection, held.data.order.id);
    assert.deepEqual(await shop.stock('board'), [10, 0]);
  }
  const refused = await hold();
  assert.equal(refused.status, 429); assert.match(refused.data.error, /in 15 minutes/);
  assert.deepEqual(await shop.stock('board'), [10, 0]);
  await addToCart(honest, 'board', 1); assert.equal((await checkout(honest)).status, 201, 'other customers are not affected');

  const backdate = minutes => shop.db.collection('orders').updateMany({ customerId: buyer.id, status: 'expired' }, { $set: { updatedAt: new Date(Date.now() - minutes * 60000) } });
  await backdate(16);
  const fourth = await checkout(buyer); assert.equal(fourth.status, 201);
  await lapse(shop, connection, fourth.data.order.id);
  await addToCart(buyer, 'board', 1); await backdate(16);
  assert.match((await checkout(buyer)).data.error, /in 4[34] minutes/, 'the wait grows');
  await backdate(61);
  const fifth = await checkout(buyer); assert.equal(fifth.status, 201);

  gateway.pay(fifth.data.order.id);
  await shop.db.collection('razorpayOrders').updateMany({}, { $set: { nextPaymentCheck: new Date(0) } });
  await shop.app.locals.payments.sweep();
  assert.equal((await buyer('/orders/' + fifth.data.order.id)).data.order.status, 'confirmed');
  assert.equal((await hold()).status, 201, 'a paid order clears the record');
});

test('a late capture is refunded and does not count against the customer', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), gateway = fakeGateway();
  const shop = await startShop(t, { ...env, ...razorpayEnv() }, connection, { gateway: gateway.connect });
  await shop.product('board', 10); const buyer = await shop.customer('buyer');
  for (let i = 0; i < 3; i++) {
    await addToCart(buyer, 'board', 1); const { data } = await checkout(buyer);
    await lapse(shop, connection, data.order.id); gateway.pay(data.order.id);
    await shop.db.collection('razorpayOrders').updateMany({ _id: data.order.id }, { $set: { nextPaymentCheck: new Date(0) } });
    await shop.app.locals.payments.sweep();
    assert.equal((await shop.db.collection('razorpayRefunds').findOne({ _id: data.order.id }))?.amount, 12000);
  }
  await addToCart(buyer, 'board', 1);
  assert.equal((await checkout(buyer)).status, 201);
  assert.deepEqual(await shop.stock('board'), [9, 1]);
});

test('parallel buyers never oversell, one account holds one unpaid order, and replays reserve nothing', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), shop = await startShop(t, { ...env, ...razorpayEnv() }, connection, { gateway: fakeGateway().connect });
  await shop.product('last', 3); await shop.product('other', 50);
  const buyers = [];
  for (let i = 0; i < 8; i++) { const buyer = await shop.customer('buyer' + i); await addToCart(buyer, 'last', 1); buyers.push(buyer); }
  const results = await Promise.all(buyers.map(buyer => checkout(buyer)));
  assert.equal(results.filter(result => result.status === 201).length, 3);
  assert(results.every(result => [201, 409].includes(result.status)), JSON.stringify(results.map(result => result.status)));
  assert.deepEqual(await shop.stock('last'), [0, 3]);

  const index = results.findIndex(result => result.status === 201), winner = buyers[index];
  const replay = await winner('/checkout', 'POST', results[index].body);
  assert.equal(replay.status, 200); assert.equal(replay.data.order.id, results[index].data.order.id);
  await addToCart(winner, 'other', 1);
  const second = await Promise.all([1, 2, 3].map(() => checkout(winner)));
  assert(second.every(result => result.status === 409), 'one unpaid order per account');
  assert.deepEqual(await shop.stock('other'), [50, 0]);

  await shop.db.collection('orders').updateMany({ status: 'awaiting_payment' }, { $set: { 'reservation.expiresAt': new Date(0) } });
  await Promise.all([1, 2, 3].map(() => new ExpiryWorker(connection).sweep()));
  assert.deepEqual(await shop.stock('last'), [3, 0], 'parallel sweeps release each unit once');
});

test('one network cannot keep many unpaid orders open, and suspension stops checkout', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), shop = await startShop(t, { ...env, ...razorpayEnv() }, connection, { gateway: fakeGateway().connect });
  await shop.product('board', 50);
  const results = [];
  for (let i = 0; i < 11; i++) { const buyer = await shop.customer('farm' + i, { ip: '198.51.100.5' }); await addToCart(buyer, 'board', 1); results.push((await checkout(buyer)).status); }
  assert.deepEqual(results, [...Array(10).fill(201), 429]);
  const elsewhere = await shop.customer('elsewhere'), owner = await shop.admin();
  await addToCart(elsewhere, 'board', 1);
  assert.equal((await owner(`/admin/customer-security/${elsewhere.id}/suspend`, 'POST', { reason: 'test' })).status, 200);
  assert.equal((await checkout(elsewhere)).status, 401);
  assert.equal(await shop.db.collection('customerSecurityAudit').countDocuments({ actorId: owner.id, targetId: elsewhere.id, action: 'suspend' }), 1);
  assert.equal((await owner(`/admin/customer-security/${owner.id}/suspend`, 'POST', { reason: 'mistake' })).status, 403, 'never oneself');
});
