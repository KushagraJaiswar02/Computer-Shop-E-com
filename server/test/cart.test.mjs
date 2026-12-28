import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import argon2 from 'argon2';
import { Collection } from 'mongodb';
import { createApp } from '../dist/app.js';
import { User } from '../dist/models/User.js';
import { liveDatabase, liveOptions } from './live-database.mjs';

test('persistent cart HTTP contracts', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t);
  const app = await createApp({ ...env, TRUST_PROXY: '127.0.0.1' }, connection);
  const http = app.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(() => new Promise(resolve => http.close(resolve)));
  const base = 'http://127.0.0.1:' + http.address().port + '/api';
  function client() {
    let cookie = '', csrf = '', revision = 0;
    return async (path, method = 'GET', body, extra) => {
      if (path.startsWith('/cart') && method !== 'GET') body = {...body, expectedRevision: body?.expectedRevision ?? revision};
      const response = await fetch(base + path, { method, headers: {
        Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https', Cookie: cookie, 'X-CSRF-Token': csrf,
        'Content-Type': 'application/json', ...extra,
      }, body: JSON.stringify(body) });
      if (response.headers.has('set-cookie')) cookie = response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
      const data = response.status === 204 ? null : await response.json();
      if (data?.csrfToken) csrf = data.csrfToken;
      if (path === '/cart' || path.startsWith('/cart/items')) if (Number.isSafeInteger(data?.revision)) revision = data.revision;
      return { status: response.status, data };
    };
  }

  const guest = client(), alice = client(), bob = client();
  const password = randomBytes(24).toString('hex');
  const passwordHash = await argon2.hash(password, { parallelism: 1 });
  for (const [name, request] of [['Alice',alice], ['Bob',bob]]) {
    const email = name.toLowerCase() + '@example.test';
    await User.create({ name, email, passwordHash, role: 'customer' });
    await request('/auth/csrf','POST',{}, { 'X-CSRF-Bootstrap':'1' });
    assert.equal((await request('/auth/login','POST',{ email, password })).status,200);
  }
  const products = connection.db.collection('products');
  const row = { _id: 'board', sku: 'BOARD', name:'Board', stock:20, categoryId:'boards', brandId:'maker', brandName:'Maker',
    priceMinor:12345, originalPriceMinor:15000, published:true, archived:false, discountPercent:17, shortDescription:'',
    description:'', images:[], attributes:[], warrantyMonths:0, isFeatured:false, createdAt:new Date(), updatedAt:new Date() };
  await products.insertOne(row);
  const items = '/cart/items', line = items+'/board', body = { productId:'board',quantity:1 };
  await t.test('session, owner, origin, CSRF and strict quantity inputs', async () => {
    for (const [path,method,payload] of [['/cart','GET'],[items,'POST',body],[line,'PATCH',{quantity:2}],[line,'DELETE'],['/cart','DELETE']]) {
      assert.equal((await guest(path,method,payload)).status,401);
      if (method !== 'GET') {
        assert.equal((await alice(path,method,payload,{'X-CSRF-Token':''})).status,403);
        assert.equal((await alice(path,method,payload,{Origin:'https://other.example'})).status,403);
      }
    }
    for (const extra of [{userId:'someone'}, {priceMinor:1}, {quantity:0}, {quantity:100}, {quantity:1.2}, {quantity:'2'}])
      assert.equal((await alice(items,'POST',{...body,...extra})).status,400);
    assert.equal((await alice(items,'POST',{...body,quantity:21})).status,409);
  });
  await t.test('concurrent additions and updates serialize without duplicate rows or stock reservations', async () => {
    const additions = await Promise.all(Array.from({length:8}, () => alice(items,'POST',body)));
    assert.equal(additions.filter(r => r.status === 200).length,1);
    assert.equal(additions.filter(r => r.status === 409).length,7);
    const {data} = await alice('/cart');
    assert.equal(data.items.length,1);
    assert.equal(data.items[0].quantity,1);
    assert.equal(data.subtotalMinor,12345);
    assert.equal(data.savingsMinor,15000-12345);
    const updates = await Promise.all([2,3,4].map(quantity => alice(line,'PATCH',{quantity})));
    assert.equal(updates.filter(r => r.status === 200).length,1);
    assert.equal(updates.filter(r => r.status === 409).length,2);
    assert([2,3,4].includes((await alice('/cart')).data.items[0].quantity));
    assert.equal((await products.findOne({_id:'board'})).stock,20);
  });
  await t.test('stale duplicate increments, absolute writes and clear cannot overwrite a newer revision',async()=>{
    const initial=(await alice('/cart')).data;
    const rev=initial.revision,oldQuantity=initial.items[0].quantity;
    const add=await alice(items,'POST',{...body,expectedRevision:rev});assert.equal(add.status,200);
    const replay=await alice(items,'POST',{...body,expectedRevision:rev});assert.equal(replay.status,409);
    const stale=await alice(line,'PATCH',{quantity:1,expectedRevision:rev});assert.equal(stale.status,409);
    const clear=await alice('/cart','DELETE',{expectedRevision:rev});assert.equal(clear.status,409);
    const fresh=(await alice('/cart')).data;assert.equal(fresh.items[0].quantity,oldQuantity+1);
    const race=await Promise.all([alice('/cart','DELETE',{expectedRevision:fresh.revision}),alice(items,'POST',{...body,expectedRevision:fresh.revision})]);
    assert.deepEqual(race.map(x=>x.status).sort(),[200,409]);
    const current=(await alice('/cart')).data;
    if(!current.items.length)assert.equal((await alice(items,'POST',body)).status,200);
  });
  await t.test('two authenticated devices reject stale changes and return a refreshable conflict',async()=>{
    const other=client();await other('/auth/csrf','POST',{}, {'X-CSRF-Bootstrap':'1'});
    assert.equal((await other('/auth/login','POST',{email:'alice@example.test',password})).status,200);
    const first=(await alice('/cart')).data, second=(await other('/cart')).data;assert.equal(first.revision,second.revision);
    assert.equal((await alice(line,'PATCH',{quantity:2})).status,200);
    const stale=await other(line,'PATCH',{quantity:3});assert.equal(stale.status,409);assert.match(stale.data.error,/Refresh/);
    const refreshed=(await other('/cart')).data;assert.equal(refreshed.items[0].quantity,2);assert.ok(refreshed.revision>second.revision);
  });
  await t.test('customers can only read, update or remove their own lines', async () => {
    assert.deepEqual((await bob('/cart')).data.items,[]);
    assert.equal((await bob(line,'PATCH',{quantity:1})).status,404);
    await bob(line,'DELETE');
    await bob('/cart','DELETE');
    assert.equal((await alice('/cart')).data.items.length,1);
  });
  await t.test('live price, shortages, publication, archive and deletion are reflected immediately', async () => {
    await products.updateOne({_id:'board'},{$set:{priceMinor:10000}});
    const result = (await alice('/cart')).data;
    assert.equal(result.items[0].priceChanged,true);
    assert.equal(result.items[0].observedPriceMinor,12345);
    assert.equal(result.subtotalMinor,result.items[0].quantity*10000);
    await products.updateOne({_id:'board'},{$set:{stock:0}});
    assert.equal((await alice('/cart')).data.subtotalMinor,0);
    for (const flags of [{published:false,archived:false},{published:true,archived:true}]) {
      await products.updateOne({_id:'board'},{$set:{...flags,stock:20}});
      assert.equal((await alice(items,'POST',body)).status,409);
      assert.equal((await alice(line,'PATCH',{quantity:1})).status,409);
      assert.equal((await alice('/cart')).data.items[0].product,null);
    }
    await products.deleteOne({_id:'board'});
    assert.equal((await alice('/cart')).data.items[0].issue,'unavailable');
    assert.deepEqual((await alice(line,'DELETE')).data.items,[]);
    await products.insertOne(row);
    await alice(items,'POST',body);
    assert.deepEqual((await alice('/cart','DELETE')).data.items,[]);
  });
  await t.test('cart storage failure returns a generic error', async t => {
    const original = Collection.prototype.findOne;
    t.mock.method(Collection.prototype,'findOne',function (...args) {
      if (this.collectionName === 'carts') throw new Error('private storage detail');
      return original.apply(this,args);
    });
    const result = await alice('/cart');
    assert.equal(result.status,500);
    assert.deepEqual(result.data,{error:'Internal server error'});
  });
});
