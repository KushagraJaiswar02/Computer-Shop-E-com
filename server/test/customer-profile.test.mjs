import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import {liveDatabase,liveOptions} from './live-database.mjs';
import {createApp} from '../dist/app.js';
import {registerCustomer} from '../dist/auth/service.js';
import {Carts} from '../dist/cart/service.js';
import {Orders} from '../dist/orders/service.js';

test('customer profile and order data are server-authoritative and owner-scoped',liveOptions,async t=>{
  const {env,connection}=await liveDatabase(t),db=connection.db;
  const config={...env,NODE_ENV:'development',FRONTEND_ORIGINS:['http://localhost:5173']},password=randomBytes(24).toString('hex');
  const first=await registerCustomer({name:'First Buyer',email:'first@example.test',password});
  const second=await registerCustomer({name:'Second Buyer',email:'second@example.test',password});
  const app=await createApp(config,connection),server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}/api`;
  function client(){let cookie='',csrf='';return {async request(path,method='GET',body,extra={}){
    const response=await fetch(base+path,{method,headers:{Origin:config.FRONTEND_ORIGINS[0],Cookie:cookie,'X-CSRF-Token':csrf,...(body===undefined?{}:{'Content-Type':'application/json'}),...extra},body:body===undefined?undefined:JSON.stringify(body)});
    if(response.headers.has('set-cookie'))cookie=response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
    const data=response.status===204?null:await response.json();if(data?.csrfToken)csrf=data.csrfToken;return {status:response.status,data};
  }};}
  async function login(client,email){await client.request('/auth/csrf','POST',{}, {'X-CSRF-Bootstrap':'1'});return client.request('/auth/login','POST',{email,password});}
  const owner=client(),other=client(),secondDevice=client(),guest=client();
  assert.equal((await login(owner,'first@example.test')).status,200);assert.equal((await login(other,'second@example.test')).status,200);
  assert.equal((await login(secondDevice,'first@example.test')).status,200);
  assert.equal((await guest.request('/auth/profile','PATCH',{name:'Guest'})).status,403);
  assert.equal((await owner.request('/auth/profile','PATCH',{name:'x'})).status,400);
  assert.equal((await owner.request('/auth/profile','PATCH',{name:'Hacker',role:'admin'})).status,400);
  assert.equal((await owner.request('/auth/profile','PATCH',{name:'Hacker',id:second.id})).status,400);
  assert.equal((await owner.request('/auth/profile','PATCH',{name:'Buyer Updated'},{'X-CSRF-Token':''})).status,403);
  assert.equal((await owner.request('/auth/profile','PATCH',{name:'Buyer Updated'},{Origin:'http://wrong.test'})).status,403);
  const updated=await owner.request('/auth/profile','PATCH',{name:' Buyer Updated '});assert.equal(updated.status,200);assert.equal(updated.data.user.name,'Buyer Updated');
  assert.equal((await secondDevice.request('/auth/me')).data.user.name,'Buyer Updated');
  assert.equal((await other.request('/auth/me')).data.user.name,'Second Buyer');
  for(const forbidden of ['passwordHash','securityVersion','credentialTag'])assert(!JSON.stringify(updated.data).includes(forbidden));
  const now=new Date(),sku='profile-order-product';await db.collection('products').insertOne({_id:sku,sku:'PROFILE-ORDER',name:'Board',categoryId:'boards',priceMinor:10000,stock:3,published:true,archived:false,createdAt:now,updatedAt:now});
  const carts=new Carts(db),orders=new Orders(connection);await carts.set(first.id,sku,1,true);const quote=await orders.preview(first.id);
  const {order}=await orders.checkout(first.id,{checkoutRequestId:randomUUID(),quoteFingerprint:quote.quoteFingerprint,paymentMethod:'online',shippingAddress:{fullName:'First Buyer',street:'Test Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
  await db.collection('razorpayRefunds').insertOne({_id:order.id,paymentId:'pay_Test',amount:10000,status:'processed',createdAt:now,updatedAt:now,nextAttempt:now});
  const detail=await owner.request('/orders/'+order.id);assert.equal(detail.status,200);assert.equal(detail.data.payment.enabled,false);assert.equal(detail.data.payment.refundStatus,'processed');
  assert.equal(detail.data.order.shippingAddress.fullName,'First Buyer');assert.equal((await other.request('/orders/'+order.id)).status,404);
  assert.equal((await owner.request('/orders?page=1&limit=1')).data.total,1);assert.equal((await other.request('/orders?page=1&limit=1')).data.total,0);
  await orders.cancel(order.id,first.id);
  await carts.set(first.id,sku,1,true);const nextQuote=await orders.preview(first.id);
  const next=await orders.checkout(first.id,{checkoutRequestId:randomUUID(),quoteFingerprint:nextQuote.quoteFingerprint,paymentMethod:'online',shippingAddress:{fullName:'First Buyer',street:'Test Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
  const pageOne=await owner.request('/orders?page=1&limit=1'),pageTwo=await owner.request('/orders?page=2&limit=1');
  assert.equal(pageOne.data.total,2);assert.equal(pageTwo.data.total,2);
  assert.deepEqual(new Set([pageOne.data.orders[0].id,pageTwo.data.orders[0].id]),new Set([order.id,next.order.id]));
});
