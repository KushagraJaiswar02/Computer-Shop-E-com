// Login throttling that slows guessing without letting a stranger lock an account.
// All state lives in MongoDB, so every server instance shares it. Keys are keyed digests.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { MongoServerError, type Db } from 'mongodb';
import type { CookieOptions, Request, Response } from 'express';
import { ApiError } from './service.js';
import { User } from '../models/User.js';

export const LOGIN_POLICY = {
  windowSeconds: 900,
  /** Failed attempts per account, from any network, before unrecognised devices must verify. */
  accountUnverified: 50,
  /** Failed attempts per network, across all accounts, before it must verify. */
  networkUnverified: 10,
  /** Attempts per account from one network or device per window. */
  sourceAttempts: 10,
  /** The same, for unrecognised devices once the account is over its ceiling. */
  sourceAttemptsUnderAttack: 3,
  /** Attempts without delay; after that the wait doubles from two seconds. */
  freeAttempts: 4,
  maxDelaySeconds: 900,
  throttleIdleSeconds: 3600,
  challengeBits: 16,
  maxChallengeBits: 19,
  challengeSeconds: 300,
  deviceSeconds: 90 * 24 * 3600,
} as const;

type Counter = { _id: string; failures: number; expires: Date };
type Throttle = { _id: string; attempts: number; until: Date; expires: Date };
export type Challenge = { token: string; difficulty: number };

function leadingZeroBits(bytes: Buffer) {
  let bits = 0;
  for (const byte of bytes) {
    if (byte) return bits + Math.clz32(byte) - 24;
    bits += 8;
  }
  return bits;
}
const duplicate = (error: unknown) => error instanceof MongoServerError && error.code === 11000;

export async function createLoginProtection(db: Db, secret: string, device: { name: string; cookie: CookieOptions }) {
  const counters = db.collection<Counter>('loginFailures');
  const throttles = db.collection<Throttle>('loginThrottles');
  const used = db.collection<{ _id: string; expires: Date }>('loginChallenges');
  for (const rows of [counters, throttles, used]) await rows.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  const mac = (...parts: string[]) => createHmac('sha256', secret).update(['login-protection', ...parts].join('\0')).digest('hex');
  const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  // Changes with the password and with suspension or reactivation, which revokes every recognised device.
  async function credential(email: string) {
    const account = await User.findOne({ email }).select('+passwordHash +securityVersion').lean();
    return mac('credential', account?.passwordHash ?? '', account?.securityVersion ?? '');
  }

  async function count(scope: string, key: string) {
    const now = Math.floor(Date.now() / 1000), window = LOGIN_POLICY.windowSeconds;
    const end = now - now % window + window, _id = mac('failures', scope, key, String(end));
    const row = await counters.findOneAndUpdate({ _id }, { $inc: { failures: 1 }, $setOnInsert: { expires: new Date(end * 1000) } },
      { upsert: true, returnDocument: 'after' });
    return { _id, value: row!.failures };
  }

  return {
    /** Counts the attempt as a failure before it runs, so parallel requests cannot slip under a threshold. */
    async reserve(email: string, network: string) {
      const account = await count('account', email), source = await count('network', network);
      return { account: account.value, network: source.value,
        refund: () => counters.updateMany({ _id: { $in: [account._id, source._id] } }, { $inc: { failures: -1 } }) };
    },

    /** One atomic claim per attempt. While a source is cooling down, no instance can take another. */
    async throttle(res: Response, email: string, source: string) {
      const _id = mac('throttle', email, source), now = Date.now();
      const attempts = { $cond: [{ $gt: [{ $ifNull: ['$expires', new Date(0)] }, new Date(now)] },
        { $add: [{ $ifNull: ['$attempts', 0] }, 1] }, 1] };
      const claim = () => throttles.updateOne({ _id, until: { $lte: new Date(now) } }, [
        { $set: { attempts } },
        { $set: { expires: new Date(now + LOGIN_POLICY.throttleIdleSeconds * 1000), until: { $add: [new Date(now), { $cond: [
          { $gt: ['$attempts', LOGIN_POLICY.freeAttempts] },
          { $multiply: [1000, { $min: [LOGIN_POLICY.maxDelaySeconds, { $pow: [2, { $subtract: ['$attempts', LOGIN_POLICY.freeAttempts] }] }] }] },
          0] }] } } },
      ], { upsert: true });
      try {
        // Two first attempts can collide on insert. Only a second collision means the source is cooling down.
        try { await claim(); } catch (error) { if (!duplicate(error)) throw error; await claim(); }
      } catch (error) {
        if (!duplicate(error)) throw error;
        const row = await throttles.findOne({ _id });
        res.set('Retry-After', String(Math.max(1, Math.ceil(((row?.until.getTime() ?? now) - now) / 1000))));
        throw new ApiError(429, 'Too many attempts');
      }
      return {
        clear: () => throttles.deleteOne({ _id }),
        /** For attempts that never reached the password check. */
        undo: () => throttles.updateOne({ _id }, { $inc: { attempts: -1 }, $set: { until: new Date(now) } }),
      };
    },

    difficulty(accountFailures: number) {
      const over = Math.max(0, accountFailures - LOGIN_POLICY.accountUnverified - 1);
      return Math.min(LOGIN_POLICY.maxChallengeBits, LOGIN_POLICY.challengeBits + Math.floor(over / LOGIN_POLICY.accountUnverified));
    },

    issueChallenge(email: string, difficulty: number): Challenge {
      const expires = Date.now() + LOGIN_POLICY.challengeSeconds * 1000;
      const body = [expires, difficulty, randomBytes(16).toString('hex')].join('.');
      return { token: body + '.' + mac('challenge', email, body), difficulty };
    },

    /** Signed, bound to one account, short-lived and single use. */
    async solved(email: string, difficulty: number, answer?: { token: string; solution: string }) {
      if (!answer) return false;
      const [expires, bits, nonce, signature, ...rest] = answer.token.split('.');
      if (rest.length || !signature || !same(signature, mac('challenge', email, [expires, bits, nonce].join('.')))) return false;
      if (Number(expires) <= Date.now() || Number(bits) < difficulty) return false;
      if (leadingZeroBits(createHash('sha256').update(answer.token + ':' + answer.solution).digest()) < Number(bits)) return false;
      try { await used.insertOne({ _id: signature, expires: new Date(Number(expires)) }); }
      catch (error) { if (duplicate(error)) return false; throw error; }
      return true;
    },

    /** The id of a device that has signed in to this account before, or null. It never grants access. */
    async device(req: Request, email: string) {
      const name = device.name + '.' + mac('device-name', email).slice(0, 16);
      const value = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='))?.slice(name.length + 1);
      const [id, expires, signature] = value?.split('.') ?? [];
      if (!signature || !(Number(expires) > Date.now())) return null;
      return same(signature, mac('device', email, id, expires, await credential(email))) ? id : null;
    },

    async rememberDevice(res: Response, email: string, id: string | null) {
      const deviceId = id ?? randomBytes(16).toString('hex'), expires = String(Date.now() + LOGIN_POLICY.deviceSeconds * 1000);
      res.cookie(device.name + '.' + mac('device-name', email).slice(0, 16), [deviceId, expires, mac('device', email, deviceId, expires, await credential(email))].join('.'),
        { ...device.cookie, maxAge: LOGIN_POLICY.deviceSeconds * 1000 });
    },

    /** Logged once when a threshold is first crossed, with a digest in place of the address. */
    report(email: string, gate: { account: number; network: number }) {
      const reason = gate.account === LOGIN_POLICY.accountUnverified + 1 ? 'account' :
        gate.network === LOGIN_POLICY.networkUnverified + 1 ? 'network' : null;
      if (reason) console.warn(JSON.stringify({ event: 'login_verification_required', reason, account: mac('log', email).slice(0, 12) }));
    },
  };
}
