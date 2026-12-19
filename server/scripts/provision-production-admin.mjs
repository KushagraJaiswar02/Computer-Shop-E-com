import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { connectDatabase } from '../dist/config/database.js';
import { readEnvironment } from '../dist/config/env.js';
import { provisionFirstAdmin } from '../dist/auth/provisionAdmin.js';

let credentials;
try {
  const env = readEnvironment();
  const dbName = new MongoClient(env.MONGODB_URI).options.dbName?.trim();
  if (
    env.NODE_ENV !== 'production' ||
    !dbName ||
    dbName.toLowerCase() === 'compshop_dev' ||
    process.env.ADMIN_CONFIRM_DATABASE !== dbName
  ) {
    throw new Error('Production environment and exact ADMIN_CONFIRM_DATABASE confirmation are required.');
  }

  credentials = {
    name: process.env.ADMIN_NAME,
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  };
  delete process.env.ADMIN_PASSWORD;

  const connection = await connectDatabase(env.MONGODB_URI);
  const admin = await provisionFirstAdmin(connection, credentials);
  console.log(`Administrator created: ${admin.email} (${admin.id})`);
} catch {
  // Driver and validation errors may contain connection strings or submitted values.
  console.error(
    'Production admin provisioning failed. Verify NODE_ENV=production, ADMIN_CONFIRM_DATABASE, input, and whether an account or administrator already exists.'
  );
  process.exitCode = 1;
} finally {
  if (credentials) credentials.password = undefined;
  await mongoose.disconnect();
}
