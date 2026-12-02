import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { authRouter } from './auth/routes.js';
import { ApiError } from './auth/service.js';
import helmet from 'helmet';
import { z } from 'zod';
import type { Environment } from './config/env.js';
import type { Connection } from 'mongoose';

const healthQuery = z.strictObject({});

export async function createApp(env: Environment, connection: Connection) {
  const app = express();
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);
  app.use(helmet());
  app.use(cors({ origin: (origin, done) => done(null, !!origin && env.FRONTEND_ORIGINS.includes(origin)), credentials: true }));
  app.use(express.json({ limit: '32kb' }));

  app.get('/health', (req, res) => {
    if (!healthQuery.safeParse(req.query).success) {
      res.status(400).json({ error: 'Unexpected health query parameters' });
      return;
    }
    const ready = connection.readyState === 1;
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable' });
  });

  app.use('/api/auth', await authRouter(env, connection));
  app.use((_req, res) => { res.status(404).json({ error: 'Not found' }); });

  const handleError: ErrorRequestHandler = (err: unknown, _req, res, next) => {
    if (res.headersSent) return next(new Error('Request aborted'));
    res.set('Cache-Control', 'no-store');
    if (err instanceof ApiError) { res.status(err.status).json({ error: err.message }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Invalid request' }); return; }
    const status = err instanceof Error && 'status' in err ? err.status : undefined;
    if (typeof status === 'number' && status >= 400 && status < 500 && Number.isInteger(status)) {
      res.status(status).json({ error: status === 413 ? 'Request body too large' : 'Invalid request' });
      return;
    }
    console.error('Unhandled server request error');
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(handleError);
  return app;
}
