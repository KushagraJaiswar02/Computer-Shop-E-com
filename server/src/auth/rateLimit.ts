import { isIP } from 'node:net';
import { createHmac } from 'node:crypto';
import type { Db } from 'mongodb';
import type { Response } from 'express';
import { ApiError } from './service.js';

export function networkKey(ip: string) {
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) !== 6) return 'unknown';
  const canonical = new URL('http://[' + ip + ']').hostname.slice(1, -1);
  const [left, right = ''] = canonical.split('::');
  const prefix = left ? left.split(':') : [];
  const suffix = right ? right.split(':') : [];
  const words = [...prefix, ...Array(8 - prefix.length - suffix.length).fill('0'), ...suffix];
  if (words.slice(0, 5).every(word => word === '0') && words[5] === 'ffff') {
    const address = parseInt(words[6] + words[7].padStart(4, '0'), 16);
    return [address >>> 24, address >>> 16 & 255, address >>> 8 & 255, address & 255].join('.');
  }
  return words.slice(0, 4).join(':') + '::/64';
}

export async function createRateLimiter(db: Db, secret: string) {
  const counters = db.collection<{ _id: string; attempts: number; expires: Date }>('authRateLimits');
  await counters.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });

  return async (res: Response, scope: string, key: string, limit: number, windowSeconds: number) => {
    const now = Math.floor(Date.now() / 1000);
    const end = now - now % windowSeconds + windowSeconds;
    const id = createHmac('sha256', secret).update(['auth-quota', scope, key, end].join('\0')).digest('hex');
    const counter = await counters.findOneAndUpdate({ _id: id },
      { $inc: { attempts: 1 }, $setOnInsert: { expires: new Date(end * 1000) } },
      { upsert: true, returnDocument: 'after' });
    if (!counter || counter.attempts > limit) {
      res.set('Retry-After', String(end - now));
      throw new ApiError(429, 'Too many attempts');
    }
  };
}
