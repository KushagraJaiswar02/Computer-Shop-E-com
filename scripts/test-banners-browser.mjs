import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { storeBrowser } from './store-browser.mjs';
import { provisionFirstAdmin } from '../server/dist/auth/provisionAdmin.js';

test('admin publishes one banner and a fresh shopper sees the new artwork', async t => {
  const {origin,ctx,connection,page,go} = await storeBrowser(t);
  const password = randomBytes(24).toString('hex');
  const email = 'banners@example.test';
  await provisionFirstAdmin(connection,{name:'Banner Editor',email,password});
  const csrf = await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'},data:{}});
  const login = await ctx.request.post(origin+'/api/auth/login',{headers:{Origin:origin,'X-CSRF-Token':(await csrf.json()).csrfToken},data:{email,password}});
  assert.equal(login.status(),200);
  await go('/admin/banners');
  const edit = page.getByRole('button',{name:'Edit',exact:true});
  await edit.first().waitFor();
  assert.equal(await edit.count(),6);
  await edit.last().click();
  await page.locator('#hero-desktop-file').setInputFiles('public/brand/hero-brands.webp');
  await page.getByText('Use my own uploaded photo or image link.').locator('..').locator('input:checked').waitFor();
  const response = page.waitForResponse(r => r.url().endsWith('/api/admin/banners') && r.request().method()==='PATCH');
  await page.getByRole('button',{name:'Save banner',exact:true}).click();
  assert.equal((await response).status(),200);
  const shopper = await ctx.browser().newContext({reducedMotion:'reduce'});
  try {
    const visitor = await shopper.newPage();
    await visitor.goto(origin);
    await visitor.getByRole('button',{name:/Show Gaming slide/}).click();
    const artwork = visitor.locator('.store-hero .hero-art img');
    await visitor.waitForFunction(()=>document.querySelector('.hero-art img')?.src.startsWith('data:image/jpeg'));
    await artwork.evaluate(img=>img.decode());
    const banner = await visitor.locator('.store-hero').boundingBox();
    const photo = await artwork.boundingBox();
    assert.equal(photo.width,banner.width);
    assert.equal(photo.height,banner.height);
  } finally { await shopper.close(); }
});
