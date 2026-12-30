// Sets a new password for one administrator, for when the website recovery cannot be used.
// Usage: ADMIN_EMAIL=... ADMIN_PASSWORD=<at least 12 characters> ADMIN_CONFIRM_DATABASE=<database> node --env-file-if-exists=.env scripts/reset-admin-password.mjs
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { connectDatabase } from '../dist/config/database.js';
import { readEnvironment } from '../dist/config/env.js';
import { hashPassword, replacePassword } from '../dist/auth/service.js';
import { adminPassword } from '../dist/auth/validation.js';

try {
  const password = adminPassword.parse(process.env.ADMIN_PASSWORD);
  delete process.env.ADMIN_PASSWORD;
  const env = readEnvironment();
  const name = new MongoClient(env.MONGODB_URI).options.dbName;
  if (!process.env.ADMIN_EMAIL || process.env.ADMIN_CONFIRM_DATABASE !== name) throw new Error('confirmation');
  const { db } = await connectDatabase(env.MONGODB_URI);
  const admin = await db.collection('users').findOne({ email: process.env.ADMIN_EMAIL.trim().toLowerCase(), role: 'admin' });
  if (!admin) throw new Error('missing');
  const id = String(admin._id);
  if (!await replacePassword(id, await hashPassword(password))) throw new Error('inactive');
  await db.collection('sessions').deleteMany({ 'session.identity.userId': id });
  await db.collection('adminSecurityAudit').insertOne({ actorId: 'server-operator', targetId: id, action: 'password_reset_by_operator', at: new Date() });
  console.info('The password was changed and the account signed out. Two-step verification was not changed.');
} catch {
  console.error('Reset failed. Check ADMIN_EMAIL, ADMIN_PASSWORD (12 to 128 characters), ADMIN_CONFIRM_DATABASE and the database connection.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
