// Turns off two-step verification for one administrator who lost their phone and recovery codes.
// Usage: ADMIN_EMAIL=... ADMIN_CONFIRM_DATABASE=<database> node --env-file-if-exists=.env scripts/reset-admin-mfa.mjs
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { connectDatabase } from '../dist/config/database.js';
import { readEnvironment } from '../dist/config/env.js';

try {
  const env = readEnvironment();
  const name = new MongoClient(env.MONGODB_URI).options.dbName;
  if (!process.env.ADMIN_EMAIL || process.env.ADMIN_CONFIRM_DATABASE !== name) throw new Error('confirmation');
  const { db } = await connectDatabase(env.MONGODB_URI);
  const admin = await db.collection('users').findOne({ email: process.env.ADMIN_EMAIL.trim().toLowerCase(), role: 'admin' });
  if (!admin) throw new Error('missing');
  const id = String(admin._id);
  await db.collection('adminMfa').deleteOne({ _id: id });
  await db.collection('sessions').deleteMany({ 'session.identity.userId': id });
  console.info('Two-step verification was reset and the account signed out. Sign in and set it up again at once.');
} catch {
  console.error('Reset failed. Check ADMIN_EMAIL, ADMIN_CONFIRM_DATABASE and the database connection.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
