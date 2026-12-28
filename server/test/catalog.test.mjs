import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import argon2 from 'argon2';
import { Collection } from 'mongodb';
import { createApp } from '../dist/app.js';
import { User } from '../dist/models/User.js';
import { importStorefrontCategories } from '../dist/catalog/seed.js';
import { Carts } from '../dist/cart/service.js';
import { Orders } from '../dist/orders/service.js';
import { liveDatabase, liveOptions } from './live-database.mjs';

test('catalogue and inventory HTTP contracts', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t);
  const app = await createApp({ ...env, TRUST_PROXY: '127.0.0.1' }, connection);
  const http = app.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(() => new Promise(resolve => http.close(resolve)));
  const base = 'http://127.0.0.1:' + http.address().port + '/api';
  function client() {
    let cookie = '', csrf = '';
    return async (path, method = 'GET', body, extra) => {
      const response = await fetch(base + path, { method, headers: {
        Origin: env.FRONTEND_ORIGINS[0], 'X-Forwarded-Proto': 'https', Cookie: cookie, 'X-CSRF-Token': csrf,
        'Content-Type': 'application/json', ...extra,
      }, body: JSON.stringify(body) });
      if (response.headers.has('set-cookie')) cookie = response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
      const data = response.status === 204 ? null : await response.json();
      if (data?.csrfToken) csrf = data.csrfToken;
      return { status: response.status, data };
    };
  }
  const admin = client(), customer = client(), guest = client();
  const password = randomBytes(24).toString('hex');
  const passwordHash = await argon2.hash(password, { parallelism: 1 });
  for (const [role, request] of [['admin',admin],['customer',customer]]) {
    const email = role + '@example.test';
    await User.create({ name: role, email, passwordHash, role });
    assert.equal((await request('/auth/csrf','POST',{}, { 'X-CSRF-Bootstrap':'1' })).status,200);
    assert.equal((await request('/auth/login','POST',{ email, password })).status,200);
  }
  const root = '/admin/products';
  const product = { slug:'studio-gpu', name:'Studio GPU', sku:'test-gpu', brandId:'maker', brandName:'Maker',
    categoryId:'graphics-cards', subcategoryId:'nvidia-geforce', priceMinor:12345, originalPriceMinor:20000,
    images:['/images/gpu.webp'], attributes:[{ name:'Memory', value:'16 GB' }] };
  const stock = (delta, adjustmentId = randomUUID()) => ({ delta, adjustmentId, reason:'delivery' });

  await t.test('existing taxonomy migrates once with stable parent and child identifiers', async () => {
    assert.equal(await importStorefrontCategories(connection), 31);
    assert.equal(await importStorefrontCategories(connection), 0);
    const { categories } = (await guest('/categories')).data;
    assert.equal(categories.length,8);
    assert.equal(categories[0].slug,'laptops');
    assert(categories.find(c => c.id === 'peripherals').subcategories.some(s => s.id === 'power-supplies'));
    const { category } = (await guest('/categories/nvidia-geforce')).data;
    assert.equal(category.parentId, 'graphics-cards');
    assert(!('_id' in category) && !('revision' in category));
  });

  await t.test('all admin writes require live admin role, trusted origin and CSRF', async () => {
    assert.equal((await guest('/admin/orders')).status,401);
    assert.equal((await customer('/admin/orders')).status,403);
    assert.equal((await admin('/admin/orders')).status,200);
    const orderAction='/admin/orders/00000000-0000-4000-8000-000000000000/cancel';
    assert.equal((await guest(orderAction,'POST',{reason:'test'})).status,401);
    assert.equal((await customer(orderAction,'POST',{reason:'test'})).status,403);
    assert.equal((await admin(orderAction,'POST',{reason:'test'},{'X-CSRF-Token':''})).status,403);
    assert.equal((await admin(orderAction,'POST',{reason:'test'},{Origin:'https://wrong.example.test'})).status,403);
    assert.equal((await admin('/admin/orders?from=2024-02-30')).status,400);
    assert.equal((await admin('/admin/orders?from=2025-02-01&to=2025-01-01')).status,400);
    for (const [path, method] of [[root,'POST'],[root+'/studio-gpu','PATCH'],[root+'/studio-gpu','DELETE'],
      [root+'/studio-gpu/publication','PATCH'],[root+'/studio-gpu/stock','POST'],['/admin/categories','POST'],
      ['/admin/categories/laptops','PATCH'],['/admin/categories/laptops','DELETE']]) {
      assert.equal((await customer(path,method,{})).status,403);
      assert.equal((await guest(path,method,{})).status,401);
    }
    assert.equal((await admin(root,'POST',product,{ 'X-CSRF-Token':'' })).status,403);
    assert.equal((await admin(root,'POST',product,{ Origin:'https://wrong.example.test' })).status,403);
    await User.updateOne({ role:'admin' },{ role:'customer' });
    assert.equal((await admin(root)).status,403);
    await User.updateOne({ email:'admin@example.test' },{ role:'admin' });
  });

  await t.test('strict product validation, references, unique identity and hidden drafts', async () => {
    for (const patch of [{ stock:1 }, { published:true }, { actorId:'someone' }, { priceMinor:1.5 }, { priceMinor:-1 },
      { categoryId:{ $ne:null } }, { subcategoryId:'gaming-laptops' }, { categoryId:'missing' }, { images:['//bad.example/image'] }]) {
      assert.equal((await admin(root,'POST',{ ...product,...patch })).status,400);
    }
    assert.equal((await admin(root,'POST',product)).status,201);
    assert.equal((await admin(root,'POST',product)).status,409);
    assert.equal((await admin(root,'POST',{ ...product,slug:'other',sku:'TEST-GPU' })).status,409);
    assert.equal((await guest('/products/studio-gpu')).status,404);
    assert.equal((await guest('/products')).data.total,0);
    assert.equal((await admin(root+'/studio-gpu')).data.product.published,false);
    assert.equal((await admin(root+'/studio-gpu','PATCH',{ stock:8 })).status,400);
    assert.equal((await admin(root+'/studio-gpu','PATCH',{ originalPriceMinor:1 })).status,400);
    assert.equal((await admin(root+'/studio-gpu','PATCH',{ name:'Creator GPU' })).status,204);
    const current = (await admin(root+'/studio-gpu')).data.product;
    assert.equal(current.reserved,0);
    assert.equal((await admin(root+'/studio-gpu','PATCH',{name:'Changed',expectedUpdatedAt:'2000-01-01T00:00:00.000Z'})).status,409);
    assert.equal((await admin(root+'/studio-gpu')).data.product.name,'Creator GPU');
    assert.equal((await admin(root+'?publication=draft&q=creator&stock=out')).data.total,1);
    assert.equal((await admin(root+'?publication=published')).data.total,0);
  });

  await t.test('public results honor storefront filters, integer prices, sorting and bounded pages', async () => {
    const card = { ...product, slug:'basic-gpu',sku:'basic',name:'Basic Card',priceMinor:999,originalPriceMinor:null };
    await admin(root,'POST',card);
    for (const key of [card.slug,product.slug]) assert.equal((await admin(root+'/'+key+'/publication','PATCH',{ published:true })).status,204);
    const { product: dto } = (await guest('/products/studio-gpu')).data;
    assert.equal(dto.priceMinor,12345);
    assert.equal(dto.categoryName,'Graphics Cards (GPUs)');
    assert.equal(dto.stockStatus,'out_of_stock');
    for (const key of ['published','archived','updatedAt','_id','allowBackorder']) assert(!(key in dto));
    const listing = await guest('/products?category=graphics-cards&subcategory=nvidia-geforce&brand=maker&sort=price-asc&limit=1');
    assert.equal(listing.data.total,2);
    assert.equal(listing.data.products[0].slug,'basic-gpu');
    assert.equal((await guest('/products?sort=price-asc&limit=1&page=2')).data.products[0].slug,'studio-gpu');
    assert.equal((await guest('/products?q=creator&minPrice=123.45&maxPrice=123.45&deal=true')).data.total,1);
    assert.equal((await guest('/products?q=16%20GB')).data.total,2);
    assert.equal((await guest('/products?q=.*')).data.total,0);
    assert.equal((await guest('/products?category=laptops')).data.total,0);
    for (const query of ['limit=101','page=0','category%5B%24ne%5D=x','published=true','minPrice=2&maxPrice=1']) {
      assert.equal((await guest('/products?'+query)).status,400);
    }
    await admin(root+'/basic-gpu/publication','PATCH',{ published:false });
    assert.equal((await guest('/products/basic-gpu')).status,404);
    assert.equal((await admin(root+'?publication=published&limit=1')).data.total,1);
    assert.equal((await admin(root+'?publication=draft&limit=1')).data.total,1);
  });

  await t.test('stock changes serialize, retry safely, respect bounds and audit atomically', async t => {
    const path = root+'/studio-gpu/stock';
    const delivery = stock(1);
    assert.equal((await admin(path,'POST',delivery)).data.stock,1);
    assert.equal((await admin(path,'POST',delivery)).data.stock,1);
    const historyPath = root+'/studio-gpu/stock/history';
    assert.equal((await guest(historyPath)).status,401);
    assert.equal((await customer(historyPath)).status,403);
    const history = (await admin(historyPath)).data;
    assert.equal(history.total,1);
    assert.deepEqual([history.events[0].previousAvailable,history.events[0].newAvailable,history.events[0].previousReserved,history.events[0].newReserved],[0,1,0,0]);
    assert.equal(history.events[0].actorRole,'admin');
    assert.equal(history.events[0].sku,'TEST-GPU');
    assert.equal((await admin(path,'POST',{adjustmentId:randomUUID(),delta:1})).status,400);
    assert.equal((await admin(path,'POST',{ ...delivery,delta:2 })).status,409);
    const results = await Promise.all([admin(path,'POST',stock(-1)),admin(path,'POST',stock(-1))]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    assert.equal((await admin(path,'POST',stock(1000001))).status,400);
    const pair = stock(2);
    const replay = await Promise.all([admin(path,'POST',pair),admin(path,'POST',pair)]);
    assert(replay.every(r => r.status===200 && r.data.stock===2));
    assert.equal((await admin(root+'?stock=low&sort=stock-asc&limit=1')).data.products[0].stock,2);
    assert.equal((await admin(root+'?stock=out&sort=stock-desc&limit=1')).data.products[0].stock,0);
    assert.equal((await admin(root+'?stock=attention&limit=1&page=2')).data.products.length,1);
    const historyPage=(await admin(root+'/studio-gpu/stock/history?limit=1&page=2')).data;
    assert.equal(historyPage.events.length,1);
    assert.equal(historyPage.total,3);
    assert.equal((await guest('/products?inStock=true')).data.total,1);
    const events = connection.db.collection('catalogAudit');
    assert.equal(await events.countDocuments({ action:'stock.adjust', target:'studio-gpu' }),3);
    const original = Collection.prototype.insertOne;
    t.mock.method(Collection.prototype,'insertOne',function(...args) {
      if (this.collectionName==='catalogAudit') throw new Error('Injected audit write failure');
      return original.apply(this,args);
    });
    assert.equal((await admin(path,'POST',stock(-1))).status,500);
    assert.equal((await guest('/products/studio-gpu')).data.product.stock,2);
  });

  await t.test('admin order search, filters, history and cancellation use stored accounts', async () => {
    const owner=(await User.findOne({email:'customer@example.test'})).id;
    const carts=new Carts(connection.db), orders=new Orders(connection);
    await carts.set(owner,'studio-gpu',1,true);
    const preview=await orders.preview(owner);
    const {order}=await orders.checkout(owner,{checkoutRequestId:randomUUID(),quoteFingerprint:preview.quoteFingerprint,paymentMethod:'online',
      shippingAddress:{fullName:'Example Buyer',street:'Test Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
    const found=await admin('/admin/orders?q=customer%40example.test&status=awaiting_payment&paymentStatus=pending&sort=total-asc&limit=1');
    assert.equal(found.status,200);assert.equal(found.data.total,1);assert.equal(found.data.orders[0].id,order.id);
    assert.equal(found.data.orders[0].customerEmail,'customer@example.test');
    assert.equal((await admin('/admin/orders?q=Example%20Buyer')).data.total,1);
    const details=await admin('/admin/orders/'+order.id);
    assert.equal(details.data.order.items[0].sku,'TEST-GPU');
    assert.equal(details.data.customer.email,'customer@example.test');
    assert.equal((await admin('/admin/orders/'+order.id+'/cancel','POST',{reason:'Requested by customer'})).data.order.status,'cancelled');
    assert.equal((await admin('/admin/orders/'+order.id+'/cancel','POST',{reason:'Requested by customer'})).status,200);
    const history=await admin('/admin/orders/'+order.id+'/history?page=1&limit=1');
    assert.equal(history.data.total,2);assert.equal(history.data.history.length,1);
    assert.equal((await admin('/admin/orders/'+order.id+'/status','PATCH',{action:'processing'})).status,409);
  });

  await t.test('archiving preserves referenced products and prevents category deletion', async () => {
    assert.equal((await admin(root+'/studio-gpu','DELETE')).status,204);
    assert.equal((await guest('/products/studio-gpu')).status,404);
    assert.equal((await admin(root+'/studio-gpu')).data.product.archived,true);
    assert.equal((await admin(root+'?publication=archived')).data.total,1);
    assert.equal((await admin(root+'/studio-gpu/stock','POST',stock(1))).status,404);
    assert.equal((await admin('/admin/categories/nvidia-geforce','DELETE')).status,409);
    assert.equal((await admin('/admin/categories/laptops','DELETE')).status,409);
  });

  await t.test('category management rejects deeper nesting and concurrent deletion cannot orphan a product', async () => {
    const path='/admin/categories';
    assert.equal((await admin(path,'POST',{ name:'Fixture',slug:'fixture' })).status,201);
    assert.equal((await admin(path,'POST',{ name:'Child',slug:'fixture-child',parentId:'fixture' })).status,201);
    assert.equal((await admin(path,'POST',{ name:'Nested',slug:'nested',parentId:'fixture-child' })).status,400);
    assert.equal((await admin(path+'/fixture-child','PATCH',{ name:'Updated',order:4 })).data.category.name,'Updated');
    assert.equal((await admin(path+'/fixture-child','DELETE')).status,204);
    const [del,create] = await Promise.all([admin(path+'/fixture','DELETE'),admin(root,'POST',{
      ...product,slug:'fixture-product',sku:'fixture',categoryId:'fixture',subcategoryId:null })]);
    assert((del.status===204 && create.status===400) || (del.status===409 && create.status===201));
  });
});
