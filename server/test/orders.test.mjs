import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Collection } from 'mongodb';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { createApp } from '../dist/app.js';
import { Orders } from '../dist/orders/service.js';
import { ExpiryWorker } from '../dist/orders/worker.js';
import { Carts } from '../dist/cart/service.js';
import { Catalog } from '../dist/catalog/service.js';
import { checkoutInput } from '../dist/orders/model.js';

const address = { fullName:'Test Buyer',street:'1 Main Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789' };
test('checkout inventory and order contracts',liveOptions,async t => {
  const { env,connection } = await liveDatabase(t);
  await createApp(env,connection);
  const db = connection.db, products = db.collection('products'), rows = db.collection('orders'), audit = db.collection('catalogAudit');
  const carts = new Carts(db), orders = new Orders(connection), catalog = new Catalog(connection);
  const customer = () => randomUUID().replaceAll('-','').slice(0,24);
  const alice = customer(), bob = customer();
  const product = async (stock=10) => {
    const id = randomUUID();
    await products.insertOne({_id:id,sku:id,name:'Board',categoryId:'boards',stock,published:true,archived:false,priceMinor:12345,
      createdAt:new Date(),updatedAt:new Date()});
    return id;
  };
  const input = async (owner,method='online') => ({checkoutRequestId:randomUUID(),quoteFingerprint:(await orders.preview(owner)).quoteFingerprint,
    paymentMethod:method,shippingAddress:address});
  const balances = async id => {const p=await products.findOne({_id:id});return [p.stock,p.reserved??0];};
  const due = id => rows.updateOne({_id:id},{$set:{'reservation.expiresAt':new Date(0)}});
  const newOnline = async () => {
    const owner=customer(),id=await product(2);
    await carts.set(owner,id,1,true);
    const {order}=await orders.checkout(owner,await input(owner,'online'));
    return {owner,id,order};
  };
  const verify = async order => {
    const reference=randomUUID(), providerOrderId='order_'+randomUUID().replaceAll('-',''), stored=await rows.findOne({_id:order.id}),now=new Date();
    await db.collection('razorpayOrders').insertOne({_id:order.id,customerId:stored.customerId,provider:'razorpay-test',providerOrderId,amountMinor:order.totalMinor,currency:'INR',createdAt:now,updatedAt:now,leaseUntil:now});
    await db.collection('razorpayPayments').insertOne({_id:reference,shopOrderId:order.id,providerOrderId,amountMinor:order.totalMinor,currency:'INR',providerStatus:'captured',status:'processing',createdAt:now,updatedAt:now});
    return orders.acceptVerifiedPayment({orderId:order.id,amountMinor:order.totalMinor,reference,currency:'INR'});
  };
  await t.test('admin filtering, fulfilment history and cancellation use authoritative orders',async()=>{
    const {owner,id,order}=await newOnline();
    const query={page:1,limit:1,sort:'date-desc',q:order.id};
    assert.equal((await orders.adminList(query)).orders[0].id,order.id);
    assert.equal((await orders.adminList({...query,status:'delivered'})).total,0);
    assert.equal((await orders.adminList({...query,paymentStatus:'pending'})).total,1);
    assert.equal((await orders.adminList({...query,from:'2000-01-01',to:'2000-01-02'})).total,0);
    assert.equal((await orders.adminList({...query,q:'.*'})).total,0);
    const cancelled=await orders.adminCancel(order.id,'staff-1','Customer requested cancellation');
    assert.equal(cancelled.status,'cancelled');
    await orders.adminCancel(order.id,'staff-1','Customer requested cancellation');
    assert.deepEqual(await balances(id),[2,0]);
    const details=await orders.adminDetails(order.id);
    assert.equal(details.customer.id,owner);
    assert.deepEqual(details.history.map(event=>event.action).sort(),['cancelled','created']);
    assert.equal(details.history.find(event=>event.action==='cancelled').actorId,'staff-1');
    await assert.rejects(orders.fulfil(order.id,'processing','staff-1'),{status:409});
  });
  await t.test('online is the only accepted checkout method',async()=>{
    const valid={checkoutRequestId:randomUUID(),quoteFingerprint:'0'.repeat(64),paymentMethod:'online',shippingAddress:address};
    assert.equal(checkoutInput.safeParse(valid).success,true);
    for(const paymentMethod of ['cod',undefined,'offline']){
      const candidate={...valid};
      if(paymentMethod===undefined)delete candidate.paymentMethod;else candidate.paymentMethod=paymentMethod;
      assert.equal(checkoutInput.safeParse(candidate).success,false);
    }
  });
  await t.test('historical COD orders remain readable',async()=>{
    const id=randomUUID(), owner=customer(), now=new Date();
    await rows.insertOne({_id:id,customerId:owner,checkoutRequestId:randomUUID(),requestFingerprint:'legacy',cartRevision:1,
      status:'delivered',paymentMethod:'cod',paymentStatus:'cash_collected',cashCollectedAt:now,
      shippingAddress:address,reservation:{state:'consumed',expiresAt:null},
      items:[{productId:'legacy-board',sku:'LEGACY',name:'Legacy Board',quantity:1,unitPriceMinor:10000,lineTotalMinor:10000}],
      currency:'INR',subtotalMinor:10000,totalMinor:10000,createdAt:now,updatedAt:now,confirmedAt:now,shippedAt:now,deliveredAt:now});
    const order=await orders.detail(id,owner);
    assert.equal(order.paymentMethod,'cod');
    assert.equal(order.paymentStatus,'cash_collected');
    assert.equal(order.cashCollectedAt.toISOString(),now.toISOString());
  });
  await t.test('preview and checkout reject empty, unavailable, short, changed-price and changed-revision carts',async()=>{
    const owner=customer(),id=await product();
    assert.equal((await orders.preview(owner)).canCheckout,false);
    await assert.rejects(orders.checkout(owner,await input(owner)),{status:409});
    await carts.set(owner,id,2,true);
    const old=await input(owner);
    await products.updateOne({_id:id},{$set:{priceMinor:12500}});
    await assert.rejects(orders.checkout(owner,old),{status:409});
    assert.deepEqual((await orders.preview(owner)).changedPrices,[id]);
    const reviewed=await input(owner);
    await carts.set(owner,id,1,true);
    await assert.rejects(orders.checkout(owner,reviewed),{status:409});
    for(const fields of [{stock:1},{stock:10,published:false},{published:true,archived:true}]){
      await products.updateOne({_id:id},{$set:fields});
      assert.equal((await orders.preview(owner)).canCheckout,false);
      await assert.rejects(orders.checkout(owner,await input(owner)),{status:409});
    }
    assert.equal(await rows.countDocuments({customerId:owner}),0);
  });
  await t.test('online reservation, duplicate and lost-response retries, immutable snapshots and fulfilment guard',async()=>{
    const a=await product(), b=await product();
    await carts.set(alice,a,2,true);await carts.set(alice,b,1,true);
    const request=await input(alice);
    const pair=await Promise.all([orders.checkout(alice,request),orders.checkout(alice,request)]);
    assert.equal(pair.filter(r=>r.created).length,1);
    const {order}=pair[0],id=order.id;
    assert.deepEqual(await balances(a),[8,2]);assert.deepEqual(await balances(b),[9,1]);
    const reservationAudit=await audit.findOne({orderId:id,target:a,action:'order.reserve'});
    assert.deepEqual([reservationAudit.previousAvailable,reservationAudit.newAvailable,reservationAudit.previousReserved,reservationAudit.newReserved],[10,8,0,2]);
    assert.equal(reservationAudit.actorRole,'customer');
    assert.equal(order.totalMinor,37035);assert.ok(order.expiresAt);assert.equal(order.status,'awaiting_payment');assert.equal(order.paymentStatus,'pending');
    assert.equal((await orders.checkout(alice,request)).order.id,id);
    await assert.rejects(orders.checkout(alice,{...request,paymentMethod:'cod'}),{status:400});
    assert.equal((await db.collection('carts').findOne({_id:alice})).lines.length,0);
    await products.updateOne({_id:a},{$set:{name:'Replacement',priceMinor:9}});
    assert.equal((await orders.detail(id,alice)).items.find(i=>i.productId===a).name,'Board');
    assert.equal((await orders.detail(id,alice)).totalMinor,37035);
    await assert.rejects(orders.detail(id,bob),{status:404});
    await assert.rejects(orders.cancel(id,bob),{status:404});
    assert.equal((await orders.list(1,10,bob)).total,0);
    await assert.rejects(orders.fulfil(id,'processing','admin'),{status:409});
    const payment={orderId:id,amountMinor:order.totalMinor,reference:randomUUID(),currency:'INR'};
    const providerOrderId='order_'+randomUUID().replaceAll('-',''), now=new Date();
    await db.collection('razorpayOrders').insertOne({_id:id,customerId:alice,provider:'razorpay-test',providerOrderId,amountMinor:order.totalMinor,currency:'INR',createdAt:now,updatedAt:now,leaseUntil:now});
    await db.collection('razorpayPayments').insertOne({_id:payment.reference,shopOrderId:id,providerOrderId,amountMinor:order.totalMinor,currency:'INR',providerStatus:'captured',status:'processing',createdAt:now,updatedAt:now});
    await orders.acceptVerifiedPayment(payment);
    const consumedAudit=await audit.findOne({orderId:id,target:a,action:'order.consume'});
    assert.deepEqual([consumedAudit.previousAvailable,consumedAudit.newAvailable,consumedAudit.previousReserved,consumedAudit.newReserved],[8,8,2,0]);
    assert.equal(consumedAudit.actorRole,'payment-provider');
    await orders.fulfil(id,'processing','admin');assert.deepEqual(await balances(a),[8,0]);
    await orders.fulfil(id,'shipped','admin');assert.deepEqual(await balances(a),[8,0]);
    await assert.rejects(orders.cancel(id,alice),{status:409});
    assert.equal((await orders.fulfil(id,'delivered','admin')).paymentStatus,'paid');
    const history=await orders.adminDetails(id);
    assert.deepEqual(history.history.map(event=>event.action).sort(),['created','delivered','processing','shipped','verified_payment']);
    assert.equal(await audit.countDocuments({orderId:id}),4);
    await Promise.all([orders.receiveReturn(id,'customer_return','admin'),orders.receiveReturn(id,'customer_return','admin')]);
    const returned=await orders.detail(id,alice);
    assert.equal(returned.status,'returned');assert.equal(returned.paymentStatus,'paid');
    assert.deepEqual(await balances(a),[10,0]);assert.deepEqual(await balances(b),[10,0]);
    assert.equal(await audit.countDocuments({orderId:id,action:'order.return'}),2);
  });
  await t.test('concurrent buyers for one unit, and concurrent keys for one cart',async()=>{
    for(const same of [false,true]){
      const a=customer(),b=same?a:customer(), id=await product(same?5:1);
      await carts.set(a,id,1,true);if(!same)await carts.set(b,id,1,true);
      const requests=await Promise.all([input(a),input(b)]);
      const out=await Promise.allSettled([orders.checkout(a,requests[0]),orders.checkout(b,requests[1])]);
      assert.equal(out.filter(r=>r.status==='fulfilled').length,1);
      assert.equal(out.find(r=>r.status==='rejected').reason.status,409);
      assert.deepEqual(await balances(id),[same?4:0,1]);
      assert.equal(await rows.countDocuments({'items.productId':id}),1);
      assert.equal(await audit.countDocuments({target:id,action:'order.reserve'}),1);
    }
  });
  await t.test('admin restock leaves headroom and archived stock releases once on cancellation',async()=>{
    const owner=customer(),id=await product(1000000);
    await carts.set(owner,id,5,true);
    const {order}=await orders.checkout(owner,await input(owner));
    await assert.rejects(catalog.adjustStock('admin',id,{delta:1,reason:'delivery',adjustmentId:randomUUID()}),{status:409});
    await catalog.adjustStock('admin',id,{delta:-1,reason:'correction',adjustmentId:randomUUID()});
    await catalog.setPublication('admin',id,false,true);
    await verify(order);
    await orders.fulfil(order.id,'processing','admin');
    await Promise.all([orders.cancel(order.id,owner),orders.cancel(order.id,owner)]);
    assert.deepEqual(await balances(id),[999999,0]);
    assert.equal(await audit.countDocuments({orderId:order.id,action:'order.return'}),1);
    const returned=await audit.findOne({orderId:order.id,action:'order.return'});
    assert.deepEqual([returned.previousAvailable,returned.newAvailable,returned.previousReserved,returned.newReserved],[999994,999999,0,0]);
    assert.equal(returned.reason,'cancellation');
  });
  await t.test('admin removal races checkout for the final available unit',async()=>{
    const owner=customer(),id=await product(1);
    await carts.set(owner,id,1,true);
    const request=await input(owner);
    const results=await Promise.allSettled([orders.checkout(owner,request),
      catalog.adjustStock('admin',id,{adjustmentId:randomUUID(),delta:-1,reason:'damage'})]);
    const won=results[0].status==='fulfilled';
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
    assert.deepEqual(await balances(id),[0,won?1:0]);
    assert.equal(await rows.countDocuments({customerId:owner}),won?1:0);
    assert.equal(await audit.countDocuments({target:id}),1);
  });
  await t.test('dispatch racing cancellation moves held inventory exactly once',async()=>{
    const owner=customer(),id=await product(1);
    await carts.set(owner,id,1,true);
    const {order}=await orders.checkout(owner,await input(owner));
    await verify(order);
    await orders.fulfil(order.id,'processing','admin');
    const results=await Promise.allSettled([orders.fulfil(order.id,'shipped','admin'),orders.cancel(order.id,owner)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    const stored=await rows.findOne({_id:order.id});
    assert.deepEqual(await balances(id),[stored.status==='shipped'?0:1,0]);
    assert.equal(await audit.countDocuments({orderId:order.id}),stored.status==='shipped'?2:3);
  });
  await t.test('failure on second inventory write rolls back the whole checkout',async t=>{
    const owner=customer(),ids=[await product(),await product()].sort();
    for(const id of ids)await carts.set(owner,id,1,true);
    const req=await input(owner),original=Collection.prototype.updateOne;
    t.mock.method(Collection.prototype,'updateOne',function(filter,...args){
      if(this.collectionName==='products' && filter._id===ids[1])throw Error('injected post-debit failure');
      return original.call(this,filter,...args);
    });
    await assert.rejects(orders.checkout(owner,req),/injected/);
    for(const id of ids){assert.deepEqual(await balances(id),[10,0]);assert.equal(await audit.countDocuments({target:id}),0);}
    assert.equal(await rows.countDocuments({customerId:owner}),0);
    assert.equal((await db.collection('carts').findOne({_id:owner})).lines.length,2);
  });
  await t.test('online holds, failed release, worker restart, overlap and repeated expiry',async t=>{
    const {owner,id,order}=await newOnline();
    assert.equal(order.status,'awaiting_payment');assert.equal(order.paymentStatus,'pending');
    await carts.set(owner,id,1,true);
    await assert.rejects(orders.checkout(owner,await input(owner,'online')),{status:409});
    await assert.rejects(orders.fulfil(order.id,'processing','admin'),{status:409});
    await due(order.id);
    const original=Collection.prototype.insertOne;
    const mock=t.mock.method(Collection.prototype,'insertOne',function(doc,...args){
      if(doc.action==='order.release')throw Error('injected audit failure');
      return original.call(this,doc,...args);
    });
    assert.equal((await new ExpiryWorker(connection).sweep()).failures,1);
    assert.equal((await rows.findOne({_id:order.id})).status,'awaiting_payment');assert.deepEqual(await balances(id),[1,1]);
    mock.mock.restore();
    await Promise.all([new ExpiryWorker(connection).sweep(),new ExpiryWorker(connection).sweep()]);
    await orders.expire(order.id);
    assert.deepEqual(await balances(id),[2,0]);assert.equal((await orders.detail(order.id,owner)).paymentStatus,'expired');
    assert.equal(await audit.countDocuments({orderId:order.id,action:'order.release'}),1);
    const release=await audit.findOne({orderId:order.id,action:'order.release'});
    assert.deepEqual([release.previousAvailable,release.newAvailable,release.previousReserved,release.newReserved],[1,2,1,0]);
    assert.equal(release.reason,'expiry');
  });
  await t.test('verified payment and expiry cannot both win',async()=>{
    for(const expired of [true,false]){
      const {id,order}=await newOnline();
      const payment={orderId:order.id,amountMinor:order.totalMinor,reference:randomUUID(),currency:'INR'};
      await assert.rejects(orders.acceptVerifiedPayment({...payment,amountMinor:1}));
      if(expired)await due(order.id);
      const results=await Promise.allSettled([orders.acceptVerifiedPayment(payment),orders.expire(order.id)]);
      assert.equal(results[0].status,expired?'rejected':'fulfilled');
      assert.deepEqual(await balances(id),expired?[2,0]:[1,0]);
      const stored=await rows.findOne({_id:order.id});
      assert.equal(stored.status,expired?'expired':'confirmed');assert.equal(stored.paymentStatus,expired?'expired':'paid');
      if(!expired)assert.equal((await orders.acceptVerifiedPayment(payment)).id,order.id);
    }
  });
});
