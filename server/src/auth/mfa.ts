// Time-based one-time codes (RFC 6238) for administrator accounts.
// The shared secret is encrypted at rest with a key derived from SESSION_SECRET; recovery codes are stored hashed.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import type { Db } from 'mongodb';
import { ApiError } from './service.js';
import type { Environment } from '../config/env.js';

type Row = { _id: string; secret?: string; pending?: string; lastStep?: number; recovery?: string[]; enabledAt?: Date };
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const base32 = (bytes: Buffer) => {
  let bits = '', out = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += alphabet[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
};

/** Always on in production. The opt-out exists only for tests: it is not an environment variable. */
export const adminMfaRequired = (env: Environment) =>
  env.NODE_ENV === 'production' && !(env as { adminMfaOptional?: boolean }).adminMfaOptional;

export function totp(secret: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
/** Allows one 30-second step of clock difference either way. */
function matchingStep(secret: Buffer, code: string) {
  const now = Math.floor(Date.now() / 30000);
  return [now, now - 1, now + 1].find(step => totp(secret, step) === code);
}

export function createMfa(db: Db, secret: string) {
  const rows = db.collection<Row>('adminMfa');
  const key = Buffer.from(hkdfSync('sha256', secret, 'compshop', 'admin-mfa', 32));
  const seal = (value: Buffer) => {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(value), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  };
  const open = (value: string) => {
    const bytes = Buffer.from(value, 'base64'), decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
  };
  const digest = (userId: string, code: string) => createHmac('sha256', key).update(userId + '\0' + code).digest('hex');
  const enabled = async (userId: string) => !!await rows.findOne({ _id: userId, secret: { $exists: true } }, { projection: { _id: 1 } });

  return {
    enabled,
    async setup(userId: string, email: string) {
      if (await enabled(userId)) throw new ApiError(409, 'Two-step verification is already on.');
      const value = randomBytes(20);
      await rows.updateOne({ _id: userId }, { $set: { pending: seal(value) } }, { upsert: true });
      const shared = base32(value);
      return { secret: shared, uri: 'otpauth://totp/' + encodeURIComponent('Shridhi Computech:' + email) +
        '?secret=' + shared + '&issuer=' + encodeURIComponent('Shridhi Computech') };
    },
    async enable(userId: string, code: string) {
      const row = await rows.findOne({ _id: userId });
      if (!row?.pending || row.secret) throw new ApiError(409, 'Start the setup again.');
      const step = matchingStep(open(row.pending), code);
      if (step === undefined) throw new ApiError(400, 'That code is not correct. Check the time on your phone and try the next code.');
      const recovery = Array.from({ length: 10 }, () => randomBytes(5).toString('hex'));
      const result = await rows.updateOne({ _id: userId, pending: row.pending, secret: { $exists: false } },
        { $set: { secret: row.pending, lastStep: step, recovery: recovery.map(value => digest(userId, value)), enabledAt: new Date() },
          $unset: { pending: '' } });
      if (!result.modifiedCount) throw new ApiError(409, 'Start the setup again.');
      return recovery;
    },
    /** A code or a recovery code is accepted once. */
    async verify(userId: string, code?: string): Promise<'ok' | 'missing' | 'wrong'> {
      const row = await rows.findOne({ _id: userId });
      if (!row?.secret) return 'ok';
      if (!code) return 'missing';
      if (/^\d{6}$/.test(code)) {
        const step = matchingStep(open(row.secret), code);
        if (step === undefined) return 'wrong';
        return (await rows.updateOne({ _id: userId, lastStep: { $lt: step } }, { $set: { lastStep: step } })).modifiedCount ? 'ok' : 'wrong';
      }
      const value = digest(userId, code);
      return (await rows.updateOne({ _id: userId, recovery: value }, { $pull: { recovery: value } })).modifiedCount ? 'ok' : 'wrong';
    },
  };
}
