import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {storeBrowser} from './store-browser.mjs';
import {registerCustomer} from '../server/dist/auth/service.js';
import {Carts} from '../server/dist/cart/service.js';
import {Orders} from '../server/dist/orders/service.js';

test('profile and order history persist across account refresh',async t=>{
  const {origin,ctx,connection,page,go}=await storeBrowser(t),password=randomBytes(24).toString('hex');
  const customer=await registerCustomer({name:'Browser Buyer',email:'buyer@example.test',password});
  const now=new Date(),sku='browser-profile-product';await connection.db.collection('products').insertOne({_id:sku,sku:'BROWSER-PROFILE',name:'Test Board',categoryId:'boards',priceMinor:10000,stock:2,published:true,archived:false,createdAt:now,updatedAt:now});
  const carts=new Carts(connection.db),orders=new Orders(connection);await carts.set(customer.id,sku,1,true);const quote=await orders.preview(customer.id);
  const {order}=await orders.checkout(customer.id,{checkoutRequestId:randomUUID(),quoteFingerprint:quote.quoteFingerprint,paymentMethod:'online',shippingAddress:{fullName:'Browser Buyer',street:'Test Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
  await orders.acceptVerifiedPayment({orderId:order.id,reference:'synthetic-test-payment',amountMinor:order.totalMinor,currency:'INR'});
  await connection.db.collection('razorpayRefunds').insertOne({_id:order.id,paymentId:'synthetic-test-payment',amount:10000,status:'processed',createdAt:now,updatedAt:now,nextAttempt:now});
  const csrf=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'},data:{}}),token=(await csrf.json()).csrfToken;
  assert.equal((await ctx.request.post(origin+'/api/auth/login',{headers:{Origin:origin,'X-CSRF-Token':token},data:{email:'buyer@example.test',password}})).status(),200);
  await go('/account/details');await page.getByLabel('Full name').fill('Updated Buyer');await page.getByRole('button',{name:'Save profile'}).click();
  await page.getByText('Profile updated.').waitFor();await page.reload();await page.getByLabel('Full name').waitFor();assert.equal(await page.getByLabel('Full name').inputValue(),'Updated Buyer');
  await go('/account/orders');await page.getByRole('link',{name:/Test Board/}).click();await page.getByText('Refunded',{exact:true}).waitFor();await page.getByText(/Order timeline/).waitFor();
  await page.setViewportSize({width:390,height:844});await go('/account/details');await page.getByLabel('Full name').waitFor();assert.equal(await page.getByLabel('Full name').inputValue(),'Updated Buyer');
  await page.getByText(/Saved-address management is unavailable/).waitFor();
});
