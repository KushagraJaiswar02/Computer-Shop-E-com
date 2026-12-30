import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { liveDatabase,liveOptions } from './live-database.mjs';
import { createApp } from '../dist/app.js';
import { provisionFirstAdmin } from '../dist/auth/provisionAdmin.js';
import { registerCustomer } from '../dist/auth/service.js';
import { Orders } from '../dist/orders/service.js';
import { Carts } from '../dist/cart/service.js';

test('admin payment and refund views use bounded, authorized database reads',liveOptions,async t=>{
  const {env,connection}=await liveDatabase(t), db=connection.db;
  const password=randomBytes(24).toString('hex');
  await provisionFirstAdmin(connection,{name:'Test Admin',email:'admin@example.test',password});
  const customer=await registerCustomer({name:'Test Customer',email:'buyer@example.test',password});
  const app=await createApp({...env,TRUST_PROXY:'127.0.0.1'},connection);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port+'/api';
  function client(){let cookie='',csrf='';return async(path,method='GET',body,extra={})=>{
    const response=await fetch(base+path,{method,headers:{Origin:env.FRONTEND_ORIGINS[0],'X-Forwarded-Proto':'https',Cookie:cookie,
      'X-CSRF-Token':csrf,'Content-Type':'application/json',...extra},body:body===undefined?undefined:JSON.stringify(body)});
    if(response.headers.has('set-cookie'))cookie=response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
    const data=response.status===204?null:await response.json();if(data?.csrfToken)csrf=data.csrfToken;return {status:response.status,data};
  };}
  const guest=client(),buyer=client(),admin=client();
  for(const [request,email] of [[admin,'admin@example.test'],[buyer,'buyer@example.test']]){
    await request('/auth/csrf','POST',{}, {'X-CSRF-Bootstrap':'1'});
    assert.equal((await request('/auth/login','POST',{email,password})).status,200);
  }
  for(const path of ['/admin/payments','/admin/refunds','/admin/payment-exceptions']){
    assert.equal((await guest(path)).status,401);assert.equal((await buyer(path)).status,403);
    assert.equal((await admin(path)).status,200);
  }
  assert.equal((await admin('/admin/payments?limit=101')).status,400);
  assert.equal((await admin('/admin/refunds?from=2025-03-01&to=2025-01-01')).status,400);
  assert.equal((await admin('/admin/refunds','POST',{}, {'X-CSRF-Token':''})).status,403);
  assert.equal((await admin('/admin/refunds','POST',{}, {Origin:'https://wrong.example.test'})).status,403);
  const productId='payment-read-product',now=new Date();
  await db.collection('products').insertOne({_id:productId,sku:'PAY-READ',name:'Test product',categoryId:'boards',priceMinor:12000,
    stock:2,published:true,archived:false,createdAt:now,updatedAt:now});
  const carts=new Carts(db),orders=new Orders(connection);
  await carts.set(customer.id,productId,1,true);
  const quote=await orders.preview(customer.id);
  const {order}=await orders.checkout(customer.id,{checkoutRequestId:randomUUID(),quoteFingerprint:quote.quoteFingerprint,paymentMethod:'online',
    shippingAddress:{fullName:'Test Customer',street:'Test Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
  await db.collection('razorpayOrders').insertOne({_id:order.id,customerId:customer.id,provider:'razorpay-test',providerOrderId:'order_Test123',
    amountMinor:12000,currency:'INR',createdAt:now,updatedAt:now,leaseUntil:now});
  await db.collection('razorpayPayments').insertOne({_id:'pay_Test123',internalPaymentId:randomUUID(),shopOrderId:order.id,providerOrderId:'order_Test123',
    amountMinor:12000,currency:'INR',providerStatus:'captured',status:'reconciliation',createdAt:now,updatedAt:now});
  await db.collection('razorpayRefunds').insertOne({_id:order.id,paymentId:'pay_Test123',amount:12000,status:'pending',providerRefundId:'rfnd_Test123',createdAt:now,updatedAt:now,nextAttempt:now});
  await db.collection('razorpayEvents').insertOne({_id:'evt_Test123',digest:'SENSITIVE-DIGEST',status:'done',createdAt:now,updatedAt:now,tries:1,
    event:{eventId:'evt_Test123',providerOrderId:'order_Test123',providerPaymentId:'pay_Test123',status:'captured',occurredAtSeconds:123}});
  for(const q of [order.id,'order_Test123','pay_Test123']){
    const result=await admin('/admin/payments?q='+encodeURIComponent(q));assert.equal(result.status,200);assert.equal(result.data.total,1);
    assert.equal(result.data.payments[0].order.customerEmail,'buyer@example.test');
  }
  assert.equal((await admin('/admin/payments?status=failed')).data.total,0);
  assert.equal((await admin('/admin/payments?status=reconciliation&sort=amount-asc&limit=1')).data.total,1);
  assert.equal((await admin('/admin/payments?from=2000-01-01&to=2000-01-02')).data.total,0);
  const detail=await admin('/admin/payments/'+order.id);
  assert.equal((await guest('/admin/payments/'+order.id)).status,401);
  assert.equal((await buyer('/admin/payments/'+order.id)).status,403);
  assert.equal(detail.data.attempts[0]._id,'pay_Test123');assert.equal(detail.data.events[0]._id,'evt_Test123');
  assert(!JSON.stringify(detail.data).includes('SENSITIVE-DIGEST'));
  for(const q of [order.id,'pay_Test123','rfnd_Test123']) assert.equal((await admin('/admin/refunds?q='+encodeURIComponent(q))).data.total,1);
  assert.equal((await admin('/admin/refunds?status=failed')).data.total,0);
  assert.equal((await admin('/admin/refunds?status=pending&sort=amount-desc&limit=1')).data.total,1);
  const before=await db.collection('razorpayPayments').findOne({_id:'pay_Test123'});
  const exceptions=await admin('/admin/payment-exceptions?limit=1');
  assert.equal(exceptions.data.total,2);assert.equal(exceptions.data.exceptions.length,1);
  assert.deepEqual(await db.collection('razorpayPayments').findOne({_id:'pay_Test123'}),before);
  const pendingId=randomUUID(), earlier=new Date(now.getTime()-10000);
  await db.collection('razorpayOrders').insertOne({_id:pendingId,customerId:customer.id,provider:'razorpay-test',providerOrderId:'order_Pending123',
    amountMinor:15000,currency:'INR',createdAt:earlier,updatedAt:earlier,leaseUntil:earlier});
  const pending=await admin('/admin/payments?status=pending');
  assert.equal(pending.data.total,1);assert.equal(pending.data.payments[0].binding.orderId,pendingId);
  assert.equal((await admin('/admin/payments?sort=amount-desc&limit=1&page=1')).data.payments[0].binding.orderId,pendingId);
  assert.equal((await admin('/admin/payments?sort=amount-desc&limit=1&page=2')).data.payments[0].binding.orderId,order.id);
  assert.equal((await admin('/admin/payments?q=.*')).data.total,0);
  const orphanId=randomUUID();
  await db.collection('razorpayRefunds').insertOne({_id:orphanId,paymentId:'pay_Missing123',amount:500,status:'failed',createdAt:now,updatedAt:now,nextAttempt:now});
  const all=await admin('/admin/payment-exceptions?limit=20');
  assert.equal(all.data.total,4);
  assert(all.data.exceptions.find(item=>item.orderId===orphanId).issues.includes('refund_missing_payment'));
  assert(all.data.exceptions.find(item=>item.orderId===pendingId).issues.includes('missing_order'));
  // The page links to an order only when orderFound is true.
  assert.equal(all.data.exceptions.find(item=>item.orderId===pendingId).orderFound,false);
  assert.equal(all.data.exceptions.find(item=>item.orderId===orphanId).orderFound,false);
  assert(all.data.exceptions.filter(item=>item.orderId===order.id).every(item=>item.orderFound));
  const notice=(id,paymentId,orderId)=>({_id:id,digest:id,event:{providerPaymentId:paymentId,providerOrderId:orderId,status:'captured',amountMinor:900,currency:'INR'},status:'retry',tries:3,createdAt:now,updatedAt:now});
  await db.collection('razorpayEvents').insertMany([notice('evt_a','pay_Other','order_Other'),notice('evt_b','pay_Other','order_Other'),
    notice('evt_c','pay_Pending','order_Pending123')]);
  const events=(await admin('/admin/payment-exceptions?limit=20')).data.exceptions.filter(item=>item.kind==='event');
  assert.equal(events.length,2,'notifications about one payment are one exception');
  const other=events.find(item=>item.paymentId==='pay_Other');
  assert.equal(other.notices,2);assert.equal(other.orderFound,false);assert.equal('orderId' in other,false);
  assert.equal(events.find(item=>item.paymentId==='pay_Pending').orderId,pendingId,'the shop order is found through the Razorpay order');
});
