import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { storeBrowser } from './store-browser.mjs';

test('desktop COD recovery and mobile online reservation',async t=>{
  const {origin,ctx,connection,page,go}=await storeBrowser(t);
  const api=ctx.request;
  const email='checkout@example.test', password=randomUUID();
  const post=(path,data,token)=>api.post(origin+'/api/'+path,{data,headers:{Origin:origin,'X-CSRF-Token':token}});
  const bootstrap=await api.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'}});
  assert.equal((await api.get(origin+'/api/checkout/preview')).status(),401);
  assert.equal((await api.get(origin+'/api/orders')).status(),401);
  const token=(await bootstrap.json()).csrfToken;
  assert.equal((await post('auth/register',{email,password,name:'Checkout Customer'},token)).status(),201);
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
  const valid={checkoutRequestId:randomUUID(),quoteFingerprint:'0'.repeat(64),paymentMethod:'cod',
    shippingAddress:{fullName:'Test',street:'Main',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}};
  for(const field of ['priceMinor','stock','role','status','paymentStatus','customerId']){
    assert.equal((await post('checkout',{...valid,[field]:1},csrf)).status(),400);
  }
  for(const mobile of [false,true]){
    if(mobile)await page.setViewportSize({width:390,height:844});
    assert.equal((await post('cart/items',{productId:'board',quantity:1},csrf)).status(),200);
    await go('/cart');
    await page.getByRole('link',{name:'Review checkout'}).click();
    await page.getByText('Total ₹123.45',{exact:true}).waitFor();
    for(const [label,value] of Object.entries({'Full name':'Test Buyer','Street address':'1 Main Road',City:'Pune',State:'MH','Postal code':'411001','Phone number':'9123456789'}))
      await page.getByLabel(label,{exact:true}).fill(value);
    if(!mobile){
      let sends=0;
      await page.route('**/api/checkout',async route=>{
        sends++;
        const res=await route.fetch();
        assert.equal(res.status(),201);
        await route.abort('failed');
      });
      await page.getByRole('button',{name:'Place COD order'}).evaluate(button=>{button.click();button.click();});
      await page.getByText('Could not reach the shop.',{exact:false}).waitFor();
      assert.equal(sends,1);
      const created=await db.collection('orders').findOne({});
      assert.equal(created.status,'confirmed');
      const detail=await (await api.get(origin+'/api/orders/'+created._id)).json();
      for(const field of ['_id','requestFingerprint','checkoutRequestId','customerId','paymentReference'])
        assert(!Object.hasOwn(detail.order,field));
      assert.equal((await post('orders/'+created._id+'/confirm',{},csrf)).status(),404);
      await page.unroute('**/api/checkout');
      await page.reload();
      await page.getByRole('button',{name:'Retry checkout'}).click();
      await page.getByRole('heading',{name:'Order confirmed'}).waitFor();
      assert(page.url().endsWith(created._id));
      assert.equal(await db.collection('orders').countDocuments({}),1);
    }else{
      await page.getByLabel('Online payment',{exact:true}).check();
      await page.getByText('Online payment is unavailable.',{exact:false}).waitFor();
      await page.getByRole('button',{name:'Reserve for online payment'}).click();
      await page.getByText('No payment has been collected.',{exact:false}).waitFor();
      await page.reload();
      await page.getByText('Payment · Online · pending',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Cancel order'}).click();
      await page.getByText('Order status · cancelled').waitFor();
      assert.equal((await db.collection('products').findOne({_id:'board'})).reserved,1);
    }
  }
  await db.collection('users').updateOne({email},{$set:{role:'admin'}});
  const adminList=await api.get(origin+'/api/admin/orders?limit=1');
  assert.equal(adminList.status(),200);
  const list=await adminList.json();
  assert.equal(list.total,2);assert.equal(list.orders.length,1);
  const cod=await db.collection('orders').findOne({paymentMethod:'cod'});
  const url=origin+'/api/admin/orders/'+cod._id+'/status';
  assert.equal((await api.patch(url,{data:{action:'processing'},headers:{Origin:origin}})).status(),403);
  assert.equal((await api.patch(url,{data:{action:'processing'},headers:{Origin:origin,'X-CSRF-Token':csrf}})).status(),200);
});
