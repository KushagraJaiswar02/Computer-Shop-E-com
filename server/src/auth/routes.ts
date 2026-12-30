import { Router, type Request } from 'express';
import type { Connection } from 'mongoose';
import type { Environment } from '../config/env.js';
import { type sessionOptions, revokeCredentialSessions, revokeUserSessions } from '../config/session.js';
import { activeAccount, authenticatedUser, changePassword, confirmEmail, hashPassword, registerCustomer, replacePassword, updateProfile, verifyLogin, ApiError } from './service.js';
import { destroySession, newCsrfToken, requireAuth, requireCsrf } from './security.js';
import { adminPassword, adminRecovery, emptyBody, forgotPassword, login, mfaEnable, mfaSetup, passwordChange, profileUpdate, registration, resetPassword, verifyEmail } from './validation.js';
import { createOtp, OTP_POLICY } from './otp.js';
import type { Outbox } from '../mail/outbox.js';
import * as mail from '../mail/templates.js';
import { createRateLimiter, networkKey } from './rateLimit.js';
import { createLoginProtection, LOGIN_POLICY } from './loginProtection.js';
import { adminMfaRequired, createMfa } from './mfa.js';

export async function authRouter(env: Environment, connection: Connection, options: ReturnType<typeof sessionOptions>, outbox: Outbox) {
  const router = Router();
  const secret = env.SESSION_SECRET;
  const limit = await createRateLimiter(connection.db!, secret);
  const authenticate = requireAuth(secret, options.name, options.cookie);
  const protection = await createLoginProtection(connection.db!, secret,
    { name: options.name.replace(/sid$/, 'device'), cookie: options.cookie });

  const mfa = createMfa(connection.db!, secret);
  const otp = await createOtp(connection.db!, secret);
  await connection.db!.collection('adminSecurityAudit').createIndex({ targetId: 1, at: -1 });
  const codeLife = { validMs: OTP_POLICY.seconds * 1000 };
  const background = (work: Promise<unknown>, event: string) => { work.catch(() => console.error(JSON.stringify({ event }))); };
  async function sendVerification(account: { id: string; name: string; email: string }) {
    const issued = await otp.issue('verify-email', account.email);
    if ('wait' in issued) return issued.wait;
    await outbox.add('verify:' + account.id + ':' + Date.now(), 'auth.verify', account.email, mail.verificationCode(account.name, issued.code), codeLife);
    outbox.kick();
    return 0;
  }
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
    // The account exists either way. A code that could not be queued can be requested again after signing in.
    if (outbox.enabled) await sendVerification(user).catch(() => console.error(JSON.stringify({ event: 'verification_email_failed' })));
    res.status(201).json({ user });
  });

  router.post('/verify-email/send', requireCsrf, authenticate, async (req, res) => {
    emptyBody.parse(req.body);
    if (req.user!.emailVerified) { res.json({ user: req.user }); return; }
    if (!outbox.enabled) throw new ApiError(503, 'Email confirmation is not available right now. Please contact the shop.');
    await limit(res, 'verify-send-ip', networkKey(req.ip ?? ''), 30, 3600);
    const wait = await sendVerification(req.user!);
    if (wait) {
      res.set('Retry-After', String(wait));
      throw new ApiError(429, 'A code was sent recently. Wait before asking for another.');
    }
    res.status(202).json({ retryAfterSeconds: OTP_POLICY.cooldownSeconds });
  });

  router.post('/verify-email', requireCsrf, authenticate, async (req, res) => {
    const { code } = verifyEmail.parse(req.body);
    if (req.user!.emailVerified) { res.json({ user: req.user }); return; }
    await limit(res, 'verify-user', req.user!.id, 30, 900);
    const ticket = await otp.check('verify-email', req.user!.email, code);
    if (!ticket || !await otp.redeem(ticket)) throw new ApiError(400, 'That code is not correct or has expired.');
    res.json({ user: await confirmEmail(req.session.identity!, secret) });
  });

  // The answer and its timing are the same whether or not the address belongs to an account.
  router.post('/forgot-password', requireCsrf, async (req, res) => {
    const { email } = forgotPassword.parse(req.body);
    if (!outbox.enabled) throw new ApiError(503, 'Password reset by email is not available right now. Please contact the shop.');
    await limit(res, 'forgot-ip', networkKey(req.ip ?? ''), 10, 3600);
    res.status(202).json({ retryAfterSeconds: OTP_POLICY.cooldownSeconds });
    background((async () => {
      const account = await activeAccount(email, 'customer');
      if (!account) return;
      const issued = await otp.issue('reset-password', email);
      if ('wait' in issued) return;
      await outbox.add('reset:' + account.id + ':' + Date.now(), 'auth.reset', email, mail.passwordCode(account.name, issued.code), codeLife);
      outbox.kick();
    })(), 'password_reset_email_failed');
  });

  router.post('/reset-password', requireCsrf, async (req, res) => {
    await limit(res, 'reset-ip', networkKey(req.ip ?? ''), 20, 3600);
    const { email, code, newPassword } = resetPassword.parse(req.body);
    const wrong = () => new ApiError(400, 'That code is not correct or has expired.');
    const ticket = await otp.check('reset-password', email, code);
    if (!ticket) throw wrong();
    const passwordHash = await hashPassword(newPassword);
    const account = await activeAccount(email, 'customer');
    if (!account || !await otp.redeem(ticket) || !await replacePassword(account.id, passwordHash)) throw wrong();
    await revokeUserSessions(connection, account.id);
    await outbox.add('password:' + account.id + ':' + Date.now(), 'auth.password', email, mail.passwordChanged(account.name))
      .catch(() => console.error(JSON.stringify({ event: 'password_notice_failed' })));
    outbox.kick();
    res.sendStatus(204);
  });

  // Administrators need the emailed code and their second factor. Losing either one means the server
  // operator has to run reset-admin-password or reset-admin-mfa: there is no weaker way in.
  router.post('/admin-recovery/start', requireCsrf, async (req, res) => {
    const { email } = forgotPassword.parse(req.body);
    if (!outbox.enabled) throw new ApiError(503, 'Recovery by email is not available. Use the server recovery script.');
    await limit(res, 'admin-recovery-ip', networkKey(req.ip ?? ''), 5, 3600);
    res.status(202).json({ retryAfterSeconds: OTP_POLICY.cooldownSeconds });
    background((async () => {
      const account = await activeAccount(email, 'admin');
      if (!account) return;
      const issued = await otp.issue('admin-recovery', email);
      if ('wait' in issued) return;
      const ready = await mfa.enabled(account.id);
      await outbox.add('admin-recovery:' + account.id + ':' + Date.now(), 'auth.admin-recovery', email,
        ready ? mail.adminRecovery(issued.code) : mail.adminRecoveryUnavailable(), { validMs: OTP_POLICY.adminSeconds * 1000 });
      outbox.kick();
      console.warn(JSON.stringify({ event: 'admin_recovery_requested', adminId: account.id }));
    })(), 'admin_recovery_email_failed');
  });

  router.post('/admin-recovery/complete', requireCsrf, async (req, res) => {
    await limit(res, 'admin-recovery-complete-ip', networkKey(req.ip ?? ''), 10, 3600);
    const { email, code, secondFactor, newPassword } = adminRecovery.parse(req.body);
    // One message for every failure, so nobody learns which part was right.
    const wrong = () => new ApiError(400, 'These details are not correct or have expired.');
    const ticket = await otp.check('admin-recovery', email, code);
    if (!ticket) throw wrong();
    const account = await activeAccount(email, 'admin');
    if (!account || !await mfa.enabled(account.id)) throw wrong();
    const passwordHash = await hashPassword(newPassword);
    if (await mfa.verify(account.id, secondFactor) !== 'ok') throw wrong();
    if (!await otp.redeem(ticket) || !await replacePassword(account.id, passwordHash)) throw wrong();
    await revokeUserSessions(connection, account.id);
    await connection.db!.collection('adminSecurityAudit').insertOne({ actorId: account.id, targetId: account.id, action: 'password_recovery', at: new Date() });
    console.warn(JSON.stringify({ event: 'admin_password_recovered', adminId: account.id }));
    for (const address of new Set([email, ...env.ADMIN_NOTIFICATION_EMAILS]))
      await outbox.add('admin-reset:' + account.id + ':' + Date.now(), 'auth.admin-reset', address, mail.adminPasswordReset(email))
        .catch(() => console.error(JSON.stringify({ event: 'admin_reset_notice_failed' })));
    outbox.kick();
    res.sendStatus(204);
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
    if (req.user!.role === 'admin' && !adminPassword.safeParse(input.newPassword).success)
      throw new ApiError(400, 'Administrator passwords need at least 12 characters.');
    await changePassword(identity, input.currentPassword, input.newPassword, secret);
    try {
      await destroySession(req, res, options.name, options.cookie);
    } catch {
      console.warn('Session deletion deferred after credential change');
    }
    await outbox.add('password:' + identity.userId + ':' + Date.now(), 'auth.password', req.user!.email, mail.passwordChanged(req.user!.name))
      .catch(() => console.error(JSON.stringify({ event: 'password_notice_failed' })));
    outbox.kick();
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
