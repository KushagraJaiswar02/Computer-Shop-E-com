import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../dist/app.js';
import { registerCustomer } from '../dist/auth/service.js';
import { provisionFirstAdmin } from '../dist/auth/provisionAdmin.js';

export const password = randomBytes(12).toString('hex');
export const address = { fullName: 'Asha Rao', street: '1 MG Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001', phone: '9123456789' };

/** Collects emails in place of a provider. */
export function mailbox() {
  const sent = [];
  return { sent, fail: null, async send(message) { if (this.fail) throw this.fail; sent.push(message); },
    to: email => sent.filter(message => message.to === email), clear() { sent.length = 0; } };
}
export async function until(check, what = 'condition', ms = 5000) {
  const end = Date.now() + ms;
  for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) throw new Error('Timed out waiting for ' + what); await new Promise(r => setTimeout(r, 25)); }
}

export async function startShop(t, env, connection, { gateway, mail = null } = {}) {
  const app = await createApp({ ...env, TRUST_PROXY: '127.0.0.1' }, connection, gateway, mail);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  let nextAddress = 1;
  function client(ip = '192.0.2.' + nextAddress++) {
    let cookie = '', csrf = '';
    const request = async (path, method = 'GET', body, extra = {}) => {
      const response = await fetch(base + path, { method, headers: { Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': ip, Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json', ...extra },
      body: body === undefined ? undefined : JSON.stringify(body) });
      const session = response.headers.getSetCookie().find(value => value.includes('compshop.sid='));
      if (session) cookie = session.split(';')[0];
      const text = await response.text();
      const data = text ? JSON.parse(text) : null;
      if (data?.csrfToken) csrf = data.csrfToken;
      return { status: response.status, data, retryAfter: response.headers.get('retry-after') };
    };
    request.start = () => request('/auth/csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1' });
    request.login = async (email, secret = password) => { await request.start(); return request('/auth/login', 'POST', { email, password: secret }); };
    return request;
  }
  const db = connection.db;
  return { app, client, db,
    async customer(name, { verified = true, ip } = {}) {
      const email = name + '@example.test', user = await registerCustomer({ name: name + ' tester', email, password });
      if (verified) await db.collection('users').updateOne({ email }, { $set: { emailVerified: true } });
      const request = client(ip);
      const signedIn = await request.login(email);
      if (signedIn.status !== 200) throw new Error('login failed ' + signedIn.status);
      return Object.assign(request, { id: user.id, email });
    },
    async admin() {
      const { id } = await provisionFirstAdmin(connection, { name: 'Shop Owner', email: 'owner@example.test', password });
      const request = client(); await request.login('owner@example.test');
      return Object.assign(request, { id, email: 'owner@example.test' });
    },
    product: (id, stock = 5, extra = {}) => db.collection('products').insertOne({ _id: id, sku: id.toUpperCase(), name: 'Test ' + id, brandId: 'maker', brandName: 'Maker',
      categoryId: 'boards', images: [], attributes: [], shortDescription: '', stock, reserved: 0, published: true, archived: false, priceMinor: 12000,
      originalPriceMinor: null, discountPercent: 0, isFeatured: false, createdAt: new Date(), updatedAt: new Date(), ...extra }),
    stock: async id => { const row = await db.collection('products').findOne({ _id: id }); return [row.stock, row.reserved]; },
  };
}
export async function addToCart(request, productId, quantity = 1) {
  const { data } = await request('/cart');
  return request('/cart/items', 'POST', { productId, quantity, expectedRevision: data.revision });
}
export async function checkout(request, extra = {}) {
  const { data } = await request('/checkout/preview');
  const body = { checkoutRequestId: crypto.randomUUID(), quoteFingerprint: data.quoteFingerprint, paymentMethod: 'online', shippingAddress: address, ...extra };
  return { ...await request('/checkout', 'POST', body), body };
}
/** A Razorpay stand-in. Payments added to `payments` are what the provider would report. */
export function fakeGateway() {
  let n = 0; const orders = new Map(), payments = new Map(), refunds = new Map();
  const connect = () => ({
    orders: { create: async request => { const row = { ...request, id: 'order_' + ++n }; orders.set(request.receipt, row); return row; },
      all: async ({ receipt }) => ({ items: orders.has(receipt) ? [orders.get(receipt)] : [] }), fetch: async id => [...orders.values()].find(row => row.id === id),
      fetchPayments: async id => { const items = [...payments.values()].filter(row => row.order_id === id); return { count: items.length, items }; } },
    payments: { fetch: async id => payments.get(id), fetchMultipleRefund: async id => ({ count: (refunds.get(id) ?? []).length, items: refunds.get(id) ?? [] }) },
    refunds: { fetch: async id => [...refunds.values()].flat().find(row => row.id === id) } });
  return { connect, orders, payments, refunds, pay(orderId, status = 'captured') {
    const order = orders.get(orderId), row = { id: 'pay_' + ++n, order_id: order.id, amount: order.amount, currency: 'INR', status };
    payments.set(row.id, row); return row; } };
}
export const razorpayEnv = () => ({ RAZORPAY_MODE: 'test', RAZORPAY_KEY_ID: 'rzp_test_fixture', RAZORPAY_KEY_SECRET: randomBytes(16).toString('hex'), RAZORPAY_WEBHOOK_SECRET: randomBytes(16).toString('hex') });
