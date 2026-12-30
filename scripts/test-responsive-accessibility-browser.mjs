import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { storeBrowser } from './store-browser.mjs';
import { provisionFirstAdmin } from '../server/dist/auth/provisionAdmin.js';
import { registerCustomer } from '../server/dist/auth/service.js';
import { importStorefrontCategories } from '../server/dist/catalog/seed.js';
import { Catalog } from '../server/dist/catalog/service.js';
import { Carts } from '../server/dist/cart/service.js';
import { Orders } from '../server/dist/orders/service.js';

const widths=[320,375,390,430,768,1280];
const viewport=(page,width)=>page.setViewportSize({width,height:width<=430 ? 640 : 850});
const fits=async (page,label)=>{
  const size=await page.evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth}));
  assert.ok(size.content<=size.width+1,`${label} overflows: ${JSON.stringify(size)}`);
};
const focused=locator=>locator.evaluate(element=>document.activeElement===element);
const waitForFocus=(page,locator)=>locator.and(page.locator(':focus')).waitFor({timeout:2000});

test('responsive authentication has visible labels, confirmation and keyboard validation',async t=>{
  const {page,go,connection}=await storeBrowser(t);
  for (const width of widths) {
    await viewport(page,width);
    await go('/login');
    const email=page.getByLabel('Email address',{exact:true});
    await email.waitFor();
    assert.equal(await email.getAttribute('autocomplete'),'email');
    assert.equal(await email.getAttribute('inputmode'),'email');
    assert.equal(await page.getByLabel('Password',{exact:true}).getAttribute('autocomplete'),'current-password');
    await fits(page,`Login ${width}`);
    await go('/register');
    const confirm=page.getByLabel('Confirm password',{exact:true});
    await confirm.waitFor();
    assert.equal(await confirm.getAttribute('autocomplete'),'new-password');
    await fits(page,`Registration ${width}`);
  }
  await viewport(page,320);
  await go('/register');
  const email=page.getByLabel('Email address',{exact:true});
  const password=page.getByLabel('Password',{exact:true});
  const confirm=page.getByLabel('Confirm password',{exact:true});
  const credential=randomUUID();
  await page.getByLabel('Full name',{exact:true}).fill('Responsive Buyer');
  await email.fill('responsive@example.test');
  await password.fill(credential);
  await confirm.fill(credential);
  // Some autofill flows populate DOM values before dispatching an input event.
  await confirm.evaluate(element=>{element.value='different-value';});
  await confirm.press('Enter');
  await page.getByText('Passwords do not match.',{exact:true}).waitFor();
  assert.equal(await confirm.getAttribute('aria-invalid'),'true');
  assert.equal(await confirm.evaluate(element=>document.getElementById(element.getAttribute('aria-describedby')).textContent),'Passwords do not match.');
  assert.equal(await focused(confirm),true);
  assert.equal(await connection.db.collection('users').countDocuments({email:'responsive@example.test'}),0);
  await confirm.fill(credential);
  await confirm.press('Enter');
  await page.getByText('Account created. Sign in, then enter the code we emailed you.',{exact:true}).waitFor();
  assert.equal(await connection.db.collection('users').countDocuments({email:'responsive@example.test'}),1);
});

test('responsive storefront, account routes and mobile filter focus use real catalogue and order data',async t=>{
  const {page,go,origin,ctx,connection}=await storeBrowser(t);
  const {product,order}=await seedShop({origin,ctx,connection});
  for (const width of widths) {
    await viewport(page,width);
    await go('/');
    await page.locator('main').getByRole('heading',{level:1}).waitFor();
    await fits(page,`Home ${width}`);
    await go('/shop');
    await page.locator('main').getByRole('link',{name:product.name,exact:true}).first().waitFor();
    await fits(page,`Catalogue ${width}`);
    await go('/search?q=Viewport');
    await page.locator('main').getByRole('link',{name:new RegExp(product.name)}).first().waitFor();
    await fits(page,`Search ${width}`);
    await go('/product/'+product.slug);
    await page.getByRole('heading',{name:product.name,exact:true}).waitFor();
    await fits(page,`Product ${width}`);
    await go('/cart');
    await page.getByRole('link',{name:/^(Review|Proceed to) checkout$/i}).waitFor();
    await fits(page,`Cart ${width}`);
    await go('/checkout');
    await page.getByLabel('Full name',{exact:true}).waitFor();
    await fits(page,`Checkout ${width}`);
    await go('/account');
    await page.locator('main').getByRole('link',{name:'Orders',exact:true}).waitFor();
    await fits(page,`Account ${width}`);
    await go('/account/orders');
    await page.getByRole('link',{name:/Viewport GPU/}).click();
    await page.getByRole('heading',{name:'Order details'}).waitFor();
    await fits(page,`Order ${width}`);
    assert.ok(page.url().endsWith(order.id));
    await go('/account/profile');
    await page.waitForURL('**/account/details');
    await page.getByRole('heading',{name:'Account details'}).waitFor();
    await go('/account/addresses');
    await page.getByText(/Saved-address management is unavailable/).waitFor();
    await go('/account/requests');
    await page.getByText(/No product requests/).waitFor();
    await go('/account/unrecognized');
    await page.getByRole('heading',{name:'Account page not found'}).waitFor();
    await page.getByRole('link',{name:'Back to account'}).waitFor();
  }
  for (const width of widths.filter(width=>width<768)) {
    await viewport(page,width);
    // Phones keep the filter sheet on category listings; /shop has an inline filter bar.
    await go('/category/graphics-cards/nvidia-geforce');
    const filters=page.getByRole('button',{name:/^Filters/});
    await filters.focus();
    await page.keyboard.press('Enter');
    const dialog=page.getByRole('dialog',{name:'Filters'});
    await dialog.waitFor();
    assert.equal(await dialog.evaluate(root=>root.contains(document.activeElement)),true);
    assert.equal(await filters.evaluate(button=>!!button.closest('[inert]')),true);
    const close=dialog.getByRole('button',{name:'Close dialog'});
    const apply=dialog.getByRole('button',{name:'Show results'});
    await apply.focus();
    await page.keyboard.press('Tab');
    assert.equal(await focused(close),true);
    assert.equal(await close.evaluate(element=>getComputedStyle(element).outlineStyle),'solid');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await focused(apply),true);
    await dialog.getByLabel('In stock',{exact:true}).focus();
    await page.keyboard.press('Space');
    await apply.press('Enter');
    await page.waitForURL('**/category/graphics-cards/nvidia-geforce?inStock=true');
    await dialog.waitFor({state:'detached'});
    await waitForFocus(page,filters);
    await filters.press('Enter');
    await dialog.waitFor();
    assert.equal(await dialog.getByLabel('In stock',{exact:true}).isChecked(),true);
    await dialog.getByLabel('In stock',{exact:true}).uncheck();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    await waitForFocus(page,filters);
    assert.equal(new URL(page.url()).searchParams.get('inStock'),'true');
    assert.equal(new URL(page.url()).hash,'');
    await fits(page,`Filters ${width}`);
  }
});

test('admin operations and dialog focus fit compact and desktop viewports',async t=>{
  const {page,go,origin,ctx,connection}=await storeBrowser(t);
  const {product,order}=await seedShop({origin,ctx,connection});
  for (const width of widths) {
    await viewport(page,width);
    await go('/admin/products');
    const add=page.getByRole('button',{name:'Add product',exact:true});
    await add.waitFor();
    if (width<900) {
      const menu=page.getByRole('button',{name:'Open navigation'});
      await menu.press('Enter');
      const drawer=page.getByRole('dialog',{name:'Admin navigation'});
      await drawer.waitFor();
      assert.equal(await add.evaluate(button=>!!button.closest('[inert]')),true);
      await page.keyboard.press('Escape');
      await drawer.waitFor({state:'hidden'});
      await waitForFocus(page,menu);
    }
    await add.press('Enter');
    const editor=page.getByRole('dialog',{name:'Add product'});
    await editor.waitFor();
    if (width>=900) assert.equal(await page.locator('#admin-sidebar').evaluate(el=>getComputedStyle(el).visibility),'visible');
    assert.equal(await focused(editor.getByLabel('Product name')),true);
    const cancel=editor.getByRole('button',{name:'Cancel',exact:true});
    await cancel.focus();
    // The save bar is sticky, so the focused action is on screen without the form having to scroll to its end.
    if (width<=430) {
      assert.ok(await editor.evaluate(el=>el.scrollHeight>el.clientHeight));
      assert.ok(await cancel.evaluate(button=>{const box=button.getBoundingClientRect();return box.top>=0 && box.bottom<=innerHeight;}));
    }
    await page.keyboard.press('Tab');
    assert.equal(await focused(editor.getByRole('button',{name:'Close dialog'})),true);
    await page.keyboard.press('Escape');
    await editor.waitFor({state:'detached'});
    await waitForFocus(page,add);
    await fits(page,`Admin products ${width}`);
    await go('/admin/categories');
    await page.getByRole('button',{name:'Save category'}).waitFor();
    await fits(page,`Categories ${width}`);
    await go('/admin/inventory/'+product.slug);
    await page.getByRole('button',{name:'Save adjustment'}).waitFor();
    await fits(page,`Inventory detail ${width}`);
    for (const [path,button,heading] of [
      ['/admin/orders','View order',/^Order /],
      ['/admin/customers','View customer',/Customer/],
      ['/admin/payments','View payment',`Payment for order ${order.id}`],
      ['/admin/refunds','View refund','Refund details'],
    ]) {
      await go(path);
      const trigger=page.getByRole('button',{name:button}).first();
      await trigger.focus();
      await trigger.press('Enter');
      const modal=page.getByRole('dialog',{name:heading});
      await modal.waitFor();
      if (path==='/admin/orders') await modal.getByText(/Viewport GPU/).waitFor();
      if (path==='/admin/customers') await modal.getByText('buyer@example.test',{exact:true}).waitFor();
      if (path==='/admin/payments') await modal.getByText(/^Internal .* · Razorpay pay_Responsive/).waitFor();
      await fits(page,`${path} dialog ${width}`);
      assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.keyboard.press('Escape');
      await modal.waitFor({state:'detached'});
      try {
        await waitForFocus(page,trigger);
      } catch (error) {
        throw new Error(`${path} at ${width}px did not restore focus to ${button}. Active element: ${await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,250))}`,{cause:error});
      }
    }
  }
  await viewport(page,320);
  await go('/admin/orders');
  const orderSearch=page.getByRole('textbox',{name:'Search orders'});
  await orderSearch.waitFor();
  await page.getByRole('button',{name:'Search orders'}).click();
  const searchDialog=page.getByRole('dialog',{name:'Search orders'});
  await searchDialog.getByRole('textbox',{name:'Order search'}).fill('no-matching-order');
  await searchDialog.getByRole('button',{name:/Search/}).press('Enter');
  await page.waitForURL('**/admin/orders?q=no-matching-order');
  await page.getByText('No orders match these filters',{exact:true}).waitFor();
  assert.equal(await orderSearch.inputValue(),'no-matching-order');

  await go('/admin/products?action=add');
  const linkedEditor=page.getByRole('dialog',{name:'Add product'});
  await linkedEditor.waitFor();
  await page.waitForURL('**/admin/products');
  await page.keyboard.press('Escape');
  await linkedEditor.waitFor({state:'detached'});

  const error='PaymentReference'.repeat(24);
  await page.route('**/api/admin/payment-exceptions?*',route=>route.fulfill({status:503,json:{error}}));
  await go('/admin/payment-exceptions');
  await page.getByRole('alert').filter({hasText:error}).waitFor();
  await fits(page,'Payment exception failure');
});

async function seedShop({origin,ctx,connection}) {
  const email='admin@example.test',password=randomUUID();
  await importStorefrontCategories(connection);
  const admin=await provisionFirstAdmin(connection,{name:'Responsive Admin',email,password});
  await registerCustomer({name:'Responsive Customer',email:'buyer@example.test',password});
  const catalog=new Catalog(connection);
  const product={slug:'viewport-gpu',name:'Viewport GPU'};
  await catalog.createProduct(admin.id,{...product,sku:'VIEWPORT-GPU',brandId:'viewport',brandName:'Viewport',categoryId:'graphics-cards',
    subcategoryId:null,series:null,priceMinor:10000,originalPriceMinor:null,shortDescription:'',description:'',images:[],attributes:[],
    warrantyMonths:0,isFeatured:true,allowBackorder:false});
  await catalog.adjustStock(admin.id,product.slug,{adjustmentId:randomUUID(),delta:3,reason:'delivery'});
  await catalog.setPublication(admin.id,product.slug,true);
  const carts=new Carts(connection.db),orders=new Orders(connection);
  await carts.set(admin.id,product.slug,1,true);
  const quote=await orders.preview(admin.id);
  const {order}=await orders.checkout(admin.id,{checkoutRequestId:randomUUID(),quoteFingerprint:quote.quoteFingerprint,paymentMethod:'online',
    shippingAddress:{fullName:'Responsive Admin',street:'Test Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789'}});
  await carts.set(admin.id,product.slug,1,true);
  const db=connection.db,now=new Date(), paymentId='pay_Responsive'+'X'.repeat(112), providerOrderId='order_Responsive'+'Y'.repeat(100);
  await db.collection('razorpayOrders').insertOne({_id:order.id,customerId:admin.id,provider:'razorpay-test',providerOrderId,amountMinor:10000,
    currency:'INR',createdAt:now,updatedAt:now,leaseUntil:now});
  await db.collection('razorpayPayments').insertOne({_id:paymentId,internalPaymentId:randomUUID(),shopOrderId:order.id,providerOrderId,
    amountMinor:10000,currency:'INR',providerStatus:'failed',status:'failed',createdAt:now,updatedAt:now});
  await db.collection('razorpayRefunds').insertOne({_id:order.id,paymentId,amount:10000,status:'pending',providerRefundId:'rfnd_Responsive'+'Z'.repeat(100),
    createdAt:now,updatedAt:now,nextAttempt:now});
  const csrf=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'}});
  assert.equal((await ctx.request.post(origin+'/api/auth/login',{headers:{Origin:origin,'X-CSRF-Token':(await csrf.json()).csrfToken},
    data:{email,password}})).status(),200);
  return {product,order};
}
