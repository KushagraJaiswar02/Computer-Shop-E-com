import session, { type SessionData, type SessionOptions } from 'express-session';
import type { Request } from 'express';
import type { Collection } from 'mongodb';
import type { Connection } from 'mongoose';
import type { Identity } from '../auth/service.js';
import type { Environment } from './env.js';

const collectionName = 'sessions';
type Row = { _id: string; expires: Date; session: SessionData | string };
type Done = (error?: unknown) => void;

// Mongo's clock decides whether the row can be read, updated or renewed.
function live(sid: string) {
  return { _id: sid, expires: { $type: 'date' as const }, $expr: { $gt: ['$expires', '$$NOW'] } };
}

export class SessionStore extends session.Store {
  private readonly persisted = new WeakSet<SessionData>();
  constructor(private readonly rows: Collection<Row>) { super(); }

  override createSession(req: Request, data: SessionData) {
    const restored = super.createSession(req, data);
    this.persisted.add(restored);
    return restored;
  }

  get(sid: string, done: (error: unknown, data?: SessionData | null) => void) {
    this.rows.findOne(live(sid), { readConcern: { level: 'linearizable' }, maxTimeMS: 5000 }).then(row => {
      if (!row) return null;
      return typeof row.session === 'string' ? JSON.parse(row.session) as SessionData : row.session;
    }).then(data => done(null, data), done);
  }

  set(sid: string, data: SessionData, done: Done = () => {}) {
    const expires = data.cookie.expires;
    if (!(expires instanceof Date) || !Number.isFinite(expires.getTime())) return done(new Error('Invalid expiry'));
    const fields = { expires, session: JSON.parse(JSON.stringify(data)) as SessionData };
    if (this.persisted.has(data)) {
      this.rows.updateOne(live(sid), { $set: fields }).then(result =>
        done(result.matchedCount ? undefined : new Error('Session expired')), done);
    } else {
      this.persisted.add(data);
      this.rows.insertOne({ _id: sid, ...fields }).then(() => done(), done);
    }
  }

  touch(sid: string, data: SessionData, done: Done = () => {}) {
    this.rows.updateOne(live(sid), { $max: { expires: data.cookie.expires! } }).then(() => done(), done);
  }

  destroy(sid: string, done: Done = () => {}) {
    this.rows.deleteOne({ _id: sid }).then(() => done(), done);
  }
}

export async function createSessionStore(connection: Connection) {
  const rows = connection.db!.collection<Row>(collectionName);
  await rows.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  await rows.createIndex({ 'session.identity.userId': 1 }, { sparse: true });
  return new SessionStore(rows);
}

export function sessionOptions(env: Environment, store: session.Store) {
  const secure = env.NODE_ENV === 'production';
  return {
    name: secure ? '__Host-compshop.sid' : 'compshop.sid',
    secret: env.SESSION_SECRET,
    store,
    rolling: true,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure,
      sameSite: env.SESSION_SAME_SITE,
      path: '/',
      maxAge: env.SESSION_MAX_AGE_SECONDS * 1000,
    },
  } satisfies SessionOptions;
}

export async function revokeUserSessions(connection: Connection, userId: string) {
  await connection.db!.collection(collectionName).deleteMany({ 'session.identity.userId': userId });
}

export async function revokeCredentialSessions(connection: Connection, identity: Identity) {
  await connection.db!.collection(collectionName).deleteMany({
    'session.identity.userId': identity.userId, 'session.identity.credentialTag': identity.credentialTag,
  });
}
