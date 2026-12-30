import { storeBrowser } from './store-browser.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { importStorefrontCategories } from '../server/dist/catalog/seed.js';

test('public catalogue through Chromium, Vite, Express and MongoDB', async t => {
  const { origin, ctx, connection, page, go } = await storeBrowser(t);
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  await importStorefrontCategories(connection);
  const expected = JSON.parse(await readFile(new URL('../src/data/catalogCategories.json', import.meta.url), 'utf8'));
  const { categories } = await (await ctx.request.get(origin + '/api/categories')).json();
  const identity = rows => rows.map(c => [c.id, c.slug, c.subcategories.map(sub => [sub.id, sub.slug])]);
  assert.deepEqual(identity(categories), identity(expected));
  assert.equal(categories.length, 8);
  assert.equal(categories.flatMap(c => c.subcategories).length, 23);
  await go('/shop');
  await page.getByText('No hardware products found').waitFor();

  const product = (index, published = true) => ({
    _id: 'hardware-' + index, sku: 'HARDWARE-' + index, name: 'Hardware ' + index,
    brandId: index ? 'second' : 'first', brandName: index ? 'Second' : 'First',
    categoryId: index ? 'processors' : 'laptops', subcategoryId: index ? null : 'gaming-laptops',
    priceMinor: 12345 + index, originalPriceMinor: index ? null : 20000, discountPercent: index ? 0 : 38,
    stock: index ? 0 : 4, isFeatured: !index, published, archived: false, allowBackorder: false,
    images: [], attributes: [], shortDescription: '', description: '', warrantyMonths: 0,
    createdAt: new Date(), updatedAt: new Date(),
  });
  await connection.db.collection('products').insertMany([
    ...Array.from({length:25}, (_, i) => product(i)), product(99, false),
  ]);
  const items = page.locator('[data-motion-key]');
  const first = page.getByRole('link', { name: 'Hardware 0', exact: true }).first();
  for (const query of ['q=HARDWARE-0','category=laptops','subcategory=gaming-laptops','brand=first',
    'minPrice=123.45&maxPrice=123.45','deal=true','inStock=true']) {
    await go('/shop?' + query);
    await first.waitFor();
    assert.equal(await items.count(), 1, query);
  }
  await page.getByText('₹123.45', {exact:true}).first().waitFor();
  await go('/shop?sort=price-desc');
  await items.first().waitFor();
  assert.match(await items.first().innerText(), /Hardware 24/);
  assert.equal(await items.count(), 24);
  await page.getByRole('button', {name:'Next',exact:true}).click();
  await first.waitFor();
  assert.equal(new URL(page.url()).searchParams.get('page'), '2');
  assert.equal(await items.count(), 1);
  await page.goBack();
  await items.filter({hasText:'Hardware 24'}).waitFor();
  assert.match(await items.first().innerText(), /Hardware 24/);

  await go('/product/hardware-0');
  await page.getByRole('heading',{name:'Hardware 0',exact:true}).waitFor();
  for (const path of ['/product/hardware-99','/product/missing','/product/INVALID','/product']) {
    await go(path);
    await page.getByText('Product Not Found', {exact:true}).waitFor();
  }
  await page.route('**/api/products/hardware-0', route => route.abort());
  await go('/product/hardware-0');
  await page.getByRole('alert').filter({hasText:'Could not reach the shop'}).waitFor();
  await page.unroute('**/api/products/hardware-0');
  await page.getByRole('button',{name:'Try again'}).click();
  await page.getByRole('heading',{name:'Hardware 0',exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  await go('/categories');
  await page.getByRole('link',{name:/Laptops/}).click();
  await page.getByRole('link',{name:/Gaming Laptops/}).click();
  await page.locator('.m-card-name').first().waitFor();
  assert.deepEqual(await page.locator('.m-card-name').allTextContents(), ['Hardware 0']);
  await page.locator('.m-card-name').click();
  await page.locator('.m-product-info h1').waitFor();
  assert.equal(await page.locator('.m-product-info h1').innerText(), 'Hardware 0');
  assert.deepEqual(failures, []);
});
