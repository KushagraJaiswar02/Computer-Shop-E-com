// Every email is written to MongoDB first and sent by a worker, so a mail outage can delay a message
// but never fail a request. The _id is the reason for the email, which makes each one unique.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import type { ClientSession, Db } from 'mongodb';
import type { Content } from './templates.js';
import { MailError, type MailTransport } from './transport.js';

type Row = { _id: string; kind: string; status: 'queued' | 'sent' | 'failed' | 'expired'; payload?: string; attempts: number;
  nextAttempt: Date; createdAt: Date; updatedAt: Date; validUntil: Date; purgeAt: Date; lastError?: string };

const maxAttempts = 10, leaseMs = 120000, day = 86400000;
const delay = (attempt: number) => Math.min(6 * 3600000, 30000 * 2 ** (attempt - 1));

export class Outbox {
  private readonly rows;
  private readonly key: Buffer;
  private running?: Promise<void>;
  private again = false;
  constructor(db: Db, secret: string, readonly transport: MailTransport | null) {
    this.rows = db.collection<Row>('mailOutbox');
    this.key = Buffer.from(hkdfSync('sha256', secret, 'compshop', 'mail-outbox', 32));
  }
  get enabled() { return this.transport !== null; }

  async prepare() {
    await this.rows.createIndex({ status: 1, nextAttempt: 1 });
    await this.rows.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 });
  }

  // Messages hold names, addresses and one-time codes, so they are encrypted until sent and then dropped.
  private seal(value: unknown) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  }
  private open(value: string) {
    const bytes = Buffer.from(value, 'base64'), decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')) as Content & { to: string };
  }

  /** Queues one email per key and recipient. Repeating the call is harmless. */
  async add(key: string, kind: string, to: string, content: Content, options: { validMs?: number; session?: ClientSession } = {}) {
    if (!this.enabled) return;
    const now = new Date();
    const _id = key + ':' + createHash('sha256').update(to).digest('hex').slice(0, 12);
    await this.rows.updateOne({ _id }, { $setOnInsert: { kind, status: 'queued', payload: this.seal({ to, ...content }), attempts: 0,
      nextAttempt: now, createdAt: now, updatedAt: now, validUntil: new Date(+now + (options.validMs ?? 2 * day)), purgeAt: new Date(+now + 30 * day) } },
    { upsert: true, session: options.session });
  }

  /** Starts sending now without making the caller wait. */
  kick() { this.drain().catch(() => console.error(JSON.stringify({ event: 'mail_worker_failed' }))); }

  drain(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      try { do { this.again = false; await this.pass(); } while (this.again); }
      finally { this.running = undefined; }
    })();
    return this.running;
  }

  private async pass() {
    if (!this.transport) return;
    for (let i = 0; i < 50; i++) {
      const now = new Date();
      // The claim moves the next attempt ahead, so other instances skip the row and a crash retries it.
      const row = await this.rows.findOneAndUpdate({ status: 'queued', nextAttempt: { $lte: now } },
        { $set: { nextAttempt: new Date(+now + leaseMs), updatedAt: now }, $inc: { attempts: 1 } },
        { sort: { nextAttempt: 1 }, returnDocument: 'after' });
      if (!row) return;
      await this.deliver(row);
    }
    this.again = true;
  }

  private async deliver(row: Row) {
    const finish = (fields: Partial<Row>, drop: boolean) => this.rows.updateOne({ _id: row._id, attempts: row.attempts },
      { $set: { ...fields, updatedAt: new Date() }, ...(drop && { $unset: { payload: '' } }) });
    if (row.validUntil <= new Date()) { await finish({ status: 'expired' }, true); return; }
    try {
      let message;
      try { message = this.open(row.payload!); } catch { throw new MailError('The stored email could not be read', true); }
      await this.transport!.send({ ...message, key: row._id });
      await finish({ status: 'sent' }, true);
    } catch (error) {
      const failure = error instanceof MailError ? error : new MailError('Unexpected mail failure');
      const stop = failure.permanent || row.attempts >= maxAttempts;
      await finish({ lastError: failure.message, ...(stop ? { status: 'failed' } : { nextAttempt: new Date(Date.now() + delay(row.attempts)) }) }, stop);
      console.warn(JSON.stringify({ event: 'mail_failed', kind: row.kind, attempt: row.attempts, stopped: stop, reason: failure.message }));
    }
  }

  async health() {
    const since = new Date(Date.now() - 7 * day);
    const [failed, waiting] = await Promise.all([this.rows.countDocuments({ status: 'failed', updatedAt: { $gte: since } }),
      this.rows.countDocuments({ status: 'queued', attempts: { $gte: 2 } })]);
    return { enabled: this.enabled, failed, waiting };
  }
}
