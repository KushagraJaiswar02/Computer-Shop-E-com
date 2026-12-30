import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { storeBrowser } from './store-browser.mjs';

test('Razorpay window dismissal, failure and lost verification response recover the same order',async t=>{
  const secret=randomBytes(32).toString('hex'), providerOrder='order_Browser', providerPayment='pay_Browser';
  let creates=0;
  const connect=()=>({orders:{create:async request=>{creates++;return {...request,id:providerOrder};}},
    payments:{fetch:async()=>({id:providerPayment,order_id:providerOrder,amount:12345,currency:'INR',status:'captured'})}});
  const {origin,ctx,connection,page,go}=await storeBrowser(t,{RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_browser',
    RAZORPAY_KEY_SECRET:secret,RAZORPAY_WEBHOOK_SECRET:randomBytes(32).toString('hex')},connect);
  page.setDefaultNavigationTimeout(60000);
  const bootstrap=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'}});
  const headers={Origin:origin,'X-CSRF-Token':(await bootstrap.json()).csrfToken};
  const login={email:'payment@example.test',password:randomUUID()};
  await ctx.request.post(origin+'/api/auth/register',{headers,data:{...login,name:'Payment Buyer'}});
  await connection.db.collection('users').updateOne({email:login.email},{$set:{emailVerified:true}});
  const auth=await ctx.request.post(origin+'/api/auth/login',{headers,data:login});
  headers['X-CSRF-Token']=(await auth.json()).csrfToken;
  await connection.db.collection('products').insertOne({_id:'board',sku:'Board',name:'Board',categoryId:'boards',priceMinor:12345,
    stock:1,published:true,archived:false,createdAt:new Date(),updatedAt:new Date(),brandId:'maker',brandName:'Maker',images:[],
    attributes:[],warrantyMonths:0,discountPercent:0,shortDescription:'',description:''});
  await ctx.request.post(origin+'/api/cart/items',{headers,data:{productId:'board',quantity:1,expectedRevision:0}});
  await page.route('https://checkout.razorpay.com/v1/checkout.js',route=>route.fulfill({contentType:'application/javascript',
    body:`window.Razorpay=class {constructor(options){this.options=options;window.testPopup=this;}open(){window.opens=(window.opens||0)+1;}on(_,cb){this.fail=cb;}close(){this.options.modal.ondismiss();}}`}));
  await go('/checkout');
  for(const [label,value] of Object.entries({'Full name':'Test Buyer','Street address':'1 Main Road',City:'Pune',State:'MH','Pincode (Postal code)':'411001','Phone number':'9123456789'}))
    await page.getByLabel(label,{exact:true}).fill(value);
  await page.getByRole('button',{name:'Pay with Razorpay'}).evaluate(b=>{b.click();b.click();});
  await page.waitForFunction(()=>window.opens===1);
  const second=await ctx.browser().newContext();
  t.after(()=>second.close());
  const secondBootstrap=await second.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'}});
  const secondLogin=await second.request.post(origin+'/api/auth/login',{
    headers:{Origin:origin,'X-CSRF-Token':(await secondBootstrap.json()).csrfToken},data:login,
  });
  assert.equal(secondLogin.status(),200);
  const existing=await connection.db.collection('razorpayOrders').findOne({});
  const competing=await second.request.post(origin+'/api/orders/'+existing._id+'/payment',{
    headers:{Origin:origin,'X-CSRF-Token':(await secondLogin.json()).csrfToken},data:{operationId:randomUUID()},
  });
  assert.equal(competing.status(),409);
  assert.equal((await connection.db.collection('razorpayOrders').findOne({_id:existing._id})).launchId,existing.launchId);
  await second.route('**/*', route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  const otherPage=await second.newPage();
  await otherPage.goto(origin+'/account/orders/'+existing._id,{waitUntil:'domcontentloaded',timeout:45000});
  await otherPage.getByRole('button',{name:'Pay with Razorpay'}).click();
  await otherPage.getByText('Another tab or session cannot start a competing payment.',{exact:false}).waitFor();
  assert.equal(await otherPage.getByRole('button',{name:'Pay with Razorpay'}).isDisabled(),true);
  await otherPage.close();
  await page.evaluate(()=>window.testPopup.close());
  await page.getByText('Payment window closed.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Cancel order'}).click();
  await page.getByText('Cancellation is unavailable while payment may still be processing.',{exact:false}).waitFor();
  assert.equal((await connection.db.collection('orders').findOne({_id:existing._id})).status,'awaiting_payment');
  let attempts=0;
  await page.route('**/payment',route=>{
    attempts++;
    assert.equal(route.request().postDataJSON().operationId,existing.operationId);
    return attempts===1 ? route.fulfill({status:503,json:{error:'Payment is being reconciled. Refresh the order and retry.'}}) : route.continue();
  });
  await page.getByRole('button',{name:'Pay with Razorpay'}).click();
  await page.getByText('Payment status unresolved',{exact:true}).waitFor();
  assert.equal(await page.getByText('Payment successful',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Pay with Razorpay'}).click();
  await page.waitForFunction(()=>window.opens===2);
  await page.evaluate(()=>window.testPopup.fail());
  await page.getByText('Payment attempt failed.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Pay with Razorpay'}).click();
  await page.waitForFunction(()=>window.opens===3);
  await page.route('**/payment/verify',async route=>{
    const res=await route.fetch();assert.equal(res.status(),200);await route.abort('failed');
  });
  await page.evaluate(result=>window.testPopup.options.handler(result),{razorpay_order_id:providerOrder,razorpay_payment_id:providerPayment,
    razorpay_signature:createHmac('sha256',secret).update(providerOrder+'|'+providerPayment).digest('hex')});
  await page.getByRole('heading',{name:'Order confirmed'}).waitFor();
  await page.getByText('Payment successful',{exact:true}).waitFor();
  assert.equal(creates,1);
  assert.equal(attempts,3);
  assert.equal(await connection.db.collection('orders').countDocuments({}),1);
});

test('online checkout recovery on desktop and mobile',async t=>{
  const {origin,ctx,connection,page,go}=await storeBrowser(t);
  const api=ctx.request;
  const email='checkout@example.test', password=randomUUID();
  const post=async(path,data,token)=>{if(path==='cart/items'){const cart=await (await api.get(origin+'/api/cart')).json();data={...data,expectedRevision:cart.revision};}return api.post(origin+'/api/'+path,{data,headers:{Origin:origin,'X-CSRF-Token':token}});};
  const bootstrap=await api.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'}});
  assert.equal((await api.get(origin+'/api/checkout/preview')).status(),401);
  assert.equal((await api.get(origin+'/api/orders')).status(),401);
  const token=(await bootstrap.json()).csrfToken;
  assert.equal((await post('auth/register',{email,password,name:'Checkout Customer'},token)).status(),201);
  await connection.db.collection('users').updateOne({email},{$set:{emailVerified:true}});
  const login=await post('auth/login',{email,password},token);
  assert.equal(login.status(),200);
  const csrf=(await login.json()).csrfToken;
  const db=connection.db;
  await db.collection('products').insertOne({_id:'board',sku:'BOARD',name:'Test Board',categoryId:'boards',
    priceMinor:12345,stock:4,published:true,archived:false,createdAt:new Date(),updatedAt:new Date(),
    brandId:'maker',brandName:'Maker',images:[],attributes:[],warrantyMonths:0,discountPercent:0,isFeatured:false,
    shortDescription:'',description:''});
  assert.equal((await post('checkout',{},'')).status(),403);
  assert.equal((await api.post(origin+'/api/checkout',{headers:{Origin:'https://other.example','X-CSRF-Token':csrf},data:{}})).status(),403);
  assert.equal((await api.get(origin+'/api/admin/orders')).status(),403);
  const valid={checkoutRequestId:randomUUID(),quoteFingerprint:'0'.repeat(64),paymentMethod:'online',
    shippingAddress:{fullName:'Test',street:'Main',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}};
  assert.equal((await post('checkout',{...valid,paymentMethod:'cod'},csrf)).status(),400);
  assert.equal((await post('checkout',{...valid,paymentMethod:undefined},csrf)).status(),400);
  for(const field of ['priceMinor','stock','role','status','paymentStatus','customerId']){
    assert.equal((await post('checkout',{...valid,[field]:1},csrf)).status(),400);
  }
  let checkoutWrites=0;
  await page.route('**/api/checkout',route=>{checkoutWrites++;return route.continue();});
  const owner=(await (await api.get(origin+'/api/auth/me')).json()).user.id;
  await page.addInitScript(({key})=>{
    if (sessionStorage.getItem('test-block-checkout')==='true') {
      const original=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k===key) throw new DOMException('fixture quota','QuotaExceededError');
        return original.call(this,k,v);
      };
    }
    if (sessionStorage.getItem('test-deny-checkout')==='true') {
      const original=Storage.prototype.getItem;
      Storage.prototype.getItem=function(k){
        if(k===key) throw new DOMException('fixture blocked','SecurityError');
        return original.call(this,k);
      };
    }
  },{key:'compshop.checkout.'+owner});
  await go('/checkout');
  await page.evaluate(owner=>sessionStorage.setItem('compshop.checkout.'+owner,'{"shippingAddress":true}'),owner);
  await page.reload();
  await page.getByText('This tab has an unreadable saved checkout.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Clear unreadable draft after checking orders'}).click();
  await page.evaluate(()=>sessionStorage.setItem('test-deny-checkout','true'));
  await page.reload();
  await page.getByText('This browser is blocking checkout storage.',{exact:false}).waitFor();
  await page.evaluate(()=>{
    sessionStorage.removeItem('test-deny-checkout');
    sessionStorage.setItem('test-block-checkout','true');
  });
  assert.equal((await post('cart/items',{productId:'board',quantity:1},csrf)).status(),200);
  await page.reload();
  for(const [label,value] of Object.entries({'Full name':'Test Buyer','Street address':'1 Main Road',City:'Pune',State:'MH','Pincode (Postal code)':'411001','Phone number':'9123456789'}))
    await page.getByLabel(label,{exact:true}).fill(value);
  await page.getByRole('button',{name:'Continue to payment setup'}).click();
  await page.getByText('No order request was sent.',{exact:false}).waitFor();
  assert.equal(checkoutWrites,0);
  assert.equal(await db.collection('orders').countDocuments({}),0);
  const initialCart=await (await api.get(origin+'/api/cart')).json();
  assert.equal((await api.delete(origin+'/api/cart',{headers:{Origin:origin,'X-CSRF-Token':csrf},data:{expectedRevision:initialCart.revision}})).status(),200);
  await page.evaluate(()=>sessionStorage.removeItem('test-block-checkout'));
  await page.unroute('**/api/checkout');
  for(const mobile of [false,true]){
    if(mobile)await page.setViewportSize({width:390,height:844});
    assert.equal((await post('cart/items',{productId:'board',quantity:1},csrf)).status(),200);
    await go('/cart');
    await page.getByRole('link',{name:/^(Review|Proceed to) checkout$/i}).click();
    await page.locator('aside strong.price').filter({hasText:/^₹123.45$/}).waitFor();
    for(const [label,value] of Object.entries({'Full name':'Test Buyer','Street address':'1 Main Road',City:'Pune',State:'MH','Pincode (Postal code)':'411001','Phone number':'9123456789'}))
      await page.getByLabel(label,{exact:true}).fill(value);
    if(!mobile){
      let sends=0;
      await page.route('**/api/checkout',async route=>{
        sends++;
        const res=await route.fetch();
        assert.equal(res.status(),201);
        await route.abort('failed');
      });
      await page.getByRole('button',{name:'Continue to payment setup'}).evaluate(button=>{button.click();button.click();});
      await page.getByText('Could not reach the shop.',{exact:false}).waitFor();
      assert.equal(sends,1);
      const created=await db.collection('orders').findOne({});
      assert.equal(created.status,'awaiting_payment');
      assert.equal(created.paymentMethod,'online');
      const detail=await (await api.get(origin+'/api/orders/'+created._id)).json();
      for(const field of ['_id','requestFingerprint','checkoutRequestId','customerId','paymentReference'])
        assert(!Object.hasOwn(detail.order,field));
      assert.equal((await post('orders/'+created._id+'/confirm',{},csrf)).status(),404);
      await page.unroute('**/api/checkout');
      await page.reload();
      let recoveredRequest;
      await page.route('**/api/checkout',route=>{
        recoveredRequest=route.request().postDataJSON().checkoutRequestId;
        return route.fulfill({status:503,json:{error:'Checkout temporarily unavailable.'}});
      });
      await page.getByRole('button',{name:'Retry checkout'}).click();
      await page.getByText('The order outcome is unknown.',{exact:false}).waitFor();
      assert.equal(recoveredRequest,created.checkoutRequestId);
      await page.unroute('**/api/checkout');
      await page.getByRole('button',{name:'Retry checkout'}).click();
      await page.getByText('Online · pending',{exact:true}).waitFor();
      assert(page.url().endsWith(created._id));
      assert.equal(await db.collection('orders').countDocuments({}),1);
      assert.equal((await post('orders/'+created._id+'/cancel',{},csrf)).status(),200);
      const currentCart=await (await api.get(origin+'/api/cart')).json();
      assert.equal((await api.delete(origin+'/api/cart',{headers:{Origin:origin,'X-CSRF-Token':csrf},data:{expectedRevision:currentCart.revision}})).status(),200);
    }else{
      await page.evaluate(owner=>{
        const remove=Storage.prototype.removeItem;
        Storage.prototype.removeItem=function(key){
          if(key==='compshop.checkout.'+owner) throw new DOMException('fixture cleanup blocked','SecurityError');
          return remove.call(this,key);
        };
      },owner);
      await page.getByText('Online payment integration is not available yet.',{exact:false}).waitFor();
      const checkoutResponse=page.waitForResponse(response=>response.url().endsWith('/api/checkout')&&response.request().method()==='POST');
      await page.getByRole('button',{name:'Continue to payment setup'}).evaluate(button=>button.click());
      const response=await checkoutResponse;
      assert.equal(response.status(),201,await response.text());
      await page.waitForURL('**/order-confirmation/**');
      await page.getByText('Your order is saved. This tab could not clear the old checkout draft.',{exact:false}).waitFor();
      await page.getByText('Online · pending',{exact:true}).waitFor();
      await page.reload();
      await page.getByText('Online · pending',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Cancel order'}).click();
      await page.getByText('Payment cancelled',{exact:true}).waitFor();
      const product=await db.collection('products').findOne({_id:'board'});
      assert.equal(product.stock,4);
      assert.equal(product.reserved,0);
    }
  }
  await db.collection('users').updateOne({email},{$set:{role:'admin'}});
  const adminList=await api.get(origin+'/api/admin/orders?limit=1');
  assert.equal(adminList.status(),200);
  const list=await adminList.json();
  assert.equal(list.total,2);assert.equal(list.orders.length,1);
  const order=await db.collection('orders').findOne({paymentMethod:'online'});
  const url=origin+'/api/admin/orders/'+order._id+'/status';
  assert.equal((await api.patch(url,{data:{action:'processing'},headers:{Origin:origin,'X-CSRF-Token':csrf}})).status(),409);
  assert.equal((await api.patch(url,{data:{action:'cash_collected'},headers:{Origin:origin,'X-CSRF-Token':csrf}})).status(),400);
});
