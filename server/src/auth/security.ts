import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import type { CookieOptions } from 'express-session';
import { ApiError, authenticatedUser, type PublicUser, type Identity } from './service.js';

declare module 'express-session' {
  interface SessionData { identity?: Identity; csrfToken?: string }
}
declare global {
  namespace Express { interface Request { user?: PublicUser } }
}

export const newCsrfToken = () => randomBytes(32).toString('hex');

export function checkOrigin(origins: string[], requireHttps: boolean): RequestHandler {
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (requireHttps && !req.secure) throw new ApiError(403, 'HTTPS required');
    const origin = req.get('origin');
    if ((origin || !['GET', 'HEAD'].includes(req.method)) && !origins.includes(origin ?? '')) {
      throw new ApiError(403, 'Origin denied');
    }
    next();
  };
}

export const requireCsrf: RequestHandler = (req, _res, next) => {
  const token = req.get('X-CSRF-Token');
  const expected = req.session.csrfToken;
  if (!expected || !token || !/^[a-f0-9]{64}$/.test(token) ||
      !timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(token, 'hex'))) {
    throw new ApiError(403, 'Invalid CSRF token');
  }
  next();
};

export async function destroySession(req: Request, res: Response, name: string, cookie: CookieOptions) {
  try {
    await new Promise<void>((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
  } finally {
    res.clearCookie(name, { path: cookie.path, httpOnly: cookie.httpOnly, secure: cookie.secure === true, sameSite: cookie.sameSite });
  }
}

export function requireAuth(secret: string, name: string, cookie: CookieOptions): RequestHandler {
  return async (req, res, next) => {
    const identity = req.session.identity;
    if (!identity) throw new ApiError(401, 'Authentication required');
    const user = await authenticatedUser(identity, secret);
    if (!user) {
      await destroySession(req, res, name, cookie);
      throw new ApiError(401, 'Authentication required');
    }
    req.user = user;
    next();
  };
}
