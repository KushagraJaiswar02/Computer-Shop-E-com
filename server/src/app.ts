import { randomUUID } from 'node:crypto';
import { mountBanners } from './banners.js';
import { Payments } from './payments/service.js';
import { adminOverview } from './admin/overview.js';
import { customerSecurityRouter } from './auth/customerSecurityRoutes.js';
import { adminCustomerRoutes } from './auth/adminCustomerRoutes.js';
import { AdminCustomers } from './auth/adminCustomers.js';
import { AdminPaymentReads } from './payments/admin.js';
import { adminPayments } from './payments/adminRoutes.js';
import { preparePayments } from './payments/records.js';
import { mountStorefront } from './storefront.js';
import { adminEnquiries, prepareEnquiries, publicEnquiries } from './enquiries.js';
import { createRazorpayService } from './payments/razorpay.js';
import { createRateLimiter, networkKey } from './auth/rateLimit.js';
import { cartRouter } from './cart/routes.js';
import { prepareOrders } from './orders/model.js';
import { Orders } from './orders/service.js';
import { checkoutRouter, orderRouter } from './orders/routes.js';
import { Carts, prepareCarts } from './cart/service.js';
import session from 'express-session';
import { checkOrigin, requireAuth } from './auth/security.js';
import { createSessionStore, sessionOptions } from './config/session.js';
import { Catalog } from './catalog/service.js';
import { prepareCatalog } from './catalog/models.js';
import { adminMedia, publicMedia } from './catalog/media.js';
import { publicCatalog, adminCatalog } from './catalog/routes.js';
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import { authRouter } from './auth/routes.js';
import { adminMfaRequired, createMfa } from './auth/mfa.js';
import { ApiError, canAccessAdmin } from './auth/service.js';
import helmet from 'helmet';
import { z } from 'zod';
import type { Environment } from './config/env.js';
import type { Connection } from 'mongoose';

/** Enough to find the fault. Messages are left out because they can carry request or database values. */
function describeError(error: unknown) {
  if (!(error instanceof Error)) return { name: typeof error };
  const code = 'code' in error && (typeof error.code === 'number' || typeof error.code === 'string') ? error.code : undefined;
  return { name: error.name, code, at: error.stack?.split('\n').filter(line => /^\s+at /.test(line)).slice(0, 8).map(line => line.trim()) };
}

const healthQuery = z.strictObject({});

export async function createApp(env: Environment, connection: Connection, connect?:Parameters<typeof createRazorpayService>[2]) {
  const app = express();
  if (env.TRUST_PROXY || env.RENDER) app.set('trust proxy', env.TRUST_PROXY ?? 1);
  // The checkout form looks up city and state from a PIN code.
  const pincodeLookup = 'https://api.postalpincode.in';
  app.use(helmet(env.RENDER ? {
    // Checkout can open a cross-origin bank window from any SPA entry page.
    ...(env.RAZORPAY_MODE ? { crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' } } : {}),
    contentSecurityPolicy: { directives: {
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'", pincodeLookup],
      ...(env.RAZORPAY_MODE ? {
        scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
        frameSrc: ['https://api.razorpay.com'],
        connectSrc: ["'self'", pincodeLookup, 'https://api.razorpay.com'],
      } : {}),
    } },
  } : undefined));
  if (env.NODE_ENV !== 'production') {
    app.use(cors({ origin: (origin, done) => done(null, !!origin && env.FRONTEND_ORIGINS.includes(origin)),
      credentials: true, exposedHeaders: ['Retry-After'] }));
  }
  const orders = new Orders(connection);
  const gateway = createRazorpayService(env,connection.db!,connect);
  const payments = gateway ? new Payments(connection.db!,orders,gateway,env.RAZORPAY_KEY_ID!) : undefined;
  const limit = await createRateLimiter(connection.db!,env.SESSION_SECRET);
  const paymentLimit:express.RequestHandler = async(req,res,next) => {
    if (payments) await limit(res,'payment-write',req.user!.id,30,300);
    next();
  };
  if (payments) {
    await preparePayments(connection.db!);
    app.locals.payments=payments;
    app.post('/api/webhooks/razorpay',express.raw({type:'application/json',limit:'64kb',inflate:false}),async(req,res)=>{
      if (!Buffer.isBuffer(req.body)) throw new ApiError(415,'JSON body required');
      await limit(res,'razorpay-webhook',networkKey(req.ip ?? ''),600,60);
      await payments.webhook(req.body,req.get('X-Razorpay-Signature') ?? '',req.get('X-Razorpay-Event-Id') ?? '');
      res.sendStatus(204);
    });
  }
  const parseJson = express.json({ limit: '32kb' });
  app.use((req,res,next) => req.method === 'PATCH' && req.path === '/api/admin/banners' ? next() : parseJson(req,res,next));

  app.get(['/api/health', '/health'], (req, res) => {
    if (!healthQuery.safeParse(req.query).success) {
      res.status(400).json({ error: 'Unexpected health query parameters' });
      return;
    }
    const ready = connection.readyState === 1;
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable' });
  });

  await prepareCatalog(connection.db!);
  await prepareCarts(connection.db!);
  await prepareOrders(connection.db!);
  await prepareEnquiries(connection.db!);
  await connection.db!.collection('users').createIndex({role:1,createdAt:-1,_id:-1});
  await connection.db!.collection('users').createIndex({role:1,name:1,_id:1});
  await connection.db!.collection('customerSecurityAudit').createIndex({targetId:1,at:-1,_id:-1});
  const catalog = new Catalog(connection);
  const options = sessionOptions(env, await createSessionStore(connection));
  const loadSession = session(options);
  app.use(['/api/auth','/api/admin','/api/cart','/api/checkout','/api/orders','/api/enquiries'], checkOrigin(env.FRONTEND_ORIGINS, env.NODE_ENV === 'production'),
    (req, res, next) => loadSession(req, res, error => error ? next(new Error('Session storage unavailable')) : next()));
  app.use('/api/auth', await authRouter(env, connection, options));
  const mfa = createMfa(connection.db!, env.SESSION_SECRET);
  const authenticate = requireAuth(env.SESSION_SECRET, options.name, options.cookie);
  app.use('/api/admin', authenticate, async (req, res, next) => {
    const user = req.user;
    if (!user || !canAccessAdmin(user)) throw new ApiError(403, 'Administrator required');
    if (adminMfaRequired(env) && !await mfa.enabled(user.id)) {
      throw new ApiError(403, 'Set up two-step verification to use the admin area.');
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      await limit(res, 'admin-write', user.id, 120, 300);
    }
    next();
  });
  mountBanners(app, connection);
  mountStorefront(app, connection.db!, authenticate);
  app.use('/api/enquiries', publicEnquiries(connection.db!, env.SESSION_SECRET, limit, authenticate));
  app.use('/api/admin', adminEnquiries(connection.db!, authenticate));
  const checkoutLimit:express.RequestHandler = async(req,res,next) => {
    // An order that cannot be paid would only hold stock. Demo and development runs still allow it.
    if (!payments && env.NODE_ENV === 'production') throw new ApiError(503,'Online checkout is not available yet. Please contact the shop.');
    await limit(res,'checkout-user',req.user!.id,20,900);
    next();
  };
  app.use('/api/checkout', checkoutRouter(orders, authenticate,checkoutLimit,payments));
  app.use('/api/orders', orderRouter(orders, authenticate,false,paymentLimit,connection.db!,payments));
  app.use('/api/admin/orders', orderRouter(orders, authenticate,true,paymentLimit,connection.db!,payments));
  app.use('/api/admin/customer-security', customerSecurityRouter(connection,authenticate,env.NODE_ENV !== 'production'));
  app.use('/api/admin/customers', adminCustomerRoutes(new AdminCustomers(connection.db!),authenticate,env.NODE_ENV !== 'production'));
  app.use('/api/admin', adminPayments(new AdminPaymentReads(connection.db!), authenticate, payments));
  app.use('/api/admin', adminOverview(connection.db!));
  app.use('/api/cart', cartRouter(new Carts(connection.db!), requireAuth(env.SESSION_SECRET, options.name, options.cookie)));
  app.use('/api/admin', adminMedia(connection, authenticate));
  app.use('/api/admin', adminCatalog(catalog, authenticate));
  app.use('/api', publicMedia(connection.db!));
  app.use('/api', publicCatalog(catalog));
  if (env.RENDER) {
    const frontend = fileURLToPath(new URL('../../dist/', import.meta.url));
    app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });
    app.use(express.static(frontend, { index: false, redirect: false }));
    app.get('/{*path}', (req, res, next) => {
      if (extname(req.path) || !req.accepts('html') || /^\/(?:assets|fonts)(?:\/|$)/.test(req.path)) {
        next();
        return;
      }
      res.set('Cache-Control', 'no-cache');
      res.sendFile('index.html', { root: frontend });
    });
  }
  app.use((_req, res) => { res.status(404).json({ error: 'Not found' }); });

  const handleError: ErrorRequestHandler = (err: unknown, req, res, next) => {
    if (res.headersSent) return next(new Error('Request aborted'));
    res.set('Cache-Control', 'no-store');
    if (err instanceof ApiError) { res.status(err.status).json({ error: err.message }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Invalid request' }); return; }
    const status = err instanceof Error && 'status' in err ? err.status : undefined;
    if (typeof status === 'number' && status >= 400 && status < 500 && Number.isInteger(status)) {
      res.status(status).json({ error: status === 413 ? 'Request body too large' : 'Invalid request' });
      return;
    }
    const requestId = randomUUID();
    console.error('Unhandled server request error', JSON.stringify({ requestId, method: req.method,
      path: req.route?.path, ...describeError(err) }));
    res.status(500).set('X-Request-ID', requestId).json({ error: 'Internal server error' });
  };
  app.use(handleError);
  return app;
}
