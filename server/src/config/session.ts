import MongoStore from 'connect-mongo';
import type { Connection } from 'mongoose';
import type { Identity } from '../auth/service.js';
import type { SessionOptions } from 'express-session';
import type { Environment } from './env.js';

const collectionName = 'sessions';

export async function createSessionStore(connection: Connection, env: Environment) {
  const db = connection.db;
  if (!db) throw new Error('Session storage requires an open database connection');
  // Wait for the TTL index before accepting traffic; connect-mongo only needs to write the expiry.
  await db.collection(collectionName).createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  await db.collection(collectionName).createIndex({ 'session.identity.userId': 1 }, { sparse: true });
  const store = MongoStore.create({
    client: connection.getClient(), dbName: db.databaseName, collectionName,
    // Phase 1 stored JSON strings. New records use BSON for indexed revocation.
    stringify: false, unserialize: value => typeof value === 'string' ? JSON.parse(value) : value,
    autoRemove: 'disabled', ttl: env.SESSION_MAX_AGE_SECONDS,
  });
  const touch = store.touch.bind(store);
  store.touch = (sid, data, done) => touch(sid, data, error => {
    // A concurrent logout or password change can remove the row before this refresh.
    if (error?.message === 'Unable to find the session to touch') return done?.(null);
    done?.(error);
  });
  return store;
}

export function sessionOptions(env: Environment, store: MongoStore) {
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

export async function revokeCredentialSessions(connection: Connection, identity: Identity) {
  await connection.db!.collection(collectionName).deleteMany({
    'session.identity.userId': identity.userId, 'session.identity.credentialTag': identity.credentialTag,
  });
}
