import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { addToCart, checkout, startShop } from './http-client.mjs';
import { businessRange, businessToday, daysBefore } from '../dist/dates.js';
import { browseLimiter, BROWSE_POLICY } from '../dist/catalog/guard.js';

test('calendar days follow India, including early mornings and year ends', () => {
  assert.deepEqual(businessRange('2026-12-31', '2026-12-31'), { $gte: new Date('2026-12-30T18:30:00Z'), $lt: new Date('2026-12-31T18:30:00Z') });
  assert.equal(businessRange(), undefined);
  assert.equal(businessToday(new Date('2026-12-31T18:29:59Z')), '2026-12-31');
  assert.equal(businessToday(new Date('2026-12-31T18:30:00Z')), '2027-01-01');
  assert.equal(daysBefore('2028-03-01', 1), '2028-02-29');
});

test('admin filters and the sales summary put orders on the right Indian day', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), shop = await startShop(t, { ...env, NODE_ENV: 'development', FRONTEND_ORIGINS: ['http://localhost:5173'] }, connection), { db } = shop;
  await shop.product('board', 50); const buyer = await shop.customer('buyer'), owner = await shop.admin();
  const place = async at => { await addToCart(buyer, 'board', 1); const { data } = await checkout(buyer);
    await db.collection('orders').updateOne({ _id: data.order.id }, { $set: { createdAt: new Date(at), status: 'confirmed', paymentStatus: 'paid', reservation: { state: 'consumed', expiresAt: null } } }); return data.order.id; };
  const lateNight = await place('2026-03-09T18:29:59.999Z'), midnight = await place('2026-03-09T18:30:00Z'), earlyMorning = await place('2026-03-09T23:45:00Z'), evening = await place('2026-03-10T18:29:59Z');
  const on = async (from, to = from) => (await owner(`/admin/orders?from=${from}&to=${to}&sort=date-asc`)).data.orders.map(order => order.id);
  assert.deepEqual(await on('2026-03-09'), [lateNight]);
  assert.deepEqual(await on('2026-03-10'), [midnight, earlyMorning, evening]);
  assert.deepEqual(await on('2026-03-09', '2026-03-10'), [lateNight, midnight, earlyMorning, evening]);
  assert.equal((await db.collection('orders').findOne({ _id: midnight })).createdAt.toISOString(), '2026-03-09T18:30:00.000Z', 'stored times stay in UTC');
  await db.collection('users').updateOne({ email: buyer.email }, { $set: { createdAt: new Date('2026-03-09T19:00:00Z') } });
  assert.equal((await owner('/admin/customers?from=2026-03-10&to=2026-03-10')).data.total, 1);
  assert.equal((await owner('/admin/customers?from=2026-03-09&to=2026-03-09')).data.total, 0);
  await db.collection('razorpayOrders').insertOne({ _id: midnight, provider: 'razorpay-test', amountMinor: 1, currency: 'INR', createdAt: new Date('2026-03-09T18:30:00Z') });
  assert.equal((await owner('/admin/payments?from=2026-03-10&to=2026-03-10')).data.total, 1);
  assert.equal((await owner('/admin/payments?from=2026-03-09&to=2026-03-09')).data.total, 0);
  await db.collection('orderHistory').insertOne({ orderId: 'marker', action: 'delivered', at: new Date('2026-03-09T18:30:00Z') });
  assert.equal((await owner('/admin/activity?entity=marker&from=2026-03-10&to=2026-03-10')).data.total, 1);

  const today = businessToday(); await place(businessRange(today).$gte); await place(new Date(+businessRange(today).$gte - 1));
  const { sales } = (await owner('/admin/overview')).data;
  assert.deepEqual(sales.today, { date: today, orders: 1, amount: 12000 });
  assert.deepEqual(sales.days.at(-2), { date: daysBefore(today, 1), orders: 1, amount: 12000 });
});

test('unpayable prices are refused at every step', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), shop = await startShop(t, { ...env, NODE_ENV: 'development', FRONTEND_ORIGINS: ['http://localhost:5173'] }, connection), { db } = shop;
  const owner = await shop.admin(), buyer = await shop.customer('buyer');
  await db.collection('categories').insertOne({ _id: 'boards', name: 'Boards', parentId: null, revision: 0 });
  const product = { slug: 'gpu', name: 'GPU', sku: 'GPU', brandId: 'maker', brandName: 'Maker', categoryId: 'boards', priceMinor: 5000 };
  for (const priceMinor of [0, -1, 99, 1.5, '5000', null]) assert.equal((await owner('/admin/products', 'POST', { ...product, priceMinor })).status, 400, String(priceMinor));
  assert.equal((await owner('/admin/products', 'POST', product)).status, 201);
  for (const priceMinor of [0, -500]) assert.equal((await owner('/admin/products/gpu', 'PATCH', { priceMinor })).status, 400);
  // Rows written before this rule, or directly into the database.
  await shop.product('free', 5, { priceMinor: 0 }); await shop.product('draft', 5, { priceMinor: 0, published: false }); await shop.product('good', 5);
  assert.equal((await owner('/admin/products/draft/publication', 'PATCH', { published: true })).status, 400);
  assert.equal((await addToCart(buyer, 'free')).status, 409);
  await addToCart(buyer, 'good', 1);
  await db.collection('carts').updateOne({ _id: buyer.id }, { $push: { lines: { productId: 'free', quantity: 1, observedPriceMinor: 0 } } });
  assert.deepEqual((await buyer('/checkout/preview')).data.issues, [{ productId: 'free', reason: 'unavailable' }]);
  assert.equal((await checkout(buyer)).status, 409);
  assert.equal((await checkout(buyer, { totalMinor: 1 })).status, 400, 'prices sent by the browser are refused');
  assert.equal(await db.collection('orders').countDocuments(), 0);
  assert.deepEqual(await shop.stock('free'), [5, 0]);
  await db.collection('products').updateOne({ _id: 'good' }, { $set: { stock: 0, allowBackorder: true } });
  assert.equal((await owner('/products/good')).data.product.stockStatus, 'out_of_stock', 'backorders are off');
  assert.equal((await owner('/products?inStock=true')).data.products.some(row => row.id === 'good'), false);
});

test('shoppers can search freely while a flood is slowed, one network at a time', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), shop = await startShop(t, env, connection);
  await shop.product('ryzen', 5, { name: 'Ryzen 7' });
  const shopper = shop.client('203.0.113.1'), flood = shop.client('203.0.113.2');
  for (let i = 0; i < 40; i++) for (const path of ['/products?q=ryzen' + i, '/products?limit=24', '/categories'])
    assert.equal((await shopper(path)).status, 200);
  const results = [];
  for (let i = 0; i < 25; i++) results.push(...await Promise.all(Array.from({ length: 10 }, (_, n) => flood('/products?q=x' + i + n))));
  assert(results.filter(result => result.status === 200).length <= BROWSE_POLICY.burst + 30);
  const refused = results.find(result => result.status === 429); assert(refused && Number(refused.retryAfter) >= 1);
  assert.equal((await shopper('/products?q=ryzen')).data.total, 1, 'others are unaffected');

  for (const bad of ['q=' + 'a'.repeat(201), 'limit=101', 'page=500&limit=100', 'page=0', 'q[$ne]=1', 'sort=evil', 'unknown=1', 'spec=[1]', 'q=%20'])
    assert.equal((await shopper('/products?' + bad)).status, 400, bad);
  assert.equal((await shopper('/products?q=' + encodeURIComponent('  RYZEN \u0000  7 '))).data.total, 1);
  assert.equal((await shopper('/products?q=' + encodeURIComponent('.*(a+)+$'))).data.total, 0, 'search text is never a pattern');
});

test('the pause doubles for a repeated flood and is forgotten after a quiet spell', () => {
  let now = 1e9; const limit = browseLimiter('secret', () => now), waits = [];
  const hit = () => { let wait = 0; try { limit({ method: 'GET', ip: '203.0.113.9', query: { q: 'a' } }, { set: (_, value) => { wait = Number(value); } }, () => {}); } catch { return wait; } return 0; };
  const flood = () => { for (let i = 0; i < 2000; i++) { const wait = hit(); if (wait) return wait; } };
  for (let i = 0; i < 4; i++) { waits.push(flood()); now += waits.at(-1) * 1000; }
  assert.deepEqual(waits, [5, 10, 20, 40]);
  now += (BROWSE_POLICY.memorySeconds + 1) * 1000;
  assert.equal(hit(), 0); assert.equal(flood(), 5);
});

test('running out of memory for a password check asks the person to retry', async () => {
  const { withHashCapacity } = await import('../dist/auth/service.js');
  const { default: argon2 } = await import('argon2');
  const impossible = '$argon2id$v=19$m=4000000000,t=1,p=1$c29tZXNhbHRzb21lc2FsdA$Q2hlY2tDaGVja0NoZWNrQ2hlY2tDaGVja0NoZWNrMTI';
  for (let attempt = 0; attempt < 3; attempt++)
    await assert.rejects(withHashCapacity(() => argon2.verify(impossible, 'x')), { status: 503 });
  assert.equal(await withHashCapacity(async () => 'free again'), 'free again');
  await assert.rejects(withHashCapacity(async () => { throw new Error('other'); }), /other/);
});
