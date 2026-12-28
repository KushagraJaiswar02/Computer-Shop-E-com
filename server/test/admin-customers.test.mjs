import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import {liveDatabase,liveOptions} from './live-database.mjs';
import {createApp} from '../dist/app.js';
import {provisionFirstAdmin} from '../dist/auth/provisionAdmin.js';
import {registerCustomer} from '../dist/auth/service.js';
import {Carts} from '../dist/cart/service.js';
import {Orders} from '../dist/orders/service.js';

test('admin customer views and financial isolation',liveOptions,async t=>{
  const {env,connection}=await liveDatabase(t),db=connection.db,config={...env,NODE_ENV:'development',FRONTEND_ORIGINS:['http://localhost:5173']};
  const password=randomBytes(24).toString('hex'),admin=await provisionFirstAdmin(connection,{name:'Admin User',email:'admin@example.test',password});
  const first=await registerCustomer({name:'Alice Buyer',email:'alice@example.test',password}),second=await registerCustomer({name:'Bob Buyer',email:'bob@example.test',password});
  const app=await createApp(config,connection),server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}/api`;
  function client(){let cookie='',csrf='';return {get cookie(){return cookie},set cookie(v){cookie=v},async request(path,method='GET',body,extra={}){
    const response=await fetch(base+path,{method,headers:{Origin:config.FRONTEND_ORIGINS[0],Cookie:cookie,'X-CSRF-Token':csrf,...(body===undefined?{}:{'Content-Type':'application/json'}),...extra},body:body===undefined?undefined:JSON.stringify(body)});
    if(response.headers.has('set-cookie'))cookie=response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
    const data=response.status===204?null:await response.json();if(data?.csrfToken)csrf=data.csrfToken;return {status:response.status,data};
  }};}
  async function login(client,email){await client.request('/auth/csrf','POST',{}, {'X-CSRF-Bootstrap':'1'});return client.request('/auth/login','POST',{email,password});}
  const staff=client(),buyer=client(),guest=client();assert.equal((await login(staff,'admin@example.test')).status,200);assert.equal((await login(buyer,'alice@example.test')).status,200);
  assert.equal((await guest.request('/admin/customers')).status,401);assert.equal((await buyer.request('/admin/customers')).status,403);
  assert.equal((await guest.request('/admin/customers/'+first.id)).status,401);assert.equal((await buyer.request('/admin/customers/'+first.id+'/audit')).status,403);
  const all=await staff.request('/admin/customers?sort=name-asc&limit=1');assert.equal(all.status,200);assert.equal(all.data.total,2);assert.equal(all.data.customers[0].id,first.id);
  assert.equal((await staff.request('/admin/customers?sort=name-asc&limit=1&page=2')).data.customers[0].id,second.id);
  for(const query of ['Alice','alice@example.test',first.id])assert.equal((await staff.request('/admin/customers?q='+query)).data.total,1);
  assert.equal((await staff.request('/admin/customers?q=admin@example.test')).data.total,0);
  assert.equal((await staff.request('/admin/customers?q=.*')).data.total,0);
  assert.equal((await staff.request('/admin/customers?status=active')).data.total,2);
  assert.equal((await staff.request('/admin/customers?from=2000-01-01&to=2000-01-02')).data.total,0);
  assert.equal((await staff.request('/admin/customers?limit=101')).status,400);assert.equal((await staff.request('/admin/customers/'+admin.id)).status,404);
  assert.equal((await staff.request('/admin/customers?status=unknown')).status,400);
  const now=new Date(),sku='customer-finance-test';await db.collection('products').insertOne({_id:sku,sku:'FINANCE',name:'Board',categoryId:'boards',priceMinor:12000,stock:10,published:true,archived:false,createdAt:now,updatedAt:now});
  const carts=new Carts(db),orders=new Orders(connection);
  async function purchase(){await carts.set(first.id,sku,1,true);const quote=await orders.preview(first.id);return (await orders.checkout(first.id,{checkoutRequestId:randomUUID(),quoteFingerprint:quote.quoteFingerprint,paymentMethod:'online',shippingAddress:{fullName:'Alice',street:'Test Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}})).order;}
  const delivered=await purchase();await orders.acceptVerifiedPayment({orderId:delivered.id,reference:'pay_One',amountMinor:12000,currency:'INR'});for(const state of ['processing','shipped','delivered'])await orders.fulfil(delivered.id,state,admin.id);
  const cancelled=await purchase();
  await db.collection('razorpayOrders').insertOne({_id:cancelled.id,customerId:first.id,provider:'razorpay-test',providerOrderId:'order_two',amountMinor:12000,currency:'INR'});
  await db.collection('razorpayPayments').insertOne({_id:'pay_Two',shopOrderId:cancelled.id,providerOrderId:'order_two',providerStatus:'captured',status:'paid',amountMinor:12000,currency:'INR'});
  await orders.acceptVerifiedPayment({orderId:cancelled.id,reference:'pay_Two',amountMinor:12000,currency:'INR'});await orders.cancel(cancelled.id,first.id);
  // Cancellation puts the items back in the cart; start the next order from an empty one.
  assert.equal((await db.collection('carts').findOne({_id:first.id})).lines[0].quantity,1);
  await db.collection('carts').updateOne({_id:first.id},{$set:{lines:[]},$inc:{revision:1}});
  const pending=await purchase();
  await db.collection('razorpayPayments').insertMany([{_id:'pay_One',shopOrderId:delivered.id,providerStatus:'captured',status:'paid',amountMinor:12000,currency:'INR'},
    {_id:'pay_Duplicate',shopOrderId:delivered.id,providerStatus:'captured',status:'reconciliation',amountMinor:12000,currency:'INR'},
    {_id:'pay_Failed',shopOrderId:pending.id,providerStatus:'failed',status:'failed',amountMinor:12000,currency:'INR'}]);
  await db.collection('razorpayRefunds').updateOne({_id:cancelled.id},{$set:{status:'processed'}});
  const detail=await staff.request('/admin/customers/'+first.id);assert.equal(detail.status,200);
  assert.deepEqual([detail.data.summary.totalOrders,detail.data.summary.deliveredCount,detail.data.summary.capturedMinor,detail.data.summary.refundedMinor,detail.data.summary.netCapturedMinor,detail.data.summary.incompleteCount],[3,1,24000,12000,12000,0]);
  await db.collection('razorpayRefunds').updateOne({_id:cancelled.id},{$set:{status:'pending'}});
  const awaitingRefund=await staff.request('/admin/customers/'+first.id);
  assert.equal(awaitingRefund.data.summary.refundedMinor,0);assert.equal(awaitingRefund.data.summary.netCapturedMinor,24000);
  await db.collection('razorpayRefunds').updateOne({_id:cancelled.id},{$set:{status:'processed'}});
  for(const forbidden of ['passwordHash','securityVersion','credentialTag','session'])assert(!JSON.stringify(detail.data).includes(forbidden));
  assert.equal((await staff.request('/admin/customers/'+second.id)).data.summary.totalOrders,0);
  const activity=await staff.request('/admin/customers/'+first.id+'/activity?limit=1');assert.equal(activity.data.total,3);assert.equal(activity.data.orders.length,1);assert.equal((await staff.request('/admin/customers/'+second.id+'/activity')).data.total,0);
  const allActivity=(await staff.request('/admin/customers/'+first.id+'/activity?limit=20')).data.orders;
  assert.equal(allActivity.find(item=>item.id===pending.id).pendingMinor,12000);
  assert.equal(allActivity.find(item=>item.id===pending.id).capturedMinor,null);
  assert.equal(allActivity.find(item=>item.id===cancelled.id).refundedMinor,12000);
  await db.collection('orders').updateOne({_id:delivered.id},{$unset:{paymentReference:''}});
  const incomplete=await staff.request('/admin/customers/'+first.id);
  assert.equal(incomplete.data.summary.incompleteCount,1);
  assert.equal(incomplete.data.summary.capturedMinor,12000);
  const ordersBefore=await db.collection('orders').find({customerId:first.id}).sort({_id:1}).toArray();
  const paymentsBefore=await db.collection('razorpayPayments').find({shopOrderId:{$in:[delivered.id,cancelled.id,pending.id]}}).sort({_id:1}).toArray();
  const oldCookie=buyer.cookie;
  assert.equal((await staff.request('/admin/customer-security/'+first.id+'/suspend','POST',{reason:'review'},{'X-CSRF-Token':''})).status,403);
  assert.equal((await staff.request('/admin/customer-security/'+first.id+'/suspend','POST',{reason:'review'},{Origin:'http://wrong.test'})).status,403);
  assert.equal((await staff.request('/admin/customer-security/'+first.id+'/suspend','POST',{reason:'review'})).status,200);assert.equal((await staff.request('/admin/customers?status=suspended')).data.total,1);
  assert.equal((await staff.request('/admin/customer-security/'+first.id+'/reactivate','POST',{reason:'resolved'})).status,200);
  const stale=client();stale.cookie=oldCookie;assert.equal((await stale.request('/auth/me')).status,401);
  const audit=await staff.request('/admin/customers/'+first.id+'/audit?limit=1');assert.equal(audit.data.total,2);assert.equal(audit.data.events.length,1);assert.equal((await staff.request('/admin/customers/'+second.id+'/audit')).data.total,0);
  assert.equal((await staff.request('/admin/customer-security/'+admin.id+'/suspend','POST',{reason:'no'})).status,403);
  assert.deepEqual(await db.collection('orders').find({customerId:first.id}).sort({_id:1}).toArray(),ordersBefore);
  assert.deepEqual(await db.collection('razorpayPayments').find({shopOrderId:{$in:[delivered.id,cancelled.id,pending.id]}}).sort({_id:1}).toArray(),paymentsBefore);
});
