import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { connectDatabase } from '../dist/config/database.js';
import { readEnvironment } from '../dist/config/env.js';
import { provisionFirstAdmin } from '../dist/auth/provisionAdmin.js';

try {
  const env = readEnvironment();
  const options = new MongoClient(env.MONGODB_URI).options;
  if (env.NODE_ENV !== 'development' || options.dbName !== 'compshop_dev' || process.env.ADMIN_CONFIRM_DATABASE !== 'compshop_dev') {
    throw new Error('Use NODE_ENV=development and explicitly confirm the compshop_dev database.');
  }
  const credentials = { name: process.env.ADMIN_NAME, email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD };
  delete process.env.ADMIN_PASSWORD;
  const connection = await connectDatabase(env.MONGODB_URI);
  const admin = await provisionFirstAdmin(connection, credentials);
  console.log(`Administrator created: ${admin.email} (${admin.id})`);
} catch (error) {
  // Driver and validation errors may contain connection strings or submitted values.
  console.error('Admin provisioning failed. Verify the development configuration, input and whether an account or administrator already exists.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
