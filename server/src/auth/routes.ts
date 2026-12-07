import { Router } from 'express';
import type { Connection } from 'mongoose';
import type { Environment } from '../config/env.js';
import { type sessionOptions, revokeCredentialSessions } from '../config/session.js';
import { registerCustomer, verifyLogin, changePassword, authenticatedUser, updateProfile, ApiError } from './service.js';
import { destroySession, newCsrfToken, requireAuth, requireCsrf } from './security.js';
import { emptyBody, login, passwordChange, profileUpdate, registration } from './validation.js';
import { createRateLimiter, networkKey } from './rateLimit.js';

export async function authRouter(env: Environment, connection: Connection, options: ReturnType<typeof sessionOptions>) {
  const router = Router();
  const secret = env.SESSION_SECRET;
  const limit = await createRateLimiter(connection.db!, secret);
  const authenticate = requireAuth(secret, options.name, options.cookie);

  router.post('/csrf', async (req, res) => {
    if (req.get('X-CSRF-Bootstrap') !== '1') throw new ApiError(403, 'Missing CSRF bootstrap header');
    emptyBody.parse(req.body);
    await limit(res, 'csrf-ip', networkKey(req.ip ?? ''), 60, 300);
    if (!req.session.csrfToken) {
      req.session.csrfToken = newCsrfToken();
      await new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    }
    res.json({ csrfToken: req.session.csrfToken });
  });

  router.post('/register', requireCsrf, async (req, res) => {
    await limit(res, 'register-ip', networkKey(req.ip ?? ''), 5, 3600);
    const user = await registerCustomer(registration.parse(req.body));
    res.status(201).json({ user });
  });

  router.post('/login', requireCsrf, async (req, res) => {
    await limit(res, 'login-ip', networkKey(req.ip ?? ''), 30, 900);
    const input = login.parse(req.body);
    await limit(res, 'login-email', input.email, 10, 900);
    const identity = await verifyLogin(input.email, input.password, secret);
    try {
      await new Promise<void>((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
      req.session.identity = identity;
      req.session.csrfToken = newCsrfToken();
      await new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
      const user = await authenticatedUser(identity, secret);
      if (!user) throw new ApiError(401, 'Invalid email or password');
      res.json({ user, csrfToken: req.session.csrfToken });
    } catch (error) {
      // destroy detaches req.session before I/O, preventing implicit save on the error response.
      if (req.session) await destroySession(req, res, options.name, options.cookie);
      throw error;
    }
  });

  router.get('/me', authenticate, (req, res) => { res.json({ user: req.user }); });

  router.patch('/profile', requireCsrf, authenticate, async (req, res) => {
    emptyBody.parse(req.query);
    await limit(res, 'profile-user', req.user!.id, 20, 300);
    const { name } = profileUpdate.parse(req.body);
    res.json({ user: await updateProfile(req.session.identity!, name, secret) });
  });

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
    try {
      await destroySession(req, res, options.name, options.cookie);
    } catch {
      console.warn('Session deletion deferred after credential change');
    }
    try {
      await revokeCredentialSessions(connection, identity);
    } catch {
      // Revocation already committed. Retry the idempotent delete; TTL covers a process restart.
      const retry = setTimeout(() => {
        revokeCredentialSessions(connection, identity).catch(() => console.warn('Session cleanup deferred to expiry'));
      }, 1000);
      retry.unref();
    }
    res.sendStatus(204);
  });
  return router;
}
