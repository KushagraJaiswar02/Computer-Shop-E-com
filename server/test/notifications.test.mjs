import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { addToCart, checkout, fakeGateway, mailbox, razorpayEnv, startShop, until } from './http-client.mjs';
import { MailError } from '../dist/mail/transport.js';
import { compose } from '../dist/mail/templates.js';

const staff = 'orders@example.test';
async function shopWithMail(t) {
  const { env, connection } = await liveDatabase(t), mail = mailbox(), gateway = fakeGateway();
  const shop = await startShop(t, { ...env, ...razorpayEnv(), ADMIN_NOTIFICATION_EMAILS: [staff] }, connection, { mail, gateway: gateway.connect });
  const pay = async (id, status) => { const row = gateway.pay(id, status);
    await shop.db.collection('razorpayOrders').updateOne({ _id: id }, { $set: { nextPaymentCheck: new Date(0) } }); await shop.app.locals.payments.sweep(); return row; };
  return { ...shop, mail, gateway, pay, sweep: () => shop.app.locals.notifications.sweep() };
}
const subjects = (mail, to) => mail.to(to).map(message => message.subject.replace(/#[0-9A-F]{8}/, '#'));

test('an order is announced once at every step, only to a confirmed address', liveOptions, async t => {
  const shop = await shopWithMail(t), { mail, db } = shop;
  await shop.product('board', 9);
  const buyer = await shop.customer('buyer'), owner = await shop.admin();
  await addToCart(buyer, 'board', 2);
  const { data: { order } } = await checkout(buyer);
  await shop.pay(order.id, 'failed'); await shop.sweep();
  assert.deepEqual(subjects(mail, buyer.email).sort(), ['Order # placed', 'Payment did not go through for order #']);
  assert.equal(mail.to(staff).length, 0, 'unpaid orders do not disturb staff');
  mail.clear();
  await shop.pay(order.id);
  for (const action of ['processing', 'dispatched', 'shipped', 'delivered'])
    assert.equal((await owner(`/admin/orders/${order.id}/status`, 'PATCH', { action })).status, 200, action);
  await Promise.all([shop.sweep(), shop.sweep(), shop.sweep()]); await shop.sweep();
  assert.deepEqual(subjects(mail, buyer.email).sort(), ['Order # delivered', 'Order # has been dispatched', 'Order # has shipped', 'Order # is being prepared', 'Payment received for order #']);
  const [alert] = mail.to(staff);
  assert.equal(mail.to(staff).length, 1);
  assert.match(alert.text, /2 x Test board \(BOARD\) - ₹240\.00/); assert.match(alert.text, /1 MG Road/);
  assert.equal(new Set(mail.sent.map(message => message.key)).size, mail.sent.length);
  assert.equal(await db.collection('mailOutbox').countDocuments({ payload: { $exists: true } }), 0, 'content is dropped once sent');
  assert(!('mail' in (await owner('/admin/orders/' + order.id)).data.history[0]));

  mail.clear();
  await db.collection('users').updateOne({ email: buyer.email }, { $set: { emailVerified: false } });
  await db.collection('orderHistory').insertOne({ orderId: order.id, action: 'refund_processed', at: new Date() });
  await shop.sweep(); assert.equal(mail.sent.length, 0);
});

test('cancellation and refund emails follow the refund, and old events stay silent', liveOptions, async t => {
  const shop = await shopWithMail(t), { mail, db, gateway } = shop;
  await shop.product('board', 9); const buyer = await shop.customer('buyer');
  await addToCart(buyer, 'board', 1); const { data: { order } } = await checkout(buyer);
  const paid = await shop.pay(order.id); await shop.sweep(); mail.clear();
  assert.equal((await buyer(`/orders/${order.id}/cancel`, 'POST', {})).status, 200);
  await shop.sweep();
  assert.deepEqual(subjects(mail, buyer.email).sort(), ['Order # cancelled', 'Refund started for order #']);
  assert.match(mail.sent.find(message => /cancelled/.test(message.subject)).text, /will be refunded/);
  gateway.refunds.set(paid.id, [{ id: 'rfnd_1', payment_id: paid.id, amount: 12000, currency: 'INR', status: 'processed', receipt: order.id }]);
  await db.collection('razorpayRefunds').updateMany({}, { $set: { nextAttempt: new Date(0) } });
  await shop.app.locals.payments.sweep(); await shop.sweep();
  assert.equal(subjects(mail, buyer.email).at(-1), 'Refund completed for order #');
  mail.clear();
  await db.collection('orderHistory').insertOne({ orderId: order.id, action: 'delivered', at: new Date(Date.now() - 25 * 3600000) });
  await shop.sweep(); assert.equal(mail.sent.length, 0);
});

test('a mail outage never blocks an order, is retried later, and permanent failures stop', liveOptions, async t => {
  const shop = await shopWithMail(t), { mail, db } = shop, box = db.collection('mailOutbox');
  await shop.product('board', 9); const buyer = await shop.customer('buyer'), owner = await shop.admin();
  mail.fail = new MailError('Mail provider unreachable');
  await addToCart(buyer, 'board', 1);
  const placed = await checkout(buyer); assert.equal(placed.status, 201);
  await shop.sweep();
  const waiting = await box.findOne({ kind: 'order.created' });
  assert.equal(waiting.status, 'queued'); assert(waiting.nextAttempt > new Date());
  assert(!JSON.stringify(waiting).includes(buyer.email), 'stored encrypted');
  await shop.sweep(); assert.equal((await box.findOne({ _id: waiting._id })).attempts, 1, 'backs off');
  mail.fail = null; await box.updateMany({}, { $set: { nextAttempt: new Date(0) } });
  await shop.sweep(); await shop.sweep(); assert.equal(mail.to(buyer.email).length, 1);

  mail.clear(); mail.fail = new MailError('Mail provider answered 422', true);
  await shop.pay(placed.data.order.id); await shop.sweep();
  assert.equal(await box.countDocuments({ status: 'failed' }), 2);
  assert.deepEqual((await owner('/admin/overview')).data.mail, { enabled: true, failed: 2, waiting: 0 });
});

test('a product question reaches the admin and the staff inbox, with its product', liveOptions, async t => {
  const shop = await shopWithMail(t), { mail, db } = shop;
  await shop.product('board', 9, { images: ['/brand/a.webp'] }); await shop.product('hidden', 1, { published: false });
  const owner = await shop.admin(), guest = shop.client(); await guest.start();
  const ask = extra => guest('/enquiries', 'POST', { requestId: randomUUID(), customerName: 'Ravi <b>', email: 'ravi@example.test', enquiryType: 'product_question',
    productId: 'board', message: 'Does it fit <script>alert(1)</script>?', ...extra });
  const sent = await ask(); assert.equal(sent.status, 201);
  assert.equal((await ask({ productId: 'hidden' })).status, 404);
  assert.equal((await ask({ productId: undefined })).status, 400);
  assert.equal((await ask({ enquiryType: 'bulk_procurement', productId: undefined })).status, 400, 'other requests need a phone number');
  assert.equal((await ask({ product: { id: 'x' } })).status, 400);
  const [alert] = await until(() => mail.to(staff).length && mail.to(staff), 'the enquiry email');
  assert.match(alert.text, /Test board \(BOARD\)/); assert(!alert.html.includes('<script>') && !alert.html.includes('<b>'));

  await db.collection('products').updateOne({ _id: 'board' }, { $set: { name: 'Renamed' } });
  const { data } = await owner('/admin/enquiries?type=product_question&q=BOARD');
  assert.equal(data.total, 1);
  assert.deepEqual(data.enquiries[0].product, { id: 'board', name: 'Test board', sku: 'BOARD', priceMinor: 12000, imageUrl: '/brand/a.webp' });
  assert.equal((await owner('/admin/overview')).data.enquiries.new, 1);
  assert.equal((await owner('/admin/enquiries/' + sent.data.id, 'PATCH', { status: 'Under Review', note: 'Called back' })).status, 204);
  const [row] = (await owner('/admin/enquiries?status=open')).data.enquiries;
  assert.deepEqual([row.status, row.note], ['Under Review', 'Called back']);

  const buyer = await shop.customer('buyer');
  assert.equal((await buyer('/enquiries', 'POST', { requestId: randomUUID(), customerName: 'Buyer', email: buyer.email, enquiryType: 'product_question', productId: 'board', message: 'Mine' })).status, 201);
  const mine = (await buyer('/enquiries/mine')).data.enquiries;
  assert.equal(mine.length, 1); for (const key of ['note', 'updatedBy', 'mail', 'hasAccount']) assert(!(key in mine[0]), key);
});

test('hostile text cannot change an email', () => {
  const safe = compose('Line\r\nBcc: x@example.test', '<img src=x>', ['a & b', { facts: [['<i>', '"q"']] }], { label: 'Go', url: 'https://shop.example.test/?a=1&b=2' });
  assert(!/[\r\n]/.test(safe.subject)); assert(!safe.html.includes('<img')); assert(safe.html.includes('a &amp; b'));
});
