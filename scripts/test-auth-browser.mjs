import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { createServer as createVite } from 'vite';
import { liveDatabase } from '../server/test/live-database.mjs';
import { createApp } from '../server/dist/app.js';
import { User } from '../server/dist/models/User.js';

test('storefront authentication through Chromium, Vite, Express and MongoDB', async t => {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const { env, connection } = await liveDatabase(t);
  const api = createServer();
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => new Promise(resolve => api.close(resolve)));
  const vite = await createVite({ server: { host: '127.0.0.1', port: 0,
    proxy: { '/api': 'http://127.0.0.1:' + api.address().port } }, logLevel: 'error' });
  await vite.listen();
  t.after(() => vite.close());
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  api.on('request', await createApp({ ...env, NODE_ENV: 'development', FRONTEND_ORIGINS: [origin] }, connection));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  await ctx.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const go = path => page.goto(origin + path, { waitUntil:'domcontentloaded' });
  const heading = name => page.getByRole('heading', { name, exact:true }).waitFor();
  const email = 'browser@example.test', password = randomBytes(20).toString('hex'), next = randomBytes(20).toString('hex');
  const login = async (secret = password) => {
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill(secret);
    await page.locator('.account-ui form button[type=submit]').click();
  };
  const register = async () => {
    await go('/register');
    await page.getByLabel('Full name', {exact:true}).fill('Browser Customer');
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill(password);
    await page.locator('input[name=confirmPassword]').fill(password);
    await page.locator('.account-ui form button[type=submit]').click();
  };
  const outcome = path => page.waitForResponse(r => r.url() === origin + '/api/auth/' + path);
  const change = async () => {
    await page.locator('[name=currentPassword]').fill(password);
    await page.locator('[name=newPassword]').fill(next);
    await page.locator('[name=confirmPassword]').fill(next);
    await page.getByRole('button',{name:'Change password', exact:true}).click();
  };
  let stopped = false;
  async function step(name, check) {
    if (stopped) throw new Error('Earlier browser step failed');
    await t.test(name, async () => { try { await check(); } catch (err) { stopped=true; throw err; } });
  }

  await step('anonymous protected routes and legacy credentials', async () => {
    await go('/account/details');
    await page.waitForURL('**/login?returnTo=*');
    await heading('Sign in');
    await page.evaluate(() => localStorage.setItem('compshop_mock_accounts_v1', JSON.stringify({
      version:1, users:[{ id:'old',password:'obsolete',role:'admin' }],sessionId:'old',
      orders:[],requests:[],addresses:[],baskets:{},guestMerges:{} })));
    await go('/admin');
    await page.waitForURL('**/login?returnTo=*');
    assert(!await page.evaluate(() => localStorage.getItem('compshop_mock_accounts_v1').includes('obsolete')));
  });
  await step('registration requires separate login and reports duplicate email', async () => {
    await register();
    await page.getByText('Account created. Sign in to continue.').waitFor();
    assert.equal((await ctx.request.get(origin+'/api/auth/me')).status(),401);
    await register();
    await page.getByText('Unable to register this account').waitFor();
  });
  await step('failed login transport reports a connection error and leaves the user signed out', async () => {
    await go('/login');
    await page.route('**/api/auth/login', route => route.abort('failed'));
    await login();
    await page.getByText('Could not reach the shop.', {exact:false}).waitFor();
    assert.equal((await ctx.request.get(origin+'/api/auth/me')).status(),401);
    await page.unroute('**/api/auth/login');
  });
  await step('incorrect password and inactive account stay signed out', async () => {
    await go('/login');
    await login('incorrect');
    await page.getByText('Invalid email or password').waitFor();
    await User.updateOne({email},{isActive:false});
    const rejected = outcome('login');
    await login();
    assert.equal((await rejected).status(),401);
    await User.updateOne({email},{isActive:true});
  });
  let activeToken;
  await step('login rotates the token, restores returnTo, and refresh restores the session', async () => {
    await go('/account/details');
    await page.waitForURL('**/login?returnTo=*');
    const bootstrap = outcome('csrf'), signed = outcome('login');
    await login();
    const before = (await (await bootstrap).json()).csrfToken;
    activeToken = (await (await signed).json()).csrfToken;
    assert(before !== activeToken);
    await heading('Account details');
    // Verify the browser's first authenticated write uses the rotated token.
    const authenticatedWrite = outcome('change-password');
    await page.locator('[name=currentPassword]').fill('incorrect');
    await page.locator('[name=newPassword]').fill(next);
    await page.locator('[name=confirmPassword]').fill(next);
    await page.getByRole('button',{name:'Change password',exact:true}).click();
    const response = await authenticatedWrite;
    assert(await response.request().headerValue('X-CSRF-Token') === activeToken);
    assert.equal((await response.json()).error, 'Current password is incorrect');
    await page.reload({waitUntil:'domcontentloaded'});
    await heading('Account details');
    await page.getByText(email,{exact:true}).first().waitFor();
    const cookie = (await ctx.cookies()).find(c => c.name === 'compshop.sid');
    assert(cookie?.httpOnly);
    const clean = await page.evaluate(values => !values.some(v => JSON.stringify([localStorage,sessionStorage]).includes(v)),
      [password,before,activeToken,cookie.value]);
    assert(clean);
  });
  await step('customer denied admin UI and backend', async () => {
    await go('/admin');
    await page.getByRole('heading',{name:'Hardware Component Not Found'}).waitFor();
    assert.equal((await ctx.request.get(origin+'/api/admin/products')).status(),403);
  });
  await step('network failure shows retry without signing out', async () => {
    await page.route('**/api/auth/me', route => route.abort('failed'));
    await go('/account/details');
    await page.getByText('Could not reach the shop.',{exact:false}).waitFor();
    assert.equal(await page.getByRole('heading',{name:'Account details'}).count(),0);
    await page.unroute('**/api/auth/me');
    await page.getByRole('button',{name:'Try again'}).click();
    await heading('Account details');
  });
  await step('CSRF rejection is enforced and a fresh token allows an explicit retry', async () => {
    // Populate the page's in-memory token with a rejected current-password attempt.
    await page.locator('[name=currentPassword]').fill('incorrect');
    await page.locator('[name=newPassword]').fill(next);
    await page.locator('[name=confirmPassword]').fill(next);
    await page.getByRole('button',{name:'Change password',exact:true}).click();
    await page.getByText('Current password is incorrect').waitFor();
    const sessions = connection.db.collection('sessions');
    await sessions.updateOne({'session.identity.userId':(await User.findOne({email})).id},
      {$set:{'session.csrfToken':randomBytes(32).toString('hex')}});
    const rejected = outcome('change-password');
    await change();
    assert.equal((await rejected).status(),403);
    await page.getByText('Your session changed. Review the form and submit it again.').waitFor();
    await heading('Account details');
    assert.equal((await ctx.request.get(origin+'/api/auth/me')).status(),200);
    const success = outcome('change-password');
    await change();
    assert.equal((await success).status(),204);
    await heading('Sign in');
    assert.equal((await ctx.request.get(origin+'/api/auth/me')).status(),401);
  });
  await step('expired session redirects on refresh', async () => {
    await login(next);
    await page.waitForURL('**/account**');
    await connection.db.collection('sessions').updateMany({'session.identity.userId':(await User.findOne({email})).id},
      {$set:{expires:new Date(0)}});
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForURL('**/login?returnTo=*');
    await heading('Sign in');
  });
  await step('server-assigned administrator can open the dashboard', async () => {
    await User.updateOne({email},{role:'admin'});
    await go('/admin');
    await page.waitForURL('**/login?returnTo=*');
    await login(next);
    await page.waitForURL('**/admin');
    await page.locator('.admin-app').first().waitFor();
    assert.equal((await ctx.request.get(origin+'/api/admin/products')).status(),200);
  });
  await step('mobile logout clears protected access and mobile login honors returnTo', async () => {
    const other = await ctx.newPage();
    await other.goto(origin+'/account/details',{waitUntil:'domcontentloaded'});
    await other.getByRole('heading',{name:'Account details'}).waitFor();
    await page.setViewportSize({width:390,height:844});
    await go('/account');
    await page.getByRole('button',{name:'Logout'}).click();
    await page.locator('input[name=email]').waitFor();
    await other.waitForURL('**/login?returnTo=*');
    await other.close();
    assert.equal((await ctx.request.get(origin+'/api/auth/me')).status(),401);
    await go('/account/details');
    await page.waitForURL('**/login?returnTo=*');
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill(next);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await heading('Account details');
  });
});
