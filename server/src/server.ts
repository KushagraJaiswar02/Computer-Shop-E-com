import { createServer } from 'node:http';
import { once } from 'node:events';
import { access } from 'node:fs/promises';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDatabase } from './config/database.js';
import { readEnvironment } from './config/env.js';
import { startExpiryWorker, startSweep } from './orders/worker.js';

async function start() {
  const env = readEnvironment();
  if (env.RENDER) await access(new URL('../../dist/index.html', import.meta.url));
  const connection = await connectDatabase(env.MONGODB_URI);
  const app = await createApp(env, connection);
  const server = createServer(app);
  server.listen(env.PORT, env.RENDER ? '0.0.0.0' : '127.0.0.1');
  await once(server, 'listening');
  const stopWorker = startExpiryWorker(connection);
  const stopPayments = app.locals.payments && startSweep(() => app.locals.payments.sweep(),'payment_recovery_failed');
  console.info(`API listening on port ${env.PORT}`);

  const shutdown = () => {
    server.close(async (error) => {
      try {
        await Promise.all([stopWorker(),stopPayments?.()]);
        await mongoose.disconnect();
        if (error) throw error;
      } catch {
        console.error('API shutdown failed');
        process.exitCode = 1;
      }
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch(async (error: unknown) => {
  console.error(error instanceof Error && error.message.startsWith('Invalid server environment:')
    ? error.message : 'API startup failed. Check MongoDB connectivity, index permissions and port availability.');
  process.exitCode = 1;
  await mongoose.disconnect();
});
