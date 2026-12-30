import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { readEnvironment } from '../dist/config/env.js';
import { createRazorpayService } from '../dist/payments/razorpay.js';

const secret = () => randomBytes(32).toString('hex');
const base = { NODE_ENV:'test', SESSION_SECRET:secret(), FRONTEND_ORIGINS:'http://localhost:5173',
  MONGODB_URI:'mongodb://127.0.0.1/shop' };
const keys = { RAZORPAY_KEY_ID:'rzp_test_' + secret(), RAZORPAY_MODE:'test',
  RAZORPAY_KEY_SECRET:secret(), RAZORPAY_WEBHOOK_SECRET:secret() };
const env = readEnvironment({ ...base, ...keys });
const sign = (key, data) => createHmac('sha256', key).update(data).digest('hex');
const id = randomUUID();
const row = { _id:id, totalMinor:12345, currency:'INR' };
const provider = { receipt:id, amount:12345, currency:'INR', id:'order_ABC123' };
function service(create = () => provider, findOne = () => row) {
  return createRazorpayService(env, { collection(name) {
    assert.equal(name,'orders');
    return { findOne };
  } }, () => ({ orders:{ create } }));
}

test('missing group disables the SDK; partial, live and malformed configuration fails without revealing values', () => {
  assert.equal(createRazorpayService(readEnvironment(base), {}, () => assert.fail()), null);
  for (const key of Object.keys(keys)) {
    const source = { ...base, ...keys };
    delete source[key];
    assert.throws(() => readEnvironment(source), { message:'Invalid server environment: ' + key });
  }
  for (const [key,value] of Object.entries({ RAZORPAY_KEY_ID:'rzp_live_123', RAZORPAY_MODE:'other',
    RAZORPAY_KEY_SECRET:' ', RAZORPAY_WEBHOOK_SECRET:keys.RAZORPAY_KEY_SECRET })) {
    assert.throws(() => readEnvironment({ ...base, ...keys, [key]:value }), { message:'Invalid server environment: ' + key });
  }
});

test('live keys need live mode in production, and never mix with test keys', () => {
  const live = { ...base, ...keys, RAZORPAY_MODE:'live', RAZORPAY_KEY_ID:'rzp_live_abc' };
  const production = { NODE_ENV:'production', FRONTEND_ORIGINS:'https://shop.example.test',
    MONGODB_URI:'mongodb://127.0.0.1/shop?directConnection=true' };
  assert.equal(readEnvironment({ ...live, ...production }).RAZORPAY_MODE, 'live');
  assert.throws(() => readEnvironment(live), { message:'Invalid server environment: RAZORPAY_MODE' });
  assert.throws(() => readEnvironment({ ...live, ...production, RAZORPAY_KEY_ID:keys.RAZORPAY_KEY_ID }), { message:'Invalid server environment: RAZORPAY_KEY_ID' });
  assert.throws(() => readEnvironment({ ...live, ...production, RAZORPAY_MODE:'test' }), { message:'Invalid server environment: RAZORPAY_KEY_ID' });
});

test('creates a provider order only from an owner-scoped pending order with an unexpired hold', async () => {
  const api = service(request => {
    assert.deepEqual(request, { receipt:id, amount:row.totalMinor, currency:'INR' });
    return provider;
  }, filter => {
    assert.deepEqual(filter, { _id:id, customerId:'buyer', paymentMethod:'online', paymentStatus:'pending',
      status:'awaiting_payment', 'reservation.state':'active', $expr:{ $gt:['$reservation.expiresAt','$$NOW'] } });
    return row;
  });
  assert.deepEqual(await api.createProviderOrder(id,'buyer'), {
    shopOrderId:id, providerOrderId:provider.id, amountMinor:row.totalMinor, currency:'INR',
  });
  for (const invalid of [null, { ...row, totalMinor:0 }, { ...row, currency:'USD' }]) {
    await assert.rejects(service(() => assert.fail(), () => invalid).createProviderOrder(id,'buyer'), /ineligible/);
  }
  await assert.rejects(service(() => ({ ...provider, amount:1 })).createProviderOrder(id,'buyer'), /reconciled/);
  await assert.rejects(service(() => { throw Error(keys.RAZORPAY_KEY_SECRET); }).createProviderOrder(id,'buyer'),
    { message:'Razorpay order creation outcome unknown' });
});

test('checkout signature uses the stored provider order ID and the API secret', () => {
  const api = service();
  const signature = sign(keys.RAZORPAY_KEY_SECRET, 'order_ABC123|pay_DEF');
  assert.equal(api.verifyCheckoutSignature(provider.id,'pay_DEF',signature),true);
  assert.equal(api.verifyCheckoutSignature('order_Other','pay_DEF',signature),false);
  assert.equal(api.verifyCheckoutSignature(provider.id,'pay_Other',signature),false);
  assert.equal(api.verifyCheckoutSignature(provider.id,'pay_DEF','invalid'),false);
});

test('authenticates exact webhook bytes before handing allowlisted data to the atomic inbox', async () => {
  const api = service(), seen = new Map();
  const inbox = { async recordOnce(event) {
    if (seen.has(event.eventId)) return 'duplicate';
    seen.set(event.eventId,event);
    return 'recorded';
  } };
  for (const status of ['authorized','failed','captured']) {
    const raw = Buffer.from(JSON.stringify({ event:'payment.' + status, created_at:12345, payload:{
      payment:{ entity:{ id:'pay_DEF', order_id:provider.id, amount:row.totalMinor, currency:'INR', status,
        email:'ignored@example.test' } },
    } }, null, 2));
    const signature = sign(keys.RAZORPAY_WEBHOOK_SECRET,raw);
    assert.equal(api.verifyWebhookSignature(raw,signature),true);
    assert.equal(api.verifyWebhookSignature(raw,sign(keys.RAZORPAY_KEY_SECRET,raw)),false);
    await assert.rejects(api.receiveWebhook(Buffer.concat([raw,Buffer.from(' ')]),signature,status,inbox), /signature/);
    await assert.rejects(api.receiveWebhook(raw,signature,'',inbox), /event ID/);
    assert.equal(seen.has(status),false);
    assert.deepEqual(await Promise.all([api.receiveWebhook(raw,signature,status,inbox),
      api.receiveWebhook(raw,signature,status,inbox)]), ['recorded','duplicate']);
    assert.deepEqual(seen.get(status), { eventId:status, providerOrderId:provider.id, providerPaymentId:'pay_DEF',
      status, amountMinor:row.totalMinor, currency:'INR', occurredAtSeconds:12345 });
  }
  const unsupported=Buffer.from(JSON.stringify({event:'order.paid',created_at:12345,payload:{}}));
  await assert.rejects(api.receiveWebhook(unsupported,sign(keys.RAZORPAY_WEBHOOK_SECRET,unsupported),'unsupported',inbox), /Unsupported/);
  assert.equal(seen.has('unsupported'),false);
});
