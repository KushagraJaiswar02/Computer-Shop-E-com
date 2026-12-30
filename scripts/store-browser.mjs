import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createVite, preview } from 'vite';
import { liveDatabase } from '../server/test/live-database.mjs';
import { createApp } from '../server/dist/app.js';

export async function storeBrowser(t, paymentConfig = {}, connect, mail = null) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const { env, connection } = await liveDatabase(t);
  const api = createServer();
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => new Promise(resolve => api.close(resolve)));
  const proxy = { '/api': 'http://127.0.0.1:' + api.address().port };
  let site;
  if (process.env.SITE_BUILT) {
    // Tests what customers receive: the files `pnpm build` wrote to dist.
    site = await preview({ preview: { host: '127.0.0.1', port: 0, proxy }, logLevel: 'error' });
  } else {
    // Each script keeps its own dependency cache, so several can run at once.
    const cacheDir = await mkdtemp(join(tmpdir(), 'compshop-vite-'));
    t.after(() => rm(cacheDir, { recursive: true, force: true }));
    site = await createVite({ cacheDir, server: { host: '127.0.0.1', port: 0, proxy }, logLevel: 'error' });
    await site.listen();
  }
  t.after(() => site.close());
  const origin = 'http://127.0.0.1:' + site.httpServer.address().port;
  api.on('request', await createApp({ ...env, ...paymentConfig, NODE_ENV: 'development', FRONTEND_ORIGINS: [origin] }, connection, connect, mail));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(45000);
  await ctx.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const go = path => page.goto(origin + path, { waitUntil:'domcontentloaded' });

  const confirmEmail = email => connection.db.collection('users').updateOne({ email }, { $set: { emailVerified: true } });
  return { origin, ctx, connection, page, go, confirmEmail };
}
