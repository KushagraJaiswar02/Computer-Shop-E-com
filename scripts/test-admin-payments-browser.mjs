import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { storeBrowser } from './store-browser.mjs';
import { provisionFirstAdmin } from '../server/dist/auth/provisionAdmin.js';

test('admin can inspect stored payment, refund and exception records',async t=>{
  const {origin,ctx,connection,page,go}=await storeBrowser(t);
  const password=randomBytes(24).toString('hex');
  await provisionFirstAdmin(connection,{name:'Test Admin',email:'admin@example.test',password});
  const id=randomUUID(),now=new Date(),db=connection.db;
  await db.collection('razorpayOrders').insertOne({_id:id,customerId:randomBytes(12).toString('hex'),provider:'razorpay-test',providerOrderId:'order_Browser1',amountMinor:12000,currency:'INR',createdAt:now,updatedAt:now,leaseUntil:now});
  await db.collection('razorpayPayments').insertOne({_id:'pay_Browser1',internalPaymentId:randomUUID(),shopOrderId:id,providerOrderId:'order_Browser1',amountMinor:12000,currency:'INR',providerStatus:'captured',status:'reconciliation',createdAt:now,updatedAt:now});
  await db.collection('razorpayRefunds').insertOne({_id:id,paymentId:'pay_Browser1',amount:12000,status:'pending',providerRefundId:'rfnd_Browser1',createdAt:now,updatedAt:now,nextAttempt:now});
  const csrf=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'},data:{}}),token=(await csrf.json()).csrfToken;
  assert.equal((await ctx.request.post(origin+'/api/auth/login',{headers:{Origin:origin,'X-CSRF-Token':token},data:{email:'admin@example.test',password}})).status(),200);
  await go('/admin/payments');await page.getByRole('row').filter({hasText:'pay_Browser1'}).waitFor();
  await page.getByRole('button',{name:'View payment'}).click();
  const dialog=page.getByRole('dialog');await dialog.getByText(/Razorpay pay_Browser1/).waitFor();
  await dialog.getByRole('button',{name:'Close dialog'}).click();
  await go('/admin/refunds');await page.getByRole('row').filter({hasText:'rfnd_Browser1'}).waitFor();
  await page.getByRole('button',{name:'View refund'}).click();await page.getByRole('dialog').getByText(/Refund processing/).waitFor();
  for (const [status,expected,lastFailureAt] of [
    ['requested','Refund queued'], ['pending','Refund processing · outcome unconfirmed',now],
    ['processed','Refunded'], ['failed','Refund failed'],
  ]) {
    await db.collection('razorpayRefunds').updateOne({_id:id},{$set:{status,...(lastFailureAt && {lastFailureAt})}});
    await go('/admin/refunds');
    await page.getByRole('row').filter({hasText:'rfnd_Browser1'}).getByText(expected,{exact:true}).waitFor();
  }
  await db.collection('razorpayOrders').updateOne({_id:id},{$set:{paymentCheckOutcome:'mismatch'}});
  await page.route('**/api/admin/payment-exceptions?*',async route=>{
    const response=await route.fetch();
    const json=await response.json();
    json.exceptions[0].issues.push('constructor');
    await route.fulfill({response,json});
  });
  await go('/admin/payment-exceptions');await page.getByText(/Associated shop order is missing/).waitFor();
  await page.getByText(/Refund needs follow-up/).waitFor();
  await page.getByText('Provider records did not match the shop payment details.',{exact:false}).waitFor();
  await page.getByText('Unrecognized check result. Review the technical code.',{exact:false}).waitFor();
  await page.getByText('constructor',{exact:true}).waitFor();
  await page.unroute('**/api/admin/payment-exceptions?*');

  // Two notifications for a payment this shop never took: one card, and no link to an order that is not there.
  const event={provider:'razorpay',providerPaymentId:'pay_Elsewhere',providerOrderId:'order_Elsewhere',amountMinor:45000,currency:'INR'};
  await db.collection('razorpayEvents').insertMany(['authorized','captured'].map(status=>({_id:'evt_'+status,digest:status,event:{...event,status},status:'retry',tries:9,createdAt:now,updatedAt:now})));
  // And a checkout whose order does exist.
  const real=randomUUID();
  await db.collection('orders').insertOne({_id:real,customerId:randomBytes(12).toString('hex'),status:'expired',paymentStatus:'expired',paymentMethod:'online',currency:'INR',
    items:[{productId:'p',sku:'P',name:'Linked Product',quantity:1,unitPriceMinor:12000,lineTotalMinor:12000}],subtotalMinor:12000,totalMinor:12000,createdAt:now,updatedAt:now,
    reservation:{state:'released',expiresAt:null},shippingAddress:{fullName:'Linked Customer',phone:'9123456789',street:'1 Road',city:'Pune',state:'MH',postalCode:'411001'}},{bypassDocumentValidation:true});
  await db.collection('razorpayOrders').insertOne({_id:real,customerId:randomBytes(12).toString('hex'),provider:'razorpay-test',providerOrderId:'order_Linked',amountMinor:12000,currency:'INR',createdAt:now,updatedAt:now,leaseUntil:now,paymentCheckOutcome:'unresolved'});
  for (const width of [1280,375]) {
    await page.setViewportSize({width,height:850});
    await go('/admin/payment-exceptions');
    const stray=page.getByRole('article').filter({hasText:'pay_Elsewhere'});
    await stray.getByText('No matching order in this shop').waitFor();
    assert.equal(await stray.count(),1);
    await stray.getByText('2 notifications').waitFor();
    assert.equal(await stray.getByRole('link',{name:/View order/}).count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`exceptions overflow at ${width}`);
    if (process.env.SHOTS) await page.screenshot({path:`${process.env.SHOTS}/exceptions-${width}.png`,fullPage:true});
    await page.getByRole('article').filter({hasText:'order_Linked'}).getByRole('link',{name:/View order/}).click();
    await page.getByRole('dialog').getByText('Linked Product').first().waitFor();
  }
});
