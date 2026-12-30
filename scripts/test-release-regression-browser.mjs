import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { storeBrowser } from './store-browser.mjs';
import { importStorefrontCategories } from '../server/dist/catalog/seed.js';

test('saved items survive refresh and a partial move keeps the unconfirmed item saved', async t => {
  const { origin, ctx, connection, page, go } = await storeBrowser(t);
  await importStorefrontCategories(connection);
  const now = new Date();
  const products = ['Release GPU', 'Release Board'].map(name => {
    const id = name.toLowerCase().replace(' ', '-');
    return { _id:id, sku:id.toUpperCase(), name, categoryId:'graphics-cards', subcategoryId:null,
      brandId:'maker', brandName:'Maker', priceMinor:10000, originalPriceMinor:null, discountPercent:0,
      stock:5, reserved:0, isFeatured:false, published:true, archived:false, allowBackorder:false,
      images:[], attributes:[], shortDescription:'', description:'', warrantyMonths:0, createdAt:now, updatedAt:now };
  });
  await connection.db.collection('products').insertMany(products);
  const email='release@example.test', password=randomUUID();
  async function auth(action,data) {
    const csrf=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'}});
    return ctx.request.post(origin+'/api/auth/'+action,{
      headers:{Origin:origin,'X-CSRF-Token':(await csrf.json()).csrfToken}, data,
    });
  }
  assert.equal((await auth('register',{name:'Release Customer',email,password})).status(),201);
  assert.equal((await auth('login',{email,password})).status(),200);
  const sessionCheck=Promise.withResolvers();
  await page.route('**/api/auth/me',async route=>{
    await sessionCheck.promise;
    await route.continue();
  });
  try {
    await go('/shop');
    for (const {name} of products) {
      await page.getByRole('button',{name:`Add ${name} to wishlist`}).press('Enter');
      await page.getByRole('button',{name:`Remove ${name} from wishlist`}).waitFor();
      await page.getByRole('button',{name:`Add ${name} to comparison`}).press('Enter');
    }
  } finally {
    sessionCheck.resolve();
  }
  await page.getByRole('button',{name:'Account menu'}).waitFor();
  await page.unroute('**/api/auth/me');
  await page.setViewportSize({width:390,height:844});
  await go('/compare');
  await page.getByText('Your selection is saved in this browser.').waitFor();
  for (const {name} of products) await page.getByRole('button',{name:`Remove ${name} from comparison`}).waitFor();
  await page.setViewportSize({width:1280,height:850});
  await go('/wishlist');
  await page.getByRole('heading',{name:'Saved Hardware (2)'}).waitFor();
  let writes=0;
  await page.route('**/api/cart/items',route=>{
    if (route.request().method()!=='POST' || ++writes!==2) return route.continue();
    return route.fulfill({status:409,json:{error:'The cart changed.'}});
  });
  const moveAll=page.getByRole('button',{name:'Move All In-Stock to Cart'}).and(page.locator(':enabled'));
  await moveAll.waitFor();
  await moveAll.press('Enter');
  await page.getByRole('status').filter({hasText:/1 of 2 items moved/}).waitFor();
  await page.getByRole('heading',{name:'Saved Hardware (1)'}).waitFor();
  assert.equal(writes,2);
  await page.unroute('**/api/cart/items');
  await page.getByRole('button',{name:'Refresh cart'}).click();
  await moveAll.waitFor();
  await moveAll.press('Enter');
  const cart=page.getByRole('dialog',{name:'Shopping Cart'});
  for (const {name} of products) await cart.getByText(name,{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('heading',{name:'Saved Hardware (0)'}).waitFor();
});

test('a failed lazy storefront page keeps navigation and offers a reload', async t => {
  const { page, go } = await storeBrowser(t);
  await page.route(/\/(src\/pages|assets)\/GamingPage[.-]/,route=>route.abort());
  await go('/gaming');
  await page.getByRole('alert').filter({hasText:'This page couldn’t load.'}).waitFor();
  await page.getByRole('button',{name:'Reload page'}).waitFor();
  await page.locator('header').getByRole('link',{name:/home/i}).waitFor();
  await page.unroute(/\/(src\/pages|assets)\/GamingPage[.-]/);
  await page.getByRole('button',{name:'Reload page'}).click();
  await page.getByRole('heading',{level:1}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Reload page'}).count(),0);
});
