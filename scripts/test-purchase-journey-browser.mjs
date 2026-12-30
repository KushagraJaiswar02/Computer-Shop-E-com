import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import {storeBrowser} from './store-browser.mjs';

test('cart duplicate clicks and uncertain payment verification remain unpaid',async t=>{
 const secret=randomBytes(32).toString('hex'),providerOrder='order_Check',providerPayment='pay_Check';
 const connect=()=>({orders:{create:async request=>({...request,id:providerOrder})},payments:{fetch:async()=>({id:providerPayment,order_id:providerOrder,amount:12345,currency:'INR',status:'captured'})}});
 const {origin,ctx,connection,page,go}=await storeBrowser(t,{RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_browser',RAZORPAY_KEY_SECRET:secret,RAZORPAY_WEBHOOK_SECRET:randomBytes(32).toString('hex')},connect);
 const bootstrap=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'}}),headers={Origin:origin,'X-CSRF-Token':(await bootstrap.json()).csrfToken};
 const login={email:'journey@example.test',password:randomUUID()};assert.equal((await ctx.request.post(origin+'/api/auth/register',{headers,data:{...login,name:'Buyer'}})).status(),201);await connection.db.collection('users').updateOne({email:login.email},{$set:{emailVerified:true}});const auth=await ctx.request.post(origin+'/api/auth/login',{headers,data:login});headers['X-CSRF-Token']=(await auth.json()).csrfToken;
 await connection.db.collection('products').insertOne({_id:'part',sku:'PART',name:'Part',categoryId:'boards',priceMinor:12345,stock:2,published:true,archived:false,createdAt:new Date(),updatedAt:new Date(),brandId:'maker',brandName:'Maker',images:[],attributes:[],warrantyMonths:0,discountPercent:0,shortDescription:'',description:''});
 let writes=0;await page.route('**/api/cart/items',async route=>{if(route.request().method()==='POST'){writes++;await new Promise(resolve=>setTimeout(resolve,300));}await route.continue();});
 await go('/product/part');const add=page.getByRole('button',{name:/Add to Cart/i}).first();await add.waitFor();await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent?.includes('Add to Cart')&&!b.disabled));await add.evaluate(b=>{b.click();b.click();});await page.getByRole('dialog',{name:'Shopping Cart'}).getByText('Part',{exact:true}).waitFor();assert.equal(writes,1);
 const cart=await (await ctx.request.get(origin+'/api/cart')).json();assert.equal(cart.items[0].quantity,1);
 await page.route('https://checkout.razorpay.com/v1/checkout.js',route=>route.fulfill({contentType:'application/javascript',body:`window.Razorpay=class {constructor(options){window.paymentOptions=options}open(){window.popupOpened=true}on(){}close(){}}`}));
 await page.getByRole('button',{name:'View Cart'}).click();await page.getByRole('link',{name:/^(Review|Proceed to) checkout$/i}).click();
 for(const [label,value] of Object.entries({'Full name':'Test Buyer','Street address':'1 Main Road',City:'Pune',State:'MH','Pincode (Postal code)':'411001','Phone number':'9123456789'}))await page.getByLabel(label,{exact:true}).fill(value);
 await page.getByRole('button',{name:'Pay with Razorpay'}).click();await page.waitForFunction(()=>window.popupOpened===true);
 let verifies=0;await page.route('**/payment/verify',route=>{verifies++;return route.abort('failed')});
 const response={razorpay_order_id:providerOrder,razorpay_payment_id:providerPayment,razorpay_signature:createHmac('sha256',secret).update(providerOrder+'|'+providerPayment).digest('hex')};
 await page.evaluate(result=>{window.paymentOptions.handler(result);window.paymentOptions.handler(result)},response);
 await page.getByText('Payment verification is uncertain.',{exact:false}).waitFor();assert.equal(verifies,1);
 const stored=await connection.db.collection('orders').findOne({});assert.equal(stored.paymentStatus,'pending');assert.equal(stored.status,'awaiting_payment');
 assert.equal(await page.getByRole('button',{name:'Pay with Razorpay'}).isDisabled(),true);
 await page.reload();await page.getByText('Online · pending').waitFor();
});

test('tablet checkout rejects stale prices and insufficient inventory',async t=>{
 const {origin,ctx,connection,page,go}=await storeBrowser(t);await page.setViewportSize({width:768,height:900});
 const bootstrap=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'}}),headers={Origin:origin,'X-CSRF-Token':(await bootstrap.json()).csrfToken};
 const login={email:'stale@example.test',password:randomUUID()};assert.equal((await ctx.request.post(origin+'/api/auth/register',{headers,data:{...login,name:'Buyer'}})).status(),201);await connection.db.collection('users').updateOne({email:login.email},{$set:{emailVerified:true}});const auth=await ctx.request.post(origin+'/api/auth/login',{headers,data:login});headers['X-CSRF-Token']=(await auth.json()).csrfToken;
 await connection.db.collection('products').insertOne({_id:'stale-part',sku:'STALE',name:'Stale Part',categoryId:'boards',priceMinor:10000,stock:2,published:true,archived:false,createdAt:new Date(),updatedAt:new Date(),brandId:'maker',brandName:'Maker',images:[],attributes:[],warrantyMonths:0,discountPercent:0,shortDescription:'',description:''});
 assert.equal((await ctx.request.post(origin+'/api/cart/items',{headers,data:{productId:'stale-part',quantity:1,expectedRevision:0}})).status(),200);
 await go('/checkout');await page.locator('aside strong.price').filter({hasText:/^₹100$/}).waitFor();
 for(const [label,value] of Object.entries({'Full name':'Test Buyer','Street address':'1 Main Road',City:'Pune',State:'MH','Pincode (Postal code)':'411001','Phone number':'bad'}))await page.getByLabel(label,{exact:true}).fill(value);
 await page.getByRole('button',{name:'Continue to payment setup'}).click();await page.getByText('Enter a valid phone number.').waitFor();assert.equal(await connection.db.collection('orders').countDocuments(),0);
 await page.getByLabel('Phone number',{exact:true}).fill('9123456789');await connection.db.collection('products').updateOne({_id:'stale-part'},{$set:{priceMinor:15000}});
 await page.getByRole('button',{name:'Continue to payment setup'}).click();await page.getByText('Cart or price changed. Review the new quote.').waitFor();await page.locator('aside strong.price').filter({hasText:/^₹150$/}).waitFor();assert.equal(await connection.db.collection('orders').countDocuments(),0);
 await connection.db.collection('products').updateOne({_id:'stale-part'},{$set:{stock:0}});await page.getByRole('button',{name:'Refresh review'}).click();await page.getByText(/^(Stale Part|stale-part) · Insufficient stock$/).waitFor();assert.equal(await page.getByRole('button',{name:'Continue to payment setup'}).count(),0);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});
