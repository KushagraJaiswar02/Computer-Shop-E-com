import { Router, type Request } from 'express';
import type { Connection } from 'mongoose';
import type { Environment } from '../config/env.js';
import { type sessionOptions, revokeCredentialSessions, revokeUserSessions } from '../config/session.js';
import { registerCustomer, verifyLogin, changePassword, authenticatedUser, updateProfile, ApiError } from './service.js';
import { destroySession, newCsrfToken, requireAuth, requireCsrf } from './security.js';
import { emptyBody, login, mfaEnable, mfaSetup, passwordChange, profileUpdate, registration } from './validation.js';
import { createRateLimiter, networkKey } from './rateLimit.js';
import { createLoginProtection, LOGIN_POLICY } from './loginProtection.js';
import { adminMfaRequired, createMfa } from './mfa.js';

export async function authRouter(env: Environment, connection: Connection, options: ReturnType<typeof sessionOptions>) {
  const router = Router();
  const secret = env.SESSION_SECRET;
  const limit = await createRateLimiter(connection.db!, secret);
  const authenticate = requireAuth(secret, options.name, options.cookie);
  const protection = await createLoginProtection(connection.db!, secret,
    { name: options.name.replace(/sid$/, 'device'), cookie: options.cookie });

  const mfa = createMfa(connection.db!, secret);
  const administrator = (req: Request) => {
    if (req.user?.role !== 'admin') throw new ApiError(403, 'Administrator required');
    return req.user;
  };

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
    const network = networkKey(req.ip ?? '');
    // A device that has signed in before keeps its own budget, so strangers cannot spend it.
    const device = await protection.device(req, input.email);
    const source = device ? 'device:' + device : 'network:' + network;
    const gate = await protection.reserve(input.email, network);
    const underAttack = !device && gate.account > LOGIN_POLICY.accountUnverified;
    let attempt, identity;
    try {
      if (!device && (underAttack || gate.network > LOGIN_POLICY.networkUnverified)) {
        protection.report(input.email, gate);
        const difficulty = protection.difficulty(gate.account);
        if (!await protection.solved(input.email, difficulty, input.challenge)) {
          await gate.refund();
          res.status(403).json({ error: 'Additional verification required', challenge: protection.issueChallenge(input.email, difficulty) });
          return;
        }
      }
      attempt = await protection.throttle(res, input.email, source);
      await limit(res, 'login-email-source', input.email + '|' + source,
        underAttack ? LOGIN_POLICY.sourceAttemptsUnderAttack : LOGIN_POLICY.sourceAttempts, LOGIN_POLICY.windowSeconds);
      identity = await verifyLogin(input.email, input.password, secret);
      const second = await mfa.verify(identity.userId, input.code);
      if (second === 'missing') {
        await gate.refund();
        await attempt.undo();
        res.status(403).json({ error: 'Enter the code from your authenticator app.', mfa: true });
        return;
      }
      // A wrong code counts as a failed attempt, like a wrong password.
      if (second === 'wrong') throw new ApiError(401, 'That code is not correct.');
    } catch (error) {
      // Only a rejected password counts as a failure.
      if (!(error instanceof ApiError && error.status === 401)) {
        await gate.refund();
        if (!(error instanceof ApiError && error.status === 429)) await attempt?.undo();
      }
      throw error;
    }
    await gate.refund();
    await attempt.clear();
    try {
      await new Promise<void>((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
      req.session.identity = identity;
      req.session.csrfToken = newCsrfToken();
      await new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
      const user = await authenticatedUser(identity, secret);
      if (!user) throw new ApiError(401, 'Invalid email or password');
      await protection.rememberDevice(res, input.email, device);
      res.json({ user, csrfToken: req.session.csrfToken });
    } catch (error) {
      // destroy detaches req.session before I/O, preventing implicit save on the error response.
      if (req.session) await destroySession(req, res, options.name, options.cookie);
      throw error;
    }
  });

  router.get('/me', authenticate, (req, res) => { res.json({ user: req.user }); });

  router.get('/mfa', authenticate, async (req, res) => {
    res.json({ enabled: await mfa.enabled(administrator(req).id), required: adminMfaRequired(env) });
  });

  router.post('/mfa/setup', requireCsrf, authenticate, async (req, res) => {
    const user = administrator(req);
    await limit(res, 'mfa-user', user.id, 10, 900);
    const { password } = mfaSetup.parse(req.body);
    // An unattended admin session must not be able to attach someone else's authenticator.
    try { await verifyLogin(user.email, password, secret); }
    catch (error) { throw error instanceof ApiError && error.status === 401 ? new ApiError(403, 'Password is incorrect') : error; }
    res.json(await mfa.setup(user.id, user.email));
  });

  router.post('/mfa/enable', requireCsrf, authenticate, async (req, res) => {
    const user = administrator(req), identity = req.session.identity!;
    await limit(res, 'mfa-user', user.id, 10, 900);
    const recoveryCodes = await mfa.enable(user.id, mfaEnable.parse(req.body).code);
    // Sessions opened with the password alone end here; this one is renewed.
    await revokeUserSessions(connection, user.id);
    await new Promise<void>((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.identity = identity;
    req.session.csrfToken = newCsrfToken();
    await new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    res.json({ recoveryCodes, csrfToken: req.session.csrfToken });
  });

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
