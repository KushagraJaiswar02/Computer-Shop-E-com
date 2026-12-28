import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { storeBrowser } from './store-browser.mjs';
import { importStorefrontCategories } from '../server/dist/catalog/seed.js';

test('gaming landing integrates the catalogue on desktop and mobile', async t => {
  const { origin, ctx, connection, page, go } = await storeBrowser(t);
  await importStorefrontCategories(connection);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const db = connection.db;
  const products = db.collection('products');
  await go('/');
  await page.getByRole('navigation', { name: 'Hero collections' }).getByRole('link', { name: 'Gaming', exact: true }).click();
  await page.waitForURL('**/gaming');
  await page.getByRole('heading', { name: 'BUILT FOR THE NEXT LEVEL.' }).waitFor();
  await page.getByText('No gaming products are classified yet').waitFor();
  assert.equal(await page.locator('.gaming-shortcuts a').count(), 8);
  assert(!await page.evaluate(() => document.body.scrollWidth > window.innerWidth));

  await products.insertOne({
    _id: 'gaming-laptop-test', sku: 'GAMING-LAPTOP-TEST', name: 'Gaming Laptop Test',
    categoryId: 'laptops', subcategoryId: 'gaming-laptops', brandId: 'maker', brandName: 'Maker',
    priceMinor: 12500000, originalPriceMinor: null, discountPercent: 0, stock: 8, reserved: 0,
    published: true, archived: false, images: ['/brand/shop-mark.svg'], attributes: [], warrantyMonths: 12,
    isFeatured: false, allowBackorder: false, shortDescription: 'Test gaming catalogue item', description: '',
    createdAt: new Date(), updatedAt: new Date(),
  });
  await page.reload();
  await page.locator('.gaming-product-grid a[title="Gaming Laptop Test"]').waitFor();
  const bootstrap = await ctx.request.post(origin + '/api/auth/csrf', { headers: { Origin: origin, 'X-CSRF-Bootstrap': '1' } });
  assert.equal(bootstrap.status(), 200);
  const csrf = (await bootstrap.json()).csrfToken;
  const email = 'gaming@example.test', password = randomBytes(24).toString('hex');
  assert.equal((await ctx.request.post(origin + '/api/auth/register', { headers: { Origin: origin, 'X-CSRF-Token': csrf }, data: { name: 'Gaming Buyer', email, password } })).status(), 201);
  assert.equal((await ctx.request.post(origin + '/api/auth/login', { headers: { Origin: origin, 'X-CSRF-Token': csrf }, data: { email, password } })).status(), 200);
  await page.reload();
  await page.locator('.gaming-product-grid').getByRole('button', { name: 'Add Gaming Laptop Test to cart' }).click();
  await page.getByRole('status').filter({ hasText: 'Gaming Laptop Test added to cart' }).waitFor();
  assert.equal((await ctx.request.get(origin + '/api/cart')).status(), 200);
  await page.getByRole('button', { name: 'Close cart drawer' }).click();

  const productLink = page.locator('.gaming-product-grid a[title="Gaming Laptop Test"]');
  await productLink.click();
  await page.waitForURL('**/product/gaming-laptop-test');
  await page.getByRole('heading', { name: 'Gaming Laptop Test' }).waitFor();
  await go('/gaming');
  await page.locator('.gaming-shortcuts').getByRole('link', { name: 'Graphics cards' }).click();
  await page.waitForURL(url => url.pathname === '/shop' && url.searchParams.get('category') === 'graphics-cards');

  await page.setViewportSize({ width: 1440, height: 900 });
  await go('/gaming');
  await page.setViewportSize({ width: 390, height: 844 });
  await go('/shop');
  await page.getByRole('link', { name: 'Gaming', exact: true }).click();
  await page.waitForURL('**/gaming');
  await page.getByRole('link', { name: 'Gaming', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Gaming hardware' }).waitFor();
  assert(!await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth));
  assert.deepEqual(pageErrors, []);
});
