import { createServer, type RequestListener } from 'node:http';
import { once } from 'node:events';
import { access } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDatabase } from './config/database.js';
import { ConfigurationError, readEnvironment } from './config/env.js';
import { startExpiryWorker, startSweep } from './orders/worker.js';

const log = (event: string, fields: object = {}) => console.error(JSON.stringify({ event, ...fields }));
const faultOf = (error: unknown) => error instanceof Error ? { name: error.name, ...('code' in error && { code: error.code }) } : { name: typeof error };

async function start() {
  const env = readEnvironment();
  if (env.RENDER) await access(new URL('../../dist/index.html', import.meta.url));

  // The port opens before the database is ready. A host that finds it closed answers visitors with 502,
  // and a process that exits because the database is briefly away turns one outage into a restart loop.
  let handler: RequestListener = (_req, res) => {
    res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': '10' });
    res.end('{"status":"starting","error":"The shop is starting. Please try again in a moment."}');
  };
  const server = createServer((req, res) => handler(req, res));
  // Longer than any proxy in front keeps an idle connection. Node's default of 5 seconds lets the proxy
  // send a request down a connection that is just closing, which visitors also see as a 502.
  server.keepAliveTimeout = 120000;
  server.headersTimeout = 125000;
  server.requestTimeout = 60000;
  server.listen(env.PORT, env.RENDER ? '0.0.0.0' : '127.0.0.1');
  await once(server, 'listening');

  let stopping = false;
  const workers: (() => Promise<void>)[] = [];
  const shutdown = (code = 0) => {
    if (stopping) return;
    stopping = true;
    // Hosts kill the process about 30 seconds after asking it to stop.
    setTimeout(() => { log('shutdown_forced'); process.exit(1); }, 20000).unref();
    server.close(async () => {
      try {
        await Promise.all(workers.map(stop => stop()));
        await mongoose.disconnect();
      } catch { log('shutdown_failed'); code = 1; }
      process.exit(code);
    });
    server.closeIdleConnections();
  };
  process.once('SIGINT', () => shutdown());
  process.once('SIGTERM', () => shutdown());
  // The state after an unexpected error is unknown, so finish open requests and let the host start afresh.
  for (const event of ['uncaughtException', 'unhandledRejection'] as const) process.on(event, (error: unknown) => {
    log(event, { ...faultOf(error), at: error instanceof Error ? error.stack?.split('\n').filter(line => /^\s+at /.test(line)).slice(0, 8).map(line => line.trim()) : undefined });
    shutdown(1);
  });
  mongoose.connection.on('disconnected', () => { if (!stopping) log('database_disconnected'); });
  mongoose.connection.on('connected', () => console.info(JSON.stringify({ event: 'database_connected' })));

  for (let attempt = 1; !stopping; attempt++) {
    try {
      const connection = await connectDatabase(env.MONGODB_URI);
      const app = await createApp(env, connection);
      if (stopping) return;
      workers.push(startExpiryWorker(connection, app.locals.orders), startSweep(() => app.locals.notifications.sweep(), 'notification_sweep_failed', 5000));
      if (app.locals.payments) workers.push(startSweep(() => app.locals.payments.sweep(), 'payment_recovery_failed'));
      handler = app;
      break;
    } catch (error) {
      await mongoose.disconnect();
      if (error instanceof ConfigurationError) throw error;
      const wait = Math.min(30, 2 ** attempt);
      log('startup_failed', { attempt, retryInSeconds: wait, ...faultOf(error) });
      await sleep(wait * 1000, undefined, { ref: true });
    }
  }
  if (stopping) return;
  if (!env.MAIL_PROVIDER && env.NODE_ENV === 'production') log('mail_not_configured', { effect: 'New customers cannot confirm their email address, so they cannot order.' });
  if (env.MAIL_PROVIDER && !env.ADMIN_NOTIFICATION_EMAILS.length) log('admin_notifications_not_configured');
  const minutes = setInterval(() => {
    const { rss, heapUsed } = process.memoryUsage();
    console.info(JSON.stringify({ event: 'process_stats', rssMb: Math.round(rss / 1048576), heapMb: Math.round(heapUsed / 1048576), uptimeMinutes: Math.round(process.uptime() / 60) }));
  }, 10 * 60000);
  minutes.unref();
  console.info(`API listening on port ${env.PORT}`);
}

start().catch((error: unknown) => {
  console.error(error instanceof ConfigurationError ? error.message : 'API startup failed. Check that the port is free and the website build exists.');
  process.exit(1);
});
