import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import mongoose from 'mongoose';
import { readEnvironment } from '../dist/config/env.js';
import { connectDatabase } from '../dist/config/database.js';

export const liveOptions = { skip: !process.env.MONGODB_TEST_PORT && 'Set MONGODB_TEST_PORT to a local test MongoDB port' };

export async function liveDatabase(t, { existingUsers = false } = {}) {
  const port = Number(process.env.MONGODB_TEST_PORT);
  assert(Number.isInteger(port) && port > 0 && port <= 65535);
  const dbName = 'compshop_test_' + randomUUID().replaceAll('-', '');
  const env = readEnvironment({
    MONGODB_URI: `mongodb://127.0.0.1:${port}/${dbName}?directConnection=true`,
    FRONTEND_ORIGINS: 'https://store.example.test', NODE_ENV: 'production',
    SESSION_SECRET: randomBytes(32).toString('hex'),
  });
  // Tests of other admin features sign in with a password only. Deployments cannot set this:
  // readEnvironment drops unknown names. admin-mfa.test.mjs turns it off and tests the rule.
  env.adminMfaOptional = true;
  t.after(async () => {
    try {
      const cleanup = new MongoClient(env.MONGODB_URI);
      try {
        await cleanup.db(dbName).dropDatabase();
      } finally {
        await cleanup.close();
      }
    } finally {
      await mongoose.disconnect();
    }
  });

  if (existingUsers) {
    const setup = new MongoClient(env.MONGODB_URI);
    try {
      await setup.db(dbName).createCollection('users');
    } finally {
      await setup.close();
    }
  }
  return { env, connection: await connectDatabase(env.MONGODB_URI) };
}
