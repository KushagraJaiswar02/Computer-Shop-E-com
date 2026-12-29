import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { storeBrowser } from './store-browser.mjs';
import { provisionFirstAdmin } from '../server/dist/auth/provisionAdmin.js';
import { importStorefrontCategories } from '../server/dist/catalog/seed.js';
import { Catalog } from '../server/dist/catalog/service.js';
import { Carts } from '../server/dist/cart/service.js';
import { Orders } from '../server/dist/orders/service.js';

test('admin manages an order through the existing state machine',async t=>{
  const {origin,ctx,connection,page,go}=await storeBrowser(t);
  await importStorefrontCategories(connection);
  const password=randomBytes(24).toString('hex');
  const admin=await provisionFirstAdmin(connection,{name:'Test Admin',email:'admin@example.test',password});
  const catalog=new Catalog(connection);
  await catalog.createProduct(admin.id,{slug:'order-browser',sku:'ORDER-BROWSER',name:'Order Test GPU',brandId:'maker',brandName:'Maker',categoryId:'graphics-cards',subcategoryId:null,series:null,priceMinor:12345,originalPriceMinor:null,shortDescription:'',description:'',images:[],attributes:[],warrantyMonths:0,isFeatured:false,allowBackorder:false});
  await catalog.adjustStock(admin.id,'order-browser',{adjustmentId:randomUUID(),delta:2,reason:'delivery'});
  await catalog.setPublication(admin.id,'order-browser',true);
  const owner=randomBytes(12).toString('hex'),carts=new Carts(connection.db),orders=new Orders(connection);
  await carts.set(owner,'order-browser',1,true);
  const quote=await orders.preview(owner);
  const {order}=await orders.checkout(owner,{checkoutRequestId:randomUUID(),quoteFingerprint:quote.quoteFingerprint,paymentMethod:'online',shippingAddress:{fullName:'Test Buyer',street:'Test Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
  // Synthetic provider confirmation for isolated testing, no Razorpay payment is created.
  await orders.acceptVerifiedPayment({orderId:order.id,reference:'synthetic-payment',currency:'INR',amountMinor:order.totalMinor});
  const csrf=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'},data:{}});
  const token=(await csrf.json()).csrfToken;
  assert.equal((await ctx.request.post(origin+'/api/auth/login',{headers:{Origin:origin,'X-CSRF-Token':token},data:{email:'admin@example.test',password}})).status(),200);
  await go('/admin/orders');
  await page.getByLabel('Search orders').fill(order.id);
  const row=page.getByRole('row').filter({hasText:'Order Test GPU'});
  await row.getByText('ORDER-BROWSER · × 1').waitFor();
  await row.getByRole('img',{name:'Order Test GPU: image unavailable'}).waitFor();
  await row.getByRole('button',{name:'Copy '+order.id}).waitFor();
  await page.getByRole('button',{name:'View order'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByText(/Order Test GPU/).waitFor();
  await dialog.getByText(/ORDER-BROWSER/).waitFor();
  const advance=async status=>{
    await dialog.getByLabel('Next order status').selectOption(status);
    await dialog.getByRole('button',{name:'Update status to '+status}).click();
  };
  await advance('processing');
  await advance('shipped');
  await advance('delivered');
  await dialog.getByText('Order marked delivered.').waitFor();
  const history=await connection.db.collection('orderHistory').find({orderId:order.id}).toArray();
  assert.deepEqual(history.map(e=>e.action).sort(),['created','delivered','processing','shipped','verified_payment']);
  assert.equal((await connection.db.collection('orders').findOne({_id:order.id})).status,'delivered');

  await carts.set(owner,'order-browser',1,true);
  const secondQuote=await orders.preview(owner);
  const {order:pending}=await orders.checkout(owner,{checkoutRequestId:randomUUID(),quoteFingerprint:secondQuote.quoteFingerprint,
    paymentMethod:'online',shippingAddress:order.shippingAddress});
  await go('/admin/orders?order='+pending.id);
  await dialog.getByRole('button',{name:'Cancel order'}).click();
  await dialog.getByLabel('Cancellation reason').fill('Test cancellation before payment');
  page.once('dialog',confirmation=>confirmation.accept());
  await dialog.getByRole('button',{name:'Confirm cancellation'}).click();
  await dialog.getByText('Order cancelled. Check the refund status below for paid orders.',{exact:true}).waitFor();
  assert.equal((await connection.db.collection('orders').findOne({_id:pending.id})).status,'cancelled');
});
