import { createServer } from 'node:http';
import { once } from 'node:events';
import { createServer as createVite } from 'vite';
import { liveDatabase } from '../server/test/live-database.mjs';
import { createApp } from '../server/dist/app.js';

export async function storeBrowser(t, paymentConfig = {}, connect) {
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
  api.on('request', await createApp({ ...env, ...paymentConfig, NODE_ENV: 'development', FRONTEND_ORIGINS: [origin] }, connection, connect));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(45000);
  await ctx.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const go = path => page.goto(origin + path, { waitUntil:'domcontentloaded' });

  return { origin, ctx, connection, page, go };
}
