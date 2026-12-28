import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { storeBrowser } from './store-browser.mjs';

test('customer cart through desktop, mobile, Vite, Express and MongoDB', async t => {
  const { origin, ctx, connection, page, go } = await storeBrowser(t);
  await connection.db.collection('products').insertOne({
    _id:'cart-board',sku:'CART-BOARD',name:'Cart Board',categoryId:'boards',brandId:'maker',brandName:'Maker',
    priceMinor:12345,originalPriceMinor:null,discountPercent:0,stock:10,published:true,archived:false,
    images:[],attributes:[],warrantyMonths:0,isFeatured:false,shortDescription:'',description:'',
    createdAt:new Date(),updatedAt:new Date(),
  });
  const email='cart@example.test', password=randomBytes(18).toString('hex');
  const headers={Origin:origin};
  const bootstrap=await ctx.request.post(origin+'/api/auth/csrf',{headers:{...headers,'X-CSRF-Bootstrap':'1'}});
  const registered=await ctx.request.post(origin+'/api/auth/register',{headers:{...headers,'X-CSRF-Token':(await bootstrap.json()).csrfToken},
    data:{name:'Cart Customer',email,password}});
  assert.equal(registered.status(),201);
  await go('/cart');
  await page.getByText('Sign in to use your cart').waitFor();
  await go('/login?returnTo=%2Fproduct%2Fcart-board');
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=password]').fill(password);
  await page.locator('.account-ui form button[type=submit]').click();
  await page.getByRole('button',{name:/Add to Cart/i}).first().click();
  const drawer=page.getByRole('dialog',{name:'Shopping Cart'});
  await drawer.getByText('Cart Board',{exact:true}).waitFor();
  await drawer.getByRole('button',{name:'View Cart'}).click();
  await page.reload();
  await page.locator('.cart-item-row').waitFor();
  const other=await ctx.newPage();
  await other.setViewportSize({width:390,height:844});
  await other.goto(origin+'/cart');
  await other.locator('.m-cart-item').waitFor();
  await page.getByRole('button',{name:'Increase quantity of Cart Board'}).click();
  await other.locator('.m-qty span').filter({hasText:'2'}).waitFor();
  await other.getByRole('button',{name:'Remove item'}).click();
  await page.getByText('Your cart is currently empty').waitFor();
  await other.goto(origin+'/product/cart-board');
  await other.getByRole('button',{name:'Add to cart',exact:true}).click();
  await other.waitForURL('**/cart');
  await other.getByRole('button',{name:'Clear Cart'}).click();
  await other.getByText('Your cart is empty',{exact:true}).waitFor();
  await page.route('**/api/cart',route=>route.abort());
  await go('/cart');
  await page.getByRole('button',{name:'Refresh cart'}).waitFor();
  await page.unroute('**/api/cart');
  await page.getByRole('button',{name:'Refresh cart'}).click();
  await page.getByText('Your cart is currently empty').waitFor();
  await other.goto(origin+'/product/cart-board');
  await other.getByRole('button',{name:'Add to cart',exact:true}).click();
  await other.waitForURL('**/cart');
  await other.goto(origin+'/account');
  await other.getByRole('button',{name:'Logout'}).click();
  await page.getByText('Sign in to use your cart').waitFor();
  assert.equal(await page.locator('.cart-item-row').count(),0);
  assert.equal((await ctx.request.get(origin+'/api/cart')).status(),401);
});
