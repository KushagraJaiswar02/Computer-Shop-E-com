import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {Collection,ObjectId} from 'mongodb';
import {liveDatabase,liveOptions} from './live-database.mjs';
import {createApp} from '../dist/app.js';
import {provisionFirstAdmin} from '../dist/auth/provisionAdmin.js';
import {registerCustomer} from '../dist/auth/service.js';
import {User} from '../dist/models/User.js';
import {Orders} from '../dist/orders/service.js';
import {Carts} from '../dist/cart/service.js';
import {randomUUID} from 'node:crypto';

test('customer suspension and session races',liveOptions,async t=>{
  const {env,connection}=await liveDatabase(t);
  const config={...env,NODE_ENV:'development',FRONTEND_ORIGINS:['http://localhost:5173']};
  const password=randomBytes(24).toString('hex');
  const admin=await provisionFirstAdmin(connection,{name:'Test Admin',email:'admin@example.test',password});
  const customer=await registerCustomer({name:'Test Customer',email:'customer@example.test',password});
  const app=await createApp(config,connection);
  const now=new Date(),productId='security-product';
  await connection.db.collection('products').insertOne({_id:productId,sku:'SECURITY',name:'Test product',categoryId:'boards',priceMinor:100,
    stock:2,published:true,archived:false,createdAt:now,updatedAt:now});
  const carts=new Carts(connection.db),orders=new Orders(connection);
  await carts.set(customer.id,productId,1,true);
  const preview=await orders.preview(customer.id);
  const {order}=await orders.checkout(customer.id,{checkoutRequestId:randomUUID(),quoteFingerprint:preview.quoteFingerprint,paymentMethod:'online',
    shippingAddress:{fullName:'Test Customer',street:'Test Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
  const originalOrder=await connection.db.collection('orders').findOne({_id:order.id});
  const paymentRecord={_id:'pay_SecurityFixture',shopOrderId:order.id,status:'failed',createdAt:now};
  await connection.db.collection('razorpayPayments').insertOne(paymentRecord);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}/api`;
  function client(){let cookie='',csrf='';return {get cookie(){return cookie},set cookie(v){cookie=v},async request(path,method='GET',body,extra={}){
    const response=await fetch(base+path,{method,headers:{Origin:config.FRONTEND_ORIGINS[0],Cookie:cookie,'X-CSRF-Token':csrf,
      ...(body===undefined?{}:{'Content-Type':'application/json'}),...extra},body:body===undefined?undefined:JSON.stringify(body)});
    if(response.headers.has('set-cookie'))cookie=response.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
    const data=response.status===204?null:await response.json();if(data?.csrfToken)csrf=data.csrfToken;return {status:response.status,data};
  }};}
  async function login(client,email){await client.request('/auth/csrf','POST',{}, {'X-CSRF-Bootstrap':'1'});return client.request('/auth/login','POST',{email,password});}
  const staff=client(),buyer=client();
  assert.equal((await login(staff,'admin@example.test')).status,200);
  assert.equal((await login(buyer,'customer@example.test')).status,200);
  const suspend=`/admin/customer-security/${customer.id}/suspend`,reactivate=`/admin/customer-security/${customer.id}/reactivate`;
  const beforeCookie=buyer.cookie;
  const beforeSession=await connection.db.collection('sessions').findOne({'session.identity.userId':customer.id});
  assert(beforeSession);
  assert.equal((await buyer.request(suspend,'POST',{reason:'test'})).status,403);
  assert.equal((await buyer.request(reactivate,'POST',{reason:'test'})).status,403);
  assert.equal((await staff.request(`/admin/customer-security/${admin.id}/suspend`,'POST',{reason:'test'})).status,403);
  const adminHash=(await User.findById(admin.id).select('+passwordHash')).passwordHash;
  const otherAdmin=await User.create({name:'Other Admin',email:'other-admin@example.test',passwordHash:adminHash,role:'admin'});
  assert.equal((await staff.request(`/admin/customer-security/${otherAdmin.id}/suspend`,'POST',{reason:'test'})).status,404);
  assert.equal((await staff.request(suspend,'POST',{reason:' '})).status,400);
  assert.equal((await staff.request(suspend,'POST',{reason:'test'}, {'X-CSRF-Token':''})).status,403);
  const pair=await Promise.all([staff.request(suspend,'POST',{reason:'investigation'}),staff.request(suspend,'POST',{reason:'investigation'})]);
  assert(pair.every(r=>r.status===200));assert.equal(pair.filter(r=>r.data.changed).length,1);
  assert.equal((await buyer.request('/auth/me')).status,401);
  const denied=client();assert.equal((await login(denied,'customer@example.test')).status,401);
  await connection.db.collection('sessions').insertOne(beforeSession);
  const racingOld=client();racingOld.cookie=beforeCookie;
  const [firstReturn,secondReturn,oldDuringReturn]=await Promise.all([staff.request(reactivate,'POST',{reason:'resolved'}),
    staff.request(reactivate,'POST',{reason:'resolved'}),racingOld.request('/auth/me')]);
  assert.equal(oldDuringReturn.status,401);
  const returns=[firstReturn,secondReturn];
  assert(returns.every(r=>r.status===200));assert.equal(returns.filter(r=>r.data.changed).length,1);
  // Reinsert the actual old session to model a delayed session write after reactivation.
  await connection.db.collection('sessions').insertOne(beforeSession);
  const stale=client();stale.cookie=beforeCookie;assert.equal((await stale.request('/auth/me')).status,401);
  assert.equal((await login(client(),'customer@example.test')).status,200);
  assert.equal(await connection.db.collection('customerSecurityAudit').countDocuments({targetId:customer.id}),2);
  assert.deepEqual(await connection.db.collection('orders').findOne({_id:order.id}),originalOrder);
  assert.deepEqual(await connection.db.collection('razorpayPayments').findOne({_id:paymentRecord._id}),paymentRecord);

  // Block real session insertion after password verification, then suspend and reactivate.
  const racers=[client(),client()];for(const racer of racers) await racer.request('/auth/csrf','POST',{}, {'X-CSRF-Bootstrap':'1'});
  let release,entered,count=0;const gate=new Promise(resolve=>{release=resolve}),reached=new Promise(resolve=>{entered=resolve});
  const original=Collection.prototype.insertOne;
  const mock=t.mock.method(Collection.prototype,'insertOne',function(doc,...args){
    if(this.collectionName==='sessions' && doc.session?.identity?.userId===customer.id){if(++count===2)entered();return gate.then(()=>original.call(this,doc,...args));}
    return original.call(this,doc,...args);
  });
  const racing=Promise.all(racers.map(racer=>racer.request('/auth/login','POST',{email:'customer@example.test',password})));
  await reached;
  assert.equal((await staff.request(suspend,'POST',{reason:'race test'})).status,200);
  assert.equal((await staff.request(reactivate,'POST',{reason:'race resolved'})).status,200);
  release();assert.deepEqual((await racing).map(result=>result.status),[401,401]);mock.mock.restore();
  for(const racer of racers) assert.equal((await racer.request('/auth/me')).status,401);
  assert.equal((await login(client(),'customer@example.test')).status,200);

  // A failed audit write must roll back both account status and session deletion.
  const safe=client();assert.equal((await login(safe,'customer@example.test')).status,200);
  const failure=t.mock.method(Collection.prototype,'insertOne',function(doc,...args){
    if(this.collectionName==='customerSecurityAudit') throw Error('injected audit failure');
    return original.call(this,doc,...args);
  });
  assert.equal((await staff.request(suspend,'POST',{reason:'failure test'})).status,500);failure.mock.restore();
  assert.equal((await User.findById(customer.id)).isActive,true);
  assert.equal((await safe.request('/auth/me')).status,200);
  await User.collection.updateOne({_id:new ObjectId(customer.id)},{$unset:{securityVersion:''}});
  assert.equal((await safe.request('/auth/me')).status,401);
  const afterLegacy=client();assert.equal((await login(afterLegacy,'customer@example.test')).status,200);
  await User.collection.updateOne({_id:new ObjectId(customer.id)},{$set:{securityVersion:'malformed'}},{bypassDocumentValidation:true});
  assert.equal((await afterLegacy.request('/auth/me')).status,401);
  assert.equal((await login(client(),'customer@example.test')).status,401);
  const production=await createApp({...env,TRUST_PROXY:'127.0.0.1'},connection);
  const prodServer=production.listen(0,'127.0.0.1');await once(prodServer,'listening');
  t.after(()=>new Promise(resolve=>prodServer.close(resolve)));
  const prodBase=`http://127.0.0.1:${prodServer.address().port}/api`;
  const headers={Origin:env.FRONTEND_ORIGINS[0],'X-Forwarded-Proto':'https','Content-Type':'application/json'};
  const bootstrap=await fetch(prodBase+'/auth/csrf',{method:'POST',headers:{...headers,'X-CSRF-Bootstrap':'1'},body:'{}'});
  const bootstrapCookie=bootstrap.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0],bootstrapToken=(await bootstrap.json()).csrfToken;
  const signed=await fetch(prodBase+'/auth/login',{method:'POST',headers:{...headers,Cookie:bootstrapCookie,'X-CSRF-Token':bootstrapToken},
    body:JSON.stringify({email:'admin@example.test',password})});
  assert.equal(signed.status,200);
  const signedCookie=signed.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0],signedToken=(await signed.json()).csrfToken;
  const allowed=await fetch(prodBase+suspend,{method:'POST',headers:{...headers,Cookie:signedCookie,'X-CSRF-Token':signedToken},body:JSON.stringify({reason:'test'})});
  // Suspension works in production, on the server, and ends the customer's access.
  assert.equal(allowed.status,200);
  assert.equal((await User.findById(customer.id)).isActive,false);
  assert.equal((await login(client(),'customer@example.test')).status,401);
});
