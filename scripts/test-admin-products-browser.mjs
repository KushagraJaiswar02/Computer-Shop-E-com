import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { storeBrowser } from './store-browser.mjs';
import { provisionFirstAdmin } from '../server/dist/auth/provisionAdmin.js';
import { importStorefrontCategories } from '../server/dist/catalog/seed.js';

test('admin products use the storefront database', async t => {
  const { origin,ctx,connection,page,go }=await storeBrowser(t);
  await importStorefrontCategories(connection);
  const password=randomBytes(24).toString('hex');
  await provisionFirstAdmin(connection,{name:'Test Admin',email:'admin@example.test',password});
  const csrf=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'},data:{}});
  const token=(await csrf.json()).csrfToken;
  const login=await ctx.request.post(origin+'/api/auth/login',{headers:{Origin:origin,'X-CSRF-Token':token},data:{email:'admin@example.test',password}});
  assert.equal(login.status(),200);
  await go('/admin/products');
  await page.getByRole('button',{name:'Add product',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Product name').fill('Browser Test GPU');
  await dialog.getByLabel('SKU').fill('BROWSER-TEST-GPU');
  await dialog.getByLabel('Brand name').fill('Example');
  await dialog.getByLabel('Brand identifier').fill('example');
  await dialog.locator('label').filter({hasText:'Category'}).locator('select').first().selectOption('graphics-cards');
  await dialog.locator('label').filter({hasText:'Subcategory'}).locator('select').selectOption('nvidia-geforce');
  await dialog.getByLabel('Selling price (₹)').fill('123.45');
  await dialog.getByLabel('Image URLs').fill('https://example.test/gpu.png');
  await dialog.getByLabel('Specifications').fill('Memory: 16 GB | Hardware');
  await dialog.getByLabel('Initial stock').fill('2');
  await dialog.getByLabel('Publish after creation').check();
  await dialog.getByRole('button',{name:'Save product'}).click();
  await page.getByText('Product created and published.').waitFor();
  const row=page.getByRole('row').filter({hasText:'Browser Test GPU'});
  await row.waitFor();
  const saved=await connection.db.collection('products').findOne({sku:'BROWSER-TEST-GPU'});
  assert.equal(saved.priceMinor,12345);assert.equal(saved.stock,2);assert.equal(saved.published,true);
  assert.equal((await ctx.request.get(origin+'/api/products/'+saved._id)).status(),200);
  await go('/product/'+saved._id);
  await page.getByRole('heading',{name:'Browser Test GPU',exact:true}).waitFor();
  await go('/admin/products');
  await row.waitFor();
  await row.getByRole('button',{name:'Edit'}).click();
  await dialog.getByLabel('Product name').fill('Browser Updated GPU');
  await dialog.getByRole('button',{name:'Save product'}).click();
  await page.getByText('Product updated.').waitFor();
  const publicProduct=(await (await ctx.request.get(origin+'/api/products/'+saved._id)).json()).product;
  assert.equal(publicProduct.name,'Browser Updated GPU');
  assert.deepEqual(publicProduct.images,['https://example.test/gpu.png']);
  assert.deepEqual(publicProduct.attributes,[{name:'Memory',value:'16 GB',group:'Hardware'}]);
  const updated=page.getByRole('row').filter({hasText:'Browser Updated GPU'});
  await updated.getByRole('button',{name:'Unpublish'}).click();
  await page.getByText('Product unpublished.').waitFor();
  assert.equal((await ctx.request.get(origin+'/api/products/'+saved._id)).status(),404);
  await page.setViewportSize({width:390,height:844});
  await page.getByText('Best viewed on desktop').waitFor();
});




