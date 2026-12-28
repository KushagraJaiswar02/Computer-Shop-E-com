import { AdminPaymentReads } from '../dist/payments/admin.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {liveDatabase,liveOptions} from './live-database.mjs';
import {createApp} from '../dist/app.js';
import {Carts} from '../dist/cart/service.js';
import {Orders} from '../dist/orders/service.js';
import {createRazorpayService} from '../dist/payments/razorpay.js';
import {Payments} from '../dist/payments/service.js';

test('Razorpay lifecycle against a replica set',liveOptions,async t=>{
  const {env,connection}=await liveDatabase(t);
  const config={...env,RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',
    RAZORPAY_KEY_SECRET:randomBytes(32).toString('hex'),RAZORPAY_WEBHOOK_SECRET:randomBytes(32).toString('hex')};
  const db=connection.db,orders=new Orders(connection),carts=new Carts(db);
  const remote=new Map(), payments=new Map(), providerRefunds=new Map();
  let lose=false,calls=0;
  const connect=()=>({orders:{
    create:async request=>{calls++;const item={...request,id:'order_'+randomBytes(8).toString('hex')};
      remote.set(request.receipt,item);if(lose){lose=false;throw Error('lost response');}return item;},
    all:async({receipt})=>({items:remote.has(receipt)?[remote.get(receipt)]:[]}),
    fetch:async id=>[...remote.values()].find(r=>r.id===id),
    fetchPayments:async id=>{const items=[...payments.values()].filter(p=>p.order_id===id);return {count:items.length,items};},
  },payments:{fetch:async id=>payments.get(id),fetchMultipleRefund:async id=>{
    const items=providerRefunds.get(id) ?? [];
    return {count:items.length,items};
  }},refunds:{fetch:async id=>[...providerRefunds.values()].flat().find(r=>r.id===id)}});
  const app=await createApp(config,connection,connect);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const gateway=createRazorpayService(config,db,connect);
  const worker=new Payments(db,orders,gateway,config.RAZORPAY_KEY_ID);
  const service={
    start:(id,owner)=>worker.start(id,owner,id),
    sweep:()=>worker.sweep(),verify:(...args)=>worker.verify(...args),
    webhook:(...args)=>worker.webhook(...args),summary:(...args)=>worker.summary(...args),
  };
  const sign=(key,s)=>createHmac('sha256',key).update(s).digest('hex');
  const callback=p=>({razorpay_order_id:p.order_id,razorpay_payment_id:p.id,
    razorpay_signature:sign(config.RAZORPAY_KEY_SECRET,p.order_id+'|'+p.id)});
  async function buy() {
    const owner=randomBytes(12).toString('hex'),sku='board-'+owner;
    await db.collection('products').insertOne({_id:sku,sku,name:'Board',categoryId:'boards',priceMinor:12000,stock:1,published:true,archived:false,createdAt:new Date(),updatedAt:new Date()});
    await carts.set(owner,sku,1,true);
    const {quoteFingerprint}=await orders.preview(owner);
    const {order}=await orders.checkout(owner,{checkoutRequestId:randomUUID(),quoteFingerprint,paymentMethod:'online',
      shippingAddress:{fullName:'Buyer',street:'Test street',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
    return {owner,sku,id:order.id};
  }
  function transaction(binding,status='captured') {
    const p={id:'pay_'+randomBytes(8).toString('hex'),order_id:binding.order_id,amount:binding.amount,currency:'INR',status};
    payments.set(p.id,p);return p;
  }
  const body=(entity,kind='payment',event=entity.status)=>Buffer.from(JSON.stringify({event:kind+'.'+event,created_at:12345,payload:{[kind]:{entity}}},null,2));
  const deliver=(raw,id=randomUUID())=>service.webhook(raw,sign(config.RAZORPAY_WEBHOOK_SECRET,raw),id);
  const stock=async sku=>{const p=await db.collection('products').findOne({_id:sku});return [p.stock,p.reserved];};
  await t.test('owner scope, uncertain create and concurrent replay keep one provider order',async()=>{
    const b=await buy();await assert.rejects(service.start(b.id,'other'),{status:404});
    const before=calls;lose=true;await assert.rejects(service.start(b.id,b.owner),{status:503});
    await db.collection('razorpayOrders').updateOne({_id:b.id},{$set:{leaseUntil:new Date(0)}});
    await Promise.allSettled([service.start(b.id,b.owner),service.start(b.id,b.owner)]);
    const binding=await service.start(b.id,b.owner);
    assert.equal(binding.order_id,remote.get(b.id).id);assert.equal(calls,before+1);
  });
  await t.test('authorized webhook remains pending and cannot regress a later capture',async()=>{
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding,'authorized');
    const raw=body(p),eventId=randomUUID();await Promise.all([deliver(raw,eventId),deliver(raw,eventId)]);
    assert.equal((await orders.detail(b.id,b.owner)).status,'awaiting_payment');
    assert.equal((await service.summary(b.id,false)).status,'processing');assert.deepEqual(await stock(b.sku),[0,1]);
    payments.set(p.id,{...p,status:'captured'});await deliver(body({...p,status:'captured'}));
    assert.equal((await orders.detail(b.id,b.owner)).status,'confirmed');
    await deliver(body(p));assert.equal((await service.summary(b.id,false)).status,'paid');assert.deepEqual(await stock(b.sku),[0,0]);
  });
  await t.test('independent launch IDs compete for one durable grant',async()=>{
    const b=await buy(), before=calls;
    const other=new Payments(db,new Orders(connection),gateway,config.RAZORPAY_KEY_ID);
    const operations=[randomUUID(),randomUUID()];
    const results=await Promise.allSettled([worker.start(b.id,b.owner,operations[0]),other.start(b.id,b.owner,operations[1])]);
    const winner=results.findIndex(result=>result.status==='fulfilled');
    assert.notEqual(winner,-1);
    assert.equal(results[1-winner].reason.status,409);
    const stored=await db.collection('razorpayOrders').findOne({_id:b.id});
    assert.equal(stored.operationId,operations[winner]);
    assert.ok(stored.launchId && stored.issuedAt);
    assert.deepEqual(await other.start(b.id,b.owner,operations[winner]),results[winner].value);
    assert.equal(calls,before+1);
  });
  await t.test('cancellation while creating the provider order prevents checkout issuance',async()=>{
    const b=await buy();
    let release, entered;
    const blocked=new Promise(resolve=>{release=resolve;});
    const started=new Promise(resolve=>{entered=resolve;});
    const other=new Payments(db,new Orders(connection),{...gateway,createProviderOrder:async(...args)=>{
      const result=await gateway.createProviderOrder(...args);
      entered();
      await blocked;
      return result;
    }},config.RAZORPAY_KEY_ID);
    const launch=assert.rejects(other.start(b.id,b.owner,randomUUID()),{status:409});
    await started;
    try { await orders.cancel(b.id,b.owner); } finally { release(); }
    await launch;
    assert.equal((await db.collection('orders').findOne({_id:b.id})).status,'cancelled');
    assert.equal((await db.collection('razorpayOrders').findOne({_id:b.id})).issuedAt,undefined);
    assert.deepEqual(await stock(b.sku),[1,0]);
  });
  await t.test('a separate process cannot create a competing provider order',async()=>{
    const b=await buy();
    let entered, release;
    const started=new Promise(resolve=>{entered=resolve;});
    const blocked=new Promise(resolve=>{release=resolve;});
    const primary=new Payments(db,orders,{...gateway,createProviderOrder:async(...args)=>{
      entered();
      await blocked;
      return gateway.createProviderOrder(...args);
    }},config.RAZORPAY_KEY_ID);
    const pending=primary.start(b.id,b.owner,randomUUID());
    await started;
    try {
      const child=spawn(process.execPath,['--input-type=module','-e',`
        import assert from 'node:assert/strict';
        import {MongoClient} from 'mongodb';
        import {randomUUID} from 'node:crypto';
        import {Payments} from './dist/payments/service.js';
        const [uri,id,owner]=process.argv.slice(1);
        const client=await MongoClient.connect(uri);
        try {
          const service=new Payments(client.db(),null,{createProviderOrder(){assert.fail('Competing create');}},'test');
          await assert.rejects(service.start(id,owner,randomUUID()),{status:409});
        } finally { await client.close(); }
      `,env.MONGODB_URI,b.id,b.owner],{cwd:new URL('../',import.meta.url),stdio:['ignore','ignore','pipe']});
      let error='';
      child.stderr.setEncoding('utf8').on('data',chunk=>{error+=chunk;});
      const [code]=await once(child,'close');
      assert.equal(code,0,error);
    } finally { release(); await pending; }
    assert.equal(await db.collection('razorpayOrders').countDocuments({_id:b.id}),1);
    assert.ok((await db.collection('razorpayOrders').findOne({_id:b.id})).issuedAt);
  });
  await t.test('cancellation racing an issued capture cannot release an unpaid reservation',async()=>{
    const b=await buy(), launch=await service.start(b.id,b.owner), p=transaction(launch);
    const results=await Promise.allSettled([orders.cancel(b.id,b.owner),deliver(body(p))]);
    assert.equal(results[1].status,'fulfilled');
    const order=await db.collection('orders').findOne({_id:b.id});
    assert.equal(order.paymentReference,p.id);
    assert.equal(order.paymentStatus,'paid');
    assert.equal(await db.collection('catalogAudit').countDocuments({orderId:b.id,action:'order.consume'}),1);
    assert.deepEqual(await stock(b.sku),order.status==='cancelled'?[1,0]:[0,0]);
  });
  await t.test('bounded reconciliation recovers a captured payment without callback or webhook',async()=>{
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
    await db.collection('razorpayOrders').updateOne({_id:b.id},{$set:{nextPaymentCheck:new Date(0)}});
    await Promise.all([service.sweep(),service.sweep()]);
    const order=await db.collection('orders').findOne({_id:b.id}),attempt=await db.collection('razorpayPayments').findOne({_id:p.id});
    assert.equal(order.status,'confirmed');assert.equal(order.paymentStatus,'paid');assert.equal(attempt.status,'paid');assert.deepEqual(await stock(b.sku),[0,0]);
    assert.equal(await db.collection('catalogAudit').countDocuments({orderId:b.id,action:'order.consume'}),1);
    assert.equal((await db.collection('razorpayOrders').findOne({_id:b.id})).paymentCheckCount,1);
  });
  await t.test('a replacement worker waits for an interrupted claim to expire and resumes it once',async()=>{
    const b=await buy(), binding=await service.start(b.id,b.owner), p=transaction(binding);
    const bindings=db.collection('razorpayOrders');
    const claimedUntil=new Date(Date.now()+60000);
    await bindings.updateOne({_id:b.id},{$set:{paymentCheckCount:1,nextPaymentCheck:claimedUntil}});
    const replacement=new Payments(db,new Orders(connection),gateway,config.RAZORPAY_KEY_ID);
    await replacement.sweep();
    assert.equal(await db.collection('razorpayPayments').countDocuments({_id:p.id}),0);
    assert.deepEqual(await stock(b.sku),[0,1]);
    await bindings.updateOne({_id:b.id},{$set:{nextPaymentCheck:new Date(0)}});
    await Promise.all([replacement.sweep(),worker.sweep()]);
    assert.equal((await db.collection('orders').findOne({_id:b.id})).paymentReference,p.id);
    assert.equal((await bindings.findOne({_id:b.id})).paymentCheckCount,2);
    assert.equal(await db.collection('catalogAudit').countDocuments({orderId:b.id,action:'order.consume'}),1);
    assert.deepEqual(await stock(b.sku),[0,0]);
  });
  await t.test('reconciliation preserves late capture as exception without consuming released stock',async()=>{
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
    await db.collection('orders').updateOne({_id:b.id},{$set:{'reservation.expiresAt':new Date(0)}});await orders.expire(b.id);
    await db.collection('razorpayOrders').updateOne({_id:b.id},{$set:{nextPaymentCheck:new Date(0)}});
    await service.sweep();await service.sweep();
    assert.equal((await db.collection('orders').findOne({_id:b.id})).status,'expired');
    assert.equal((await db.collection('razorpayPayments').findOne({_id:p.id})).status,'reconciliation');assert.deepEqual(await stock(b.sku),[1,0]);
  });
  await t.test('reconciliation flags amount mismatch without settling or mutating inventory',async()=>{
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
    payments.set(p.id,{...p,amount:1});
    await db.collection('razorpayOrders').updateOne({_id:b.id},{$set:{nextPaymentCheck:new Date(0)}});
    await service.sweep();
    const stored=await db.collection('razorpayOrders').findOne({_id:b.id});assert.equal(stored.paymentCheckOutcome,'mismatch');assert.ok(stored.nextPaymentCheck>new Date());
    assert.equal(await db.collection('razorpayPayments').countDocuments({_id:p.id}),0);
    assert.equal((await db.collection('orders').findOne({_id:b.id})).status,'awaiting_payment');assert.deepEqual(await stock(b.sku),[0,1]);
  });
  await t.test('conflicting stored payment reference cannot confirm an order',async()=>{
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding),now=new Date();
    await db.collection('razorpayPayments').insertOne({_id:p.id,shopOrderId:b.id,providerOrderId:'order_other',amountMinor:p.amount,currency:'INR',providerStatus:'failed',status:'failed',createdAt:now,updatedAt:now});
    await assert.rejects(service.verify(b.id,b.owner,callback(p)),{status:409});
    assert.equal((await db.collection('orders').findOne({_id:b.id})).status,'awaiting_payment');
    assert.equal((await db.collection('razorpayPayments').findOne({_id:p.id})).status,'failed');assert.deepEqual(await stock(b.sku),[0,1]);
  });
  await t.test('an absent provider result after a timeout never creates a replacement order',async()=>{
    const b=await buy(),before=calls;lose=true;
    await assert.rejects(service.start(b.id,b.owner),{status:503});remote.delete(b.id);
    await db.collection('razorpayOrders').updateOne({_id:b.id},{$set:{leaseUntil:new Date(0),nextPaymentCheck:new Date(0)}});
    await assert.rejects(service.start(b.id,b.owner),{status:503});assert.equal(calls,before+1);
    await db.collection('razorpayOrders').updateOne({_id:b.id},{$set:{leaseUntil:new Date(0),nextPaymentCheck:new Date(0)}});
    await service.sweep();assert.equal((await db.collection('razorpayOrders').findOne({_id:b.id})).paymentCheckOutcome,'unresolved');
    assert.equal((await db.collection('orders').findOne({_id:b.id})).status,'awaiting_payment');assert.deepEqual(await stock(b.sku),[0,1]);
  });
  await t.test('customer and admin cannot cancel a paid order without a matching refundable capture',async()=>{
    for (const mutation of ['binding','amount','currency','providerOrder']) {
      const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
      await service.verify(b.id,b.owner,callback(p));
      if(mutation==='binding') await db.collection('razorpayOrders').deleteOne({_id:b.id});
      if(mutation==='amount') await db.collection('razorpayPayments').updateOne({_id:p.id},{$set:{amountMinor:1}});
      if(mutation==='currency') await db.collection('razorpayPayments').updateOne({_id:p.id},{$set:{currency:'USD'}});
      if(mutation==='providerOrder') await db.collection('razorpayPayments').updateOne({_id:p.id},{$set:{providerOrderId:'order_wrong'}});
      await assert.rejects(orders.cancel(b.id,b.owner),{status:409});
      await assert.rejects(orders.adminCancel(b.id,'admin','Review'),{status:409});
      assert.equal((await db.collection('orders').findOne({_id:b.id})).status,'confirmed');
      assert.deepEqual(await stock(b.sku),[0,0]);
      assert.equal(await db.collection('razorpayRefunds').countDocuments({_id:b.id}),0);
    }
  });
  await t.test('worker refuses to send an invalid existing refund job',async()=>{
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
    await service.verify(b.id,b.owner,callback(p));
    const now=new Date();await db.collection('razorpayRefunds').insertOne({_id:b.id,paymentId:p.id,amount:p.amount+1,status:'requested',createdAt:now,updatedAt:now,nextAttempt:new Date(0)});
    const provider=t.mock.method(globalThis,'fetch',async()=>{assert.fail('Invalid refund must never reach the provider');});
    await service.sweep();
    await db.collection('razorpayRefunds').updateOne({_id:b.id},{$set:{amount:p.amount,nextAttempt:new Date(0)}});
    await service.sweep();provider.mock.restore();
    const job=await db.collection('razorpayRefunds').findOne({_id:b.id});assert.equal(job.status,'requested');assert.ok(job.lastFailureAt);
    assert.equal((await db.collection('orders').findOne({_id:b.id})).status,'confirmed');assert.deepEqual(await stock(b.sku),[0,0]);
  });
  await t.test('verified capture races duplicate signed events; cancellation and refund settle once',async()=>{
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding),input=callback(p);
    await assert.rejects(service.verify(b.id,'other',input),{status:404});
    await assert.rejects(service.verify(b.id,b.owner,{...input,razorpay_signature:'0'.repeat(64)}),{status:400});
    await assert.rejects(service.verify(b.id,b.owner,{...input,razorpay_order_id:'order_other'}),{status:400});
    payments.set(p.id,{...p,amount:1});await assert.rejects(service.verify(b.id,b.owner,input),{status:409});
    payments.set(p.id,{...p,currency:'USD'});await assert.rejects(service.verify(b.id,b.owner,input));
    payments.set(p.id,p);
    const eventId=randomUUID(),raw=body(p);
    await Promise.all([service.verify(b.id,b.owner,input),deliver(raw,eventId),deliver(raw,eventId)]);
    await service.verify(b.id,b.owner,input);
    await deliver(body({...p,status:'failed'}));
    assert.deepEqual(await stock(b.sku),[0,0]);
    assert.equal(await db.collection('catalogAudit').countDocuments({orderId:b.id,action:'order.consume'}),1);
    assert.equal((await service.summary(b.id,false)).status,'paid');
    const foreign=await buy(),other=await service.start(foreign.id,foreign.owner);
    await assert.rejects(service.verify(foreign.id,foreign.owner,callback({...p,order_id:other.order_id})),{status:409});
    await Promise.all([orders.adminCancel(b.id,'admin','Customer requested cancellation'),orders.adminCancel(b.id,'admin','Customer requested cancellation')]);
    assert.deepEqual(await stock(b.sku),[1,0]);assert.equal(await db.collection('razorpayRefunds').countDocuments({_id:b.id}),1);
    const r={id:'rfnd_Test',payment_id:p.id,amount:p.amount,currency:'INR',status:'processed'};
    let requests=0;
    const call=t.mock.method(globalThis,'fetch',async(_url,options)=>{
      requests++;assert.equal(options.headers['X-Refund-Idempotency'],b.id);
      if(requests===1) throw Error('lost response');
      return Response.json(r);
    });
    await service.sweep();
    assert.equal((await service.summary(b.id,false)).refundStatus,'requested');
    await db.collection('razorpayRefunds').updateOne({_id:b.id},{$set:{nextAttempt:new Date(0)}});
    await Promise.all([service.sweep(),service.sweep()]);call.mock.restore();
    assert.equal(requests,2);assert.equal((await service.summary(b.id,false)).refundStatus,'pending');
    await deliver(body({...r,status:'failed'},'refund'));
    assert.equal((await service.summary(b.id,false)).refundStatus,'failed');
    await deliver(body(r,'refund'));await deliver(body({...r,status:'pending'},'refund','created'));
    assert.equal((await service.summary(b.id,false)).refundStatus,'processed');
    const history=await db.collection('orderHistory').find({orderId:b.id}).toArray();
    assert.equal(history.filter(event=>event.action==='cancelled').length,1);
    assert.equal(history.filter(event=>event.action==='refund_requested').length,1);
    assert.equal(history.filter(event=>event.action==='refund_processed').length,1);
  });
  await t.test('raw HTTP signature, failed receipt retry, failure before expiry and late capture reconciliation',async()=>{
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding,'failed'),raw=body(p);
    const id=randomUUID(),url='http://127.0.0.1:'+server.address().port+'/api/webhooks/razorpay';
    const post=data=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Razorpay-Event-Id':id,
      'X-Razorpay-Signature':sign(config.RAZORPAY_WEBHOOK_SECRET,raw)},body:data});
    assert.equal((await post(Buffer.concat([raw,Buffer.from(' ')]))).status,400);
    assert.equal(await db.collection('razorpayEvents').countDocuments({_id:id}),0);
    assert.equal((await post(raw)).status,204);assert.deepEqual(await stock(b.sku),[0,1]);
    assert.equal((await service.summary(b.id,false)).status,'failed');
    const capture=transaction(binding);const captured=body(capture),eventId=randomUUID();
    const fail=t.mock.method(orders,'acceptVerifiedPayment',async()=>{throw Error('temporary failure');});
    await assert.rejects(deliver(captured,eventId));fail.mock.restore();
    assert.equal((await db.collection('razorpayEvents').findOne({_id:eventId})).status,'retry');
    await db.collection('orders').updateOne({_id:b.id},{$set:{'reservation.expiresAt':new Date(0)}});
    await Promise.all([orders.expire(b.id),deliver(captured,eventId)]);
    assert.deepEqual(await stock(b.sku),[1,0]);
    assert.equal((await orders.detail(b.id,b.owner)).status,'expired');
    assert.equal((await service.summary(b.id,false)).status,'reconciliation');
    assert.equal((await db.collection('razorpayEvents').findOne({_id:eventId})).status,'done');
    await deliver(body({id:'rfnd_Late',payment_id:capture.id,amount:capture.amount,currency:'INR',status:'processed'},'refund'));
    assert.equal((await service.summary(b.id,false)).refundStatus,'processed');
  });
  await t.test('refund history blocks conflicting refunds and recovers a matching lost response',async()=>{
    const b=await buy(), binding=await service.start(b.id,b.owner), p=transaction(binding);
    await service.verify(b.id,b.owner,callback(p));
    await orders.cancel(b.id,b.owner);
    const row={id:'rfnd_Recovered',payment_id:p.id,currency:'INR',amount:p.amount,status:'processed',receipt:b.id};
    const provider=t.mock.method(globalThis,'fetch',async()=>{assert.fail('Refund history must prevent a new POST');});
    try {
      providerRefunds.set(p.id,[{...row,receipt:null,amount:1}]);
      await service.sweep();
      const refunds=db.collection('razorpayRefunds');
      assert.equal((await refunds.findOne({_id:b.id})).status,'requested');
      assert.ok((await refunds.findOne({_id:b.id})).lastFailureAt);
      providerRefunds.set(p.id,[row]);
      await refunds.updateOne({_id:b.id},{$set:{nextAttempt:new Date(0)}});
      await service.sweep();
      const stored=await refunds.findOne({_id:b.id});
      assert.equal(stored.status,'processed');
      assert.equal(stored.providerRefundId,row.id);
      assert.equal(provider.mock.callCount(),0);
    } finally { provider.mock.restore(); }
  });

  // Earlier scenarios leave scheduled work behind; each test below sweeps only its own.
  const quiet=async()=>{
    await db.collection('razorpayRefunds').updateMany({},{$set:{nextAttempt:new Date(Date.now()+86400000)}});
    await db.collection('razorpayOrders').updateMany({},{$unset:{nextPaymentCheck:''}});
    await db.collection('razorpayEvents').updateMany({},{$set:{status:'done'}});
    await db.collection('razorpayPayments').updateMany({status:'processing'},{$set:{status:'reconciliation',refundCheckedAt:new Date()}});
  };
  const expire=async id=>{await db.collection('orders').updateOne({_id:id},{$set:{'reservation.expiresAt':new Date(0)}});await orders.expire(id);};
  const jobs=id=>db.collection('razorpayRefunds').find({_id:id}).toArray();
  const due=id=>db.collection('razorpayRefunds').updateOne({_id:id},{$set:{nextAttempt:new Date(0)}});
  const actions=async(id,action)=>db.collection('orderHistory').countDocuments({orderId:id,action});
  /** Stands in for the refund endpoint: idempotent per key, and able to fail or lose the reply. */
  function refundApi(mode) {
    const made=new Map(); const state={posts:0,mode,made};
    state.mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
      state.posts++;
      if(state.mode==='down') throw Error('provider unavailable');
      const key=options.headers['X-Refund-Idempotency'],paymentId=String(url).split('/').at(-2),{amount}=JSON.parse(options.body);
      if(!made.has(key)) {
        const refund={id:'rfnd_'+randomBytes(8).toString('hex'),payment_id:paymentId,amount,currency:'INR',status:'pending',receipt:key};
        made.set(key,refund);providerRefunds.set(paymentId,[refund]);
      }
      if(state.mode==='lost') throw Error('lost response');
      return Response.json(made.get(key));
    });
    return state;
  }

  await t.test('cancelling from another tab is refused once checkout was issued, and payment still confirms',async()=>{
    await quiet();
    const b=await buy(),binding=await service.start(b.id,b.owner);
    await assert.rejects(orders.cancel(b.id,b.owner),{status:409});
    await assert.rejects(orders.adminCancel(b.id,'admin','Phone request'),{status:409});
    const p=transaction(binding);await deliver(body(p));
    const order=await db.collection('orders').findOne({_id:b.id});
    assert.equal(order.status,'confirmed');assert.equal(order.paymentStatus,'paid');
    assert.deepEqual(await stock(b.sku),[0,0]);assert.deepEqual(await jobs(b.id),[]);
  });

  await t.test('concurrent cancellation and confirmation never close a paid order without a refund',async()=>{
    for (let round=0;round<8;round++) {
      await quiet();
      const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
      await Promise.allSettled([orders.cancel(b.id,b.owner),deliver(body(p)),service.verify(b.id,b.owner,callback(p))]);
      const order=await db.collection('orders').findOne({_id:b.id});
      if(order.status==='confirmed') assert.deepEqual(await stock(b.sku),[0,0]);
      else { assert.equal((await jobs(b.id)).length,1);assert.deepEqual(await stock(b.sku),[1,0]); }
    }
  });

  await t.test('capture on an order cancelled before issue is refunded',async()=>{
    await quiet();
    const b=await buy();
    let entered,release;
    const started=new Promise(r=>{entered=r;}),blocked=new Promise(r=>{release=r;});
    const slow=new Payments(db,orders,{...gateway,createProviderOrder:async(...a)=>{const made=await gateway.createProviderOrder(...a);entered();await blocked;return made;}},config.RAZORPAY_KEY_ID);
    const pending=assert.rejects(slow.start(b.id,b.owner,randomUUID()));
    await started;await orders.cancel(b.id,b.owner);release();await pending;
    const remoteOrder=remote.get(b.id);
    const p=transaction({order_id:remoteOrder.id,amount:remoteOrder.amount});
    await deliver(body(p));
    assert.equal((await db.collection('orders').findOne({_id:b.id})).status,'cancelled');
    assert.equal((await jobs(b.id))[0].paymentId,p.id);assert.deepEqual(await stock(b.sku),[1,0]);
  });

  await t.test('duplicate late captures queue exactly one refund, which is sent once and clears the exception',async()=>{
    await quiet();
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
    await expire(b.id);
    const raw=body(p),event=randomUUID();
    await Promise.all([deliver(raw,event),deliver(raw,event),deliver(raw),service.verify(b.id,b.owner,callback(p))]);
    await deliver(raw);
    const [job,...more]=await jobs(b.id);
    assert.equal(more.length,0);assert.equal(job.amount,p.amount);assert.equal(job.status,'requested');
    assert.equal(await actions(b.id,'refund_requested'),1);
    assert.equal((await service.summary(b.id,false)).refundStatus,'requested');
    const api=refundApi('ok');
    try { await Promise.all([service.sweep(),service.sweep()]); } finally { api.mock.mock.restore(); }
    assert.equal(api.posts,1);assert.equal(api.made.has(b.id),true);
    const exceptions=async()=>(await new AdminPaymentReads(db).exceptions(1,100)).exceptions.filter(row=>row.orderId===b.id);
    assert.ok((await exceptions()).length);
    const made=api.made.get(b.id);made.status='processed';
    await due(b.id);await service.sweep(); // The webhook was missed: polling finds the outcome.
    assert.equal((await jobs(b.id))[0].status,'processed');assert.deepEqual(await exceptions(),[]);
    // Delayed, duplicate and out-of-order events cannot move it backwards or create another.
    await deliver(body({...made,status:'pending'},'refund','created'));
    await deliver(body({...made,status:'failed'},'refund'));
    await deliver(body(made,'refund'));await deliver(raw);
    assert.equal((await jobs(b.id))[0].status,'processed');assert.equal((await jobs(b.id)).length,1);
    assert.equal(await actions(b.id,'refund_processed'),1);
  });

  await t.test('payment made while the application was unavailable is recovered after expiry and refunded',async()=>{
    await quiet();
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
    await expire(b.id);
    await db.collection('razorpayOrders').updateOne({_id:b.id},{$set:{nextPaymentCheck:new Date(0)}});
    const api=refundApi('down');
    try {
      await service.sweep();await service.sweep();
      assert.equal((await jobs(b.id)).length,1);
      // Temporary provider failure: the job waits and keeps its place.
      let [job]=await jobs(b.id);
      assert.equal(job.status,'requested');assert.ok(job.lastFailureAt);assert.equal(job.stoppedAt,undefined);
      // The provider accepts the request but the reply is lost.
      api.mode='lost';await due(b.id);await service.sweep();
      assert.equal((await jobs(b.id))[0].providerRefundId,undefined);
      const posts=api.posts;
      api.mode='ok';await due(b.id);await service.sweep();
      assert.equal(api.posts,posts,'the existing provider refund is adopted, not requested again');
      [job]=await jobs(b.id);assert.equal(job.providerRefundId,api.made.get(b.id).id);assert.equal(api.made.size,1);
    } finally { api.mock.mock.restore(); }
    assert.equal(p.amount,(await jobs(b.id))[0].amount);assert.deepEqual(await stock(b.sku),[1,0]);
  });

  await t.test('a capture set aside before automatic returns existed is queued by the next sweep',async()=>{
    await quiet();
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
    await expire(b.id);await deliver(body(p));
    await db.collection('razorpayRefunds').deleteOne({_id:b.id});
    await db.collection('razorpayPayments').updateOne({_id:p.id},{$unset:{refundCheckedAt:''}});
    const api=refundApi('down');
    try { await service.sweep(); } finally { api.mock.mock.restore(); }
    assert.equal((await jobs(b.id)).length,1);
  });

  await t.test('a mismatched capture on a closed order is left for staff, not refunded blindly',async()=>{
    await quiet();
    const b=await buy(),binding=await service.start(b.id,b.owner),p=transaction(binding);
    await expire(b.id);
    await db.collection('razorpayOrders').updateOne({_id:b.id},{$set:{amountMinor:1}});
    await deliver(body({...p,amount:1}));
    assert.deepEqual(await jobs(b.id),[]);
    assert.equal((await db.collection('razorpayPayments').findOne({_id:p.id})).status,'reconciliation');
  });
});
