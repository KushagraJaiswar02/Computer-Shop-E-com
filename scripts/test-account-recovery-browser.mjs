import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { storeBrowser } from './store-browser.mjs';
import { provisionFirstAdmin } from '../server/dist/auth/provisionAdmin.js';

const mailbox = () => { const sent = []; return { sent, async send(message) { sent.push(message); } }; };
const until = async check => { for (let i = 0; i < 200; i++) { const value = await check(); if (value) return value; await new Promise(r => setTimeout(r, 50)); } throw new Error('Timed out'); };
const code = message => /^\d{6}$/m.exec(message.text)[0];
const fits = async page => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling at ' + page.url());

test('register, confirm the email, check out, and reset a forgotten password', async t => {
  const mail = mailbox(), { page, go, connection } = await storeBrowser(t, {}, undefined, mail);
  const email = 'asha@example.test', password = randomBytes(9).toString('hex'), next = password + 'Z';
  await connection.db.collection('products').insertOne({ _id: 'board', sku: 'BOARD', name: 'Test Board', categoryId: 'boards', priceMinor: 12345, stock: 4, published: true, archived: false,
    createdAt: new Date(), updatedAt: new Date(), brandId: 'maker', brandName: 'Maker', images: [], attributes: [], warrantyMonths: 0, discountPercent: 0, shortDescription: '', description: '' });
  await go('/register');
  await page.getByLabel('Full name').fill('Asha Rao'); await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password); await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByText('Account created.', { exact: false }).waitFor();
  await page.getByLabel('Password', { exact: true }).fill(password); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Confirm your email' }).waitFor();

  // Skipping is allowed, but checkout explains what is missing instead of failing.
  await go('/product/board'); await page.getByRole('button', { name: /Add to Cart/i }).first().click();
  await page.getByRole('dialog', { name: 'Shopping Cart' }).getByText('Test Board').first().waitFor();
  await go('/checkout'); await page.getByRole('heading', { name: 'Confirm your email first' }).waitFor();
  assert.equal(await page.getByRole('button', { name: /payment/i }).count(), 0);
  await page.getByRole('link', { name: 'Confirm email' }).click();
  const sent = code(await until(() => mail.sent[0]));
  await page.getByLabel('6-digit code').fill(sent === '000000' ? '111111' : '000000'); await page.getByRole('button', { name: 'Confirm email' }).click();
  await page.getByText('That code is not correct or has expired.').waitFor();
  await page.getByLabel('6-digit code').fill(sent); await page.getByRole('button', { name: 'Confirm email' }).click();
  await page.waitForURL('**/checkout'); await page.getByLabel('Full name').waitFor();

  await page.context().clearCookies(); await go('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  // The sign-in form also has an email field, and stays up until the reset page has loaded.
  await page.getByRole('heading', { name: 'Reset your password' }).waitFor();
  await page.getByLabel('Email address').fill(email); await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill(code(await until(() => mail.sent.find(message => /reset/i.test(message.subject)))));
  await page.getByLabel('New password', { exact: true }).fill(next); await page.getByLabel('Confirm new password', { exact: true }).fill('different-1');
  await page.getByRole('button', { name: 'Change password' }).click(); await page.getByText('Passwords do not match.').waitFor();
  await page.getByLabel('Confirm new password', { exact: true }).fill(next); await page.getByRole('button', { name: 'Change password' }).click();
  await page.getByText('Password changed. Sign in again.').waitFor();
  await page.getByLabel('Email address').fill(email); await page.getByLabel('Password', { exact: true }).fill(next);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await page.waitForURL('**/account');
});

test('a product question goes from the shop to the admin, on desktop and phone', async t => {
  const { page, go, connection, origin, ctx } = await storeBrowser(t), password = randomBytes(24).toString('hex');
  await connection.db.collection('products').insertOne({ _id: 'gpu', sku: 'GPU-1', name: 'Test GPU', categoryId: 'boards', priceMinor: 12345, stock: 4, published: true, archived: false,
    createdAt: new Date(), updatedAt: new Date(), brandId: 'maker', brandName: 'Maker', images: [], attributes: [], warrantyMonths: 0, discountPercent: 0, shortDescription: '', description: '' });
  await go('/product/gpu'); await page.getByRole('button', { name: /ask|question|enquir/i }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Ask about this product' });
  await dialog.getByRole('button', { name: 'Send question' }).click(); await dialog.getByText('Enter your name.').waitFor();
  await dialog.getByLabel('Your name').fill('Ravi'); await dialog.getByLabel('Email address').fill('ravi@example.test'); await dialog.getByLabel('Your question').fill('Will it fit?');
  // The first reply is lost after the shop has stored the question. Trying again must not store it twice.
  let lost = false;
  await page.route('**/api/enquiries', async route => { if (lost) return route.continue(); lost = true; await route.fetch(); await route.abort('failed'); });
  await dialog.getByRole('button', { name: 'Send question' }).click(); await dialog.getByText('could not be confirmed', { exact: false }).waitFor();
  await dialog.getByRole('button', { name: 'Send question' }).click(); await page.getByText('Question sent').waitFor();
  assert.equal(await connection.db.collection('enquiries').countDocuments(), 1);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 375, height: 812 }); await go('/product/gpu');
  await page.getByRole('button', { name: 'Ask a question' }).click(); await dialog.waitFor(); await fits(page);

  await provisionFirstAdmin(connection, { name: 'Owner', email: 'admin@example.test', password });
  const csrf = (await (await ctx.request.post(origin + '/api/auth/csrf', { headers: { Origin: origin, 'X-CSRF-Bootstrap': '1' }, data: {} })).json()).csrfToken;
  await ctx.request.post(origin + '/api/auth/login', { headers: { Origin: origin, 'X-CSRF-Token': csrf }, data: { email: 'admin@example.test', password } });
  await page.setViewportSize({ width: 1280, height: 850 }); await go('/admin');
  await page.getByRole('link', { name: /New enquiries/ }).click(); await page.getByRole('button', { name: 'View enquiry' }).click();
  const detail = page.getByRole('dialog'); await detail.getByText('SKU GPU-1', { exact: false }).waitFor();
  await detail.getByLabel('Enquiry status').selectOption('Under Review'); await detail.getByText('Marked Under Review.').waitFor();
  await detail.getByLabel('Private note').fill('Rang back'); await detail.getByRole('button', { name: 'Save note' }).click(); await detail.getByText('Note saved.').waitFor();
  const row = await connection.db.collection('enquiries').findOne(); assert.deepEqual([row.status, row.note], ['Under Review', 'Rang back']);
});

test('information pages mark missing details and fit every screen', async t => {
  const { page, go } = await storeBrowser(t);
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    for (const [path, heading] of [['/about', 'Shridhi Computech'], ['/contact', 'Contact Shridhi Computech'], ['/policies', 'Policies'], ['/forgot-password', 'Reset your password'], ['/admin-recovery', 'Administrator recovery']]) {
      await go(path); await page.getByRole('heading', { level: 1, name: heading }).waitFor(); await fits(page);
      assert.doesNotMatch(await page.locator('body').innerText(), /test storefront|demonstration|demo only/i);
    }
  }
  await go('/contact'); await page.getByText('[Phone number: to be added by the shop]').waitFor();
});
