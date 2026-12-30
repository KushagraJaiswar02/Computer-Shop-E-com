import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { storeBrowser } from './store-browser.mjs';
import { provisionFirstAdmin } from '../server/dist/auth/provisionAdmin.js';

const widths = [320, 375, 390, 430, 768, 1024, 1280, 1440];
const product = {
  id: 'nav-product-1', slug: 'nav-product-1', name: 'Matrix GPU for navbar search', sku: 'NAV-GPU-1',
  brandId: 'asus', brandName: 'ASUS', categoryId: 'graphics-cards', categoryName: 'Graphics Cards',
  subcategoryId: null, subcategoryName: null, series: null, priceMinor: 125000, originalPriceMinor: 145000,
  currency: 'INR', discountPercent: 14, stock: 5, stockStatus: 'in_stock', shortDescription: 'Graphics card',
  description: 'Graphics card for search suggestions', images: [], attributes: [], warrantyMonths: 12,
  isFeatured: true, createdAt: new Date().toISOString(),
};

const assertFits = async (page, width) => {
  const actual = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(actual <= width + 1, `${width}px viewport has horizontal overflow (${actual}px)`);
};

test('admin navbar link follows the verified session on desktop and mobile', async t => {
  const { page, go, connection } = await storeBrowser(t);
  const credentials = { name: 'Navbar Admin', email: 'navbar-admin@example.test', password: randomUUID() + randomUUID() };
  await provisionFirstAdmin(connection, credentials);

  await go('/login');
  const adminLink = page.getByRole('link', { name: 'Admin panel', exact: true });
  await page.locator('input[name=email]').fill(credentials.email);
  assert.equal(await adminLink.count(), 0, 'guests have no admin entry');
  await page.locator('input[name=password]').fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await adminLink.waitFor();
  await adminLink.click();
  await page.waitForURL('**/admin');
  await page.locator('.admin-app').first().waitFor();

  await page.setViewportSize({ width: 320, height: 850 });
  await go('/shop');
  await page.locator('.mobile-topbar').getByRole('link', { name: 'Admin panel' }).waitFor();
  await assertFits(page, 320);

  await connection.collection('users').updateOne({ email: credentials.email }, { $set: { role: 'customer' } });
  await go('/shop');
  await page.getByText('Signed in as Navbar Admin', { exact: true }).waitFor({ state: 'attached' });
  assert.equal(await adminLink.count(), 0, 'a refreshed session without admin access has no admin entry');
});

test('unified navbar navigation, account menu, search and responsive layout', async t => {
  const { page, go, origin, ctx } = await storeBrowser(t);
  page.setDefaultTimeout(8000);
  await page.route('**/api/products**', route => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ products: [product], total: 1, page: Number(query.get('page') || 1), limit: Number(query.get('limit') || 12) }) });
  });

  for (const width of widths) {
    await page.setViewportSize({ width, height: 850 });
    await go('/');
    if (width <= 430) {
      await page.locator('.mobile-topbar').waitFor();
      await page.getByRole('navigation', { name: 'Primary navigation' }).waitFor();
      assert.equal(await page.locator('.shop-header').count(), 0, 'mobile keeps its existing compact shell');
    } else {
      const header = page.locator('.shop-header');
      await header.waitFor();
      assert.equal(await header.locator('.shop-header-row').count(), 1, 'desktop/tablet header is a single row');
      assert.equal(await header.locator('.shop-header-nav-band').count(), 0, 'there is no second navigation strip');
      if (width >= 1200) {
        const nav = page.getByRole('navigation', { name: 'Store navigation' });
        for (const label of ['Home', 'Shop', 'Brands', 'Gaming', 'Deals', 'New Arrivals']) {
          assert.equal(await nav.getByRole('link', { name: label, exact: true }).count(), 0);
        }
        const row = await header.locator('.shop-header-row').evaluate(element => {
          const visible = [...element.children].filter(child => getComputedStyle(child).display !== 'none' && child.getBoundingClientRect().width > 0);
          return visible.map(child => ({ name: child.className, top: child.getBoundingClientRect().top, bottom: child.getBoundingClientRect().bottom }));
        });
        assert.ok(row.every(item => Math.abs((item.top + item.bottom - row[0].top - row[0].bottom) / 2) <= 2), `visible header items share one row at ${width}px: ${JSON.stringify(row)}`);
      } else {
        const trigger = page.getByRole('button', { name: 'Categories' });
        await trigger.waitFor();
        await trigger.click();
        await page.getByRole('navigation', { name: 'Product categories' }).getByText('All Categories').waitFor();
        await page.keyboard.press('Escape');
        await assertFits(page, width);
      }
    }
    await assertFits(page, width);
    if (process.env.NAVBAR_SCREENSHOT_DIR && [390, 768, 1024, 1280].includes(width)) {
      await page.screenshot({ path: `${process.env.NAVBAR_SCREENSHOT_DIR}/navbar-${width}.png`, fullPage: false });
    }
  }

  await page.setViewportSize({ width: 1280, height: 850 });
  await go('/');
  const accountTrigger = page.getByRole('button', { name: 'Account and sign-in menu' });
  await accountTrigger.hover();
  const signedOutMenu = page.getByRole('menu');
  await signedOutMenu.getByRole('menuitem', { name: 'Log in' }).waitFor();
  await signedOutMenu.getByRole('menuitem', { name: 'Create account' }).waitFor();
  assert.equal(await signedOutMenu.getByRole('menuitem', { name: 'Account dashboard' }).count(), 0, 'signed-out menu has no authenticated destinations');
  await accountTrigger.focus();
  await page.keyboard.press('Escape');
  assert.equal(await accountTrigger.evaluate(element => document.activeElement === element), true, 'Escape restores focus to the trigger');

  await accountTrigger.click();
  await page.locator('.shop-logo').click();
  assert.equal(await page.getByRole('menu').count(), 0, 'outside click closes the account menu');

  const registerEmail = `navbar-${randomUUID()}@example.test`;
  const registerPassword = randomUUID() + randomUUID();
  await accountTrigger.click();
  await page.getByRole('menuitem', { name: 'Create account' }).click();
  await page.waitForURL('**/register?returnTo=*');
  await page.getByLabel('Full name', { exact: true }).fill('Navbar Test Customer');
  await page.locator('input[name=email]').fill(registerEmail);
  await page.locator('input[name=password]').fill(registerPassword);
  await page.locator('input[name=confirmPassword]').fill(registerPassword);
  await page.locator('.account-ui form button[type=submit]').click();
  await page.getByText('Account created. Sign in, then enter the code we emailed you.').waitFor();

  await go('/login');
  await page.locator('input[name=email]').fill(registerEmail);
  await page.locator('input[name=password]').fill(registerPassword);
  await page.locator('.account-ui form button[type=submit]').click();
  await page.waitForURL('**/account**');
  const signedInTrigger = page.getByRole('button', { name: 'Account menu' });
  await signedInTrigger.click();
  const signedInMenu = page.getByRole('menu');
  for (const label of ['Account dashboard', 'Wishlist', 'Cart', 'Sign Out']) await signedInMenu.getByRole('menuitem', { name: label, exact: true }).waitFor();
  assert.equal(await signedInMenu.getByRole('menuitem', { name: 'Log in' }).count(), 0, 'signed-in menu has no login destination');

  await page.keyboard.press('Escape');
  for (const [label, path] of [['Account dashboard', '/account'], ['Wishlist', '/wishlist'], ['Cart', '/cart']]) {
    await signedInTrigger.click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    await page.waitForURL(`**${path}`);
    assert.equal(await page.getByRole('menu').count(), 0, `${label} navigation closes the dropdown`);
  }
  await signedInTrigger.click();
  await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
  await page.waitForURL('**/login');
  assert.equal((await ctx.request.get(`${origin}/api/auth/me`)).status(), 401, 'Sign Out ends the server session');

  const nav = page.getByRole('navigation', { name: 'Hero collections' });
  for (const [label, path] of [
    ['Home', '/'], ['Shop', '/shop'], ['Brands', '/brands'], ['Gaming', '/gaming'],
    ['Hot Deals', '/shop?deal=true'], ['New Arrivals', '/shop?sort=newest'],
  ]) {
    await go('/');
    await nav.getByRole('link', { name: label, exact: true }).click();
    await page.waitForURL(`**${path}`);

  }
  await go('/');
  const search = page.getByRole('combobox', { name: 'Search products' });
  // The shortcut listener exists only once the app has mounted.
  await search.waitFor();
  await page.keyboard.press('/');
  assert.equal(await search.evaluate(element => document.activeElement === element), true, 'slash shortcut focuses search');
  await search.fill('Matrix');
  await page.getByRole('option', { name: /Matrix GPU for navbar search/ }).waitFor();
  await page.getByRole('option', { name: /Matrix GPU for navbar search/ }).getByRole('button').click();
  await page.waitForURL('**/product/nav-product-1');

  await go('/compare');
  assert.ok(page.url().endsWith('/compare'));
});
