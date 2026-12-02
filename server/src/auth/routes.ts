import { Router } from 'express';
import session from 'express-session';
import type { Connection } from 'mongoose';
import type { Environment } from '../config/env.js';
import { createSessionStore, sessionOptions, revokeCredentialSessions } from '../config/session.js';
import { registerCustomer, verifyLogin, changePassword, ApiError } from './service.js';
import { checkOrigin, destroySession, newCsrfToken, requireAuth, requireCsrf } from './security.js';
import { emptyBody, login, passwordChange, registration } from './validation.js';
import { createRateLimiter } from './rateLimit.js';

export async function authRouter(env: Environment, connection: Connection) {
  const router = Router();
  const secret = env.SESSION_SECRET;
  const options = sessionOptions(env, await createSessionStore(connection, env));
  const limit = await createRateLimiter(connection.db!, secret);
  const authenticate = requireAuth(secret, options.name, options.cookie);
  const loadSession = session(options);
  router.use(checkOrigin(env.FRONTEND_ORIGINS, env.NODE_ENV === 'production'));
  router.use((req, res, next) => loadSession(req, res, error =>
    error ? next(new Error('Session storage unavailable')) : next()));

  router.post('/csrf', async (req, res) => {
    if (req.get('X-CSRF-Bootstrap') !== '1') throw new ApiError(403, 'Missing CSRF bootstrap header');
    emptyBody.parse(req.body);
    await limit(res, 'csrf-ip', req.ip!, 60, 300);
    if (!req.session.csrfToken) {
      req.session.csrfToken = newCsrfToken();
      await new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    }
    res.json({ csrfToken: req.session.csrfToken });
  });

  router.post('/register', requireCsrf, async (req, res) => {
    await limit(res, 'register-ip', req.ip!, 5, 3600);
    const user = await registerCustomer(registration.parse(req.body));
    res.status(201).json({ user });
  });

  router.post('/login', requireCsrf, async (req, res) => {
    await limit(res, 'login-ip', req.ip!, 30, 900);
    const input = login.parse(req.body);
    await limit(res, 'login-email', input.email, 10, 900);
    const { user, identity } = await verifyLogin(input.email, input.password, secret);
    await new Promise<void>((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.identity = identity;
    req.session.csrfToken = newCsrfToken();
    await new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    res.json({ user, csrfToken: req.session.csrfToken });
  });

  router.get('/me', authenticate, (req, res) => { res.json({ user: req.user }); });

  router.post('/logout', requireCsrf, async (req, res) => {
    emptyBody.parse(req.body);
    await destroySession(req, res, options.name, options.cookie);
    res.sendStatus(204);
  });

  router.patch('/change-password', requireCsrf, authenticate, async (req, res) => {
    const identity = req.session.identity!;
    await limit(res, 'password-user', identity.userId, 10, 900);
    const input = passwordChange.parse(req.body);
    await changePassword(identity, input.currentPassword, input.newPassword, secret);
    await destroySession(req, res, options.name, options.cookie);
    await revokeCredentialSessions(connection, identity);
    res.sendStatus(204);
  });
  return router;
}
