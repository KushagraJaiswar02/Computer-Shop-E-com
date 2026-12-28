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
test('admin overview, activity and restoration use durable authorized data',liveOptions,async t=>{
 const {env,connection}=await liveDatabase(t),db=connection.db,config={...env,NODE_ENV:'development',FRONTEND_ORIGINS:['http://localhost:5173']};
 const password=randomBytes(24).toString('hex'),admin=await provisionFirstAdmin(connection,{name:'Admin User',email:'admin@example.test',password});
 const buyer=await registerCustomer({name:'Test Buyer',email:'buyer@example.test',password});
 const app=await createApp(config,connection),server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
 const base=`http://127.0.0.1:${server.address().port}/api`;
 function client(){let cookie='',csrf='';return {async request(path,method='GET',body,extra={}){const res=await fetch(base+path,{method,headers:{Origin:config.FRONTEND_ORIGINS[0],Cookie:cookie,'X-CSRF-Token':csrf,...(body===undefined?{}:{'Content-Type':'application/json'}),...extra},body:body===undefined?undefined:JSON.stringify(body)});if(res.headers.has('set-cookie'))cookie=res.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];let data=null;if(res.status!==204){const text=await res.text();try{data=JSON.parse(text)}catch{data=text}}if(data?.csrfToken)csrf=data.csrfToken;return {status:res.status,data};}};}
 async function login(c,email){await c.request('/auth/csrf','POST',{}, {'X-CSRF-Bootstrap':'1'});assert.equal((await c.request('/auth/login','POST',{email,password})).status,200);}
 const staff=client(),customer=client(),guest=client();await login(staff,'admin@example.test');await login(customer,'buyer@example.test');
 for(const route of ['/admin/overview','/admin/activity']){assert.equal((await guest.request(route)).status,401);assert.equal((await customer.request(route)).status,403);}
 assert.equal((await staff.request('/admin/activity?limit=101')).status,400);assert.equal((await staff.request('/admin/activity?from=2026-02-01&to=2026-01-01')).status,400);
 assert.equal((await staff.request('/admin/categories','POST',{slug:'boards',name:'Boards'})).status,201);
 assert.equal((await staff.request('/admin/products','POST',{slug:'board-one',name:'Board One',sku:'BOARD-ONE',brandId:'brand',brandName:'Brand',categoryId:'boards',priceMinor:12000})).status,201);
 assert.equal((await staff.request('/admin/products/board-one/stock','POST',{adjustmentId:randomUUID(),delta:4,reason:'delivery'})).status,200);
 assert.equal((await staff.request('/admin/products/board-one/publication','PATCH',{published:true})).status,204);
 const carts=new Carts(db),orders=new Orders(connection);await carts.set(buyer.id,'board-one',1,true);const quote=await orders.preview(buyer.id);
 const {order}=await orders.checkout(buyer.id,{checkoutRequestId:randomUUID(),quoteFingerprint:quote.quoteFingerprint,paymentMethod:'online',shippingAddress:{fullName:'Buyer',street:'Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
 await db.collection('razorpayOrders').insertOne({_id:order.id,providerOrderId:'order_one',amountMinor:12000,currency:'INR'});
 await db.collection('razorpayPayments').insertMany([{_id:'pay_ok',shopOrderId:order.id,providerOrderId:'order_one',providerStatus:'captured',amountMinor:12000,currency:'INR'},{_id:'pay_failed',shopOrderId:order.id,providerOrderId:'order_one',providerStatus:'failed',amountMinor:12000,currency:'INR'},{_id:'pay_unmatched',shopOrderId:'missing',providerStatus:'captured',amountMinor:999,currency:'INR'}]);
 await db.collection('razorpayRefunds').insertOne({_id:order.id,paymentId:'pay_ok',providerRefundId:'rfnd_one',status:'processed',amount:12000});
 let overview=await staff.request('/admin/overview');assert.equal(overview.status,200);assert.equal(overview.data.customers.total,1);assert.equal(overview.data.products.published,1);assert.equal(overview.data.products.available,3);assert.equal(overview.data.products.reserved,1);assert.equal(overview.data.products.low,1);assert.equal(overview.data.orders.pending,1);assert.equal(overview.data.payments.amount,12000);assert.equal(overview.data.payments.excluded,1);assert.equal(overview.data.refunds.amount,12000);
 await db.collection('razorpayPayments').insertOne({_id:'pay_duplicate',shopOrderId:order.id,providerOrderId:'order_one',providerStatus:'captured',amountMinor:12000,currency:'INR'});
 overview=await staff.request('/admin/overview');assert.equal(overview.data.payments.amount,0);assert.equal(overview.data.payments.excluded,3);
 await db.collection('razorpayEvents').insertOne({_id:'evt_failure',createdAt:new Date(),status:'done',event:{providerPaymentId:'pay_failed',providerOrderId:'order_one',status:'failed'}});
 const paymentActivity=await staff.request('/admin/activity?type=payment&entity='+order.id);assert.equal(paymentActivity.data.events.some(e=>e.action==='webhook.failed (done)'),true);
 const activity=await staff.request('/admin/activity?type=product&entity=board-one&limit=1');assert.equal(activity.status,200);assert.equal(activity.data.total,2);assert.equal(activity.data.events.length,1);assert.equal((await staff.request('/admin/activity?type=product&entity=board-one&limit=1&page=2')).data.events.length,1);assert.equal((await staff.request('/admin/activity?type=product&actor='+admin.id)).data.total,2);assert.equal((await staff.request('/admin/activity?type=product&from=2000-01-01&to=2000-01-02')).data.total,0);
 assert.equal((await staff.request('/admin/products/board-one','DELETE',{})).status,204);
 assert.equal((await staff.request('/admin/products/board-one/restore','POST',{}, {'X-CSRF-Token':''})).status,403);
 assert.equal((await staff.request('/admin/products/board-one/restore','POST',{}, {Origin:'http://wrong.test'})).status,403);
 assert.equal((await customer.request('/admin/products/board-one/restore','POST',{})).status,403);
 await db.collection('categories').deleteOne({_id:'boards'});
 assert.equal((await staff.request('/admin/products/board-one/restore','POST',{})).status,400);
 await db.collection('categories').insertOne({_id:'boards',name:'Boards',parentId:null,revision:0});
 assert.equal((await staff.request('/admin/products/board-one/restore','POST',{})).status,204);
 const row=await db.collection('products').findOne({_id:'board-one'});assert.deepEqual([row.archived,row.published,row.stock,row.reserved],[false,false,3,1]);
 assert.equal((await staff.request('/admin/products/board-one/restore','POST',{})).status,404);
 assert.equal((await staff.request('/admin/activity?type=product&entity=board-one')).data.total,4);
});
