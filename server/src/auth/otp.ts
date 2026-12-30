// One-time codes sent by email. Only a keyed digest is stored, bound to the purpose and the address.
import { createHmac, hkdfSync, randomInt, timingSafeEqual } from 'node:crypto';
import { MongoServerError, type Db } from 'mongodb';

export type Purpose = 'verify-email' | 'reset-password' | 'admin-recovery';
export const OTP_POLICY = { seconds: 600, adminSeconds: 900, attempts: 5, cooldownSeconds: 60, sendsPerDay: 10 } as const;

type Row = { _id: string; digest?: string; expires: Date; attempts: number; sentAt: Date; sends: number; dayEnds: Date; purgeAt: Date };
const alphabet = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

export async function createOtp(db: Db, secret: string) {
  const rows = db.collection<Row>('oneTimeCodes');
  await rows.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 });
  const key = Buffer.from(hkdfSync('sha256', secret, 'compshop', 'one-time-codes', 32));
  const mac = (...parts: string[]) => createHmac('sha256', key).update(parts.join('\0')).digest('hex');
  const normal = (code: string) => code.toUpperCase().replace(/[\s-]/g, '');

  return {
    /** Returns a new code, which replaces the previous one, or the number of seconds to wait. */
    async issue(purpose: Purpose, email: string): Promise<{ code: string } | { wait: number }> {
      const _id = mac('id', purpose, email), now = new Date();
      const admin = purpose === 'admin-recovery';
      // Six digits are safe with five attempts. Administrator codes carry about 58 bits on their own.
      const code = admin ? Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('') : String(randomInt(1000000)).padStart(6, '0');
      const fields = { digest: mac('code', purpose, email, code), attempts: 0, sentAt: now,
        expires: new Date(+now + (admin ? OTP_POLICY.adminSeconds : OTP_POLICY.seconds) * 1000) };
      const ready = { $lte: new Date(+now - OTP_POLICY.cooldownSeconds * 1000) }, day = new Date(+now + 86400000);
      const again = await rows.updateOne({ _id, sentAt: ready, dayEnds: { $gt: now }, sends: { $lt: OTP_POLICY.sendsPerDay } }, { $set: fields, $inc: { sends: 1 } });
      if (!again.matchedCount) {
        try { await rows.updateOne({ _id, dayEnds: { $lte: now } }, { $set: { ...fields, sends: 1, dayEnds: day, purgeAt: day } }, { upsert: true }); }
        catch (error) {
          // The row exists and is neither ready nor past its day: the caller has to wait.
          if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
          const row = await rows.findOne({ _id });
          const until = !row ? +now + 1000 : row.sends >= OTP_POLICY.sendsPerDay ? +row.dayEnds : +row.sentAt + OTP_POLICY.cooldownSeconds * 1000;
          return { wait: Math.max(1, Math.ceil((until - +now) / 1000)) };
        }
      }
      return { code: admin ? code.match(/.{4}/g)!.join('-') : code };
    },

    /** Spends one attempt. A match returns a ticket that redeem() accepts once. */
    async check(purpose: Purpose, email: string, code: string) {
      const _id = mac('id', purpose, email), digest = mac('code', purpose, email, normal(code));
      const row = await rows.findOneAndUpdate({ _id, digest: { $exists: true }, expires: { $gt: new Date() }, attempts: { $lt: OTP_POLICY.attempts } },
        { $inc: { attempts: 1 } }, { returnDocument: 'after' });
      if (!row?.digest || !timingSafeEqual(Buffer.from(row.digest, 'hex'), Buffer.from(digest, 'hex'))) return null;
      return { _id, digest };
    },
    /** Uses the code up. False when another request used or replaced it first. */
    async redeem(ticket: { _id: string; digest: string }) {
      return (await rows.updateOne({ ...ticket, expires: { $gt: new Date() } }, { $unset: { digest: '' } })).modifiedCount === 1;
    },
  };
}
