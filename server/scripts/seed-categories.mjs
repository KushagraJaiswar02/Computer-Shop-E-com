import mongoose from 'mongoose';
import { connectDatabase } from '../dist/config/database.js';
import { readEnvironment } from '../dist/config/env.js';
import { importStorefrontCategories } from '../dist/catalog/seed.js';

try {
  const connection = await connectDatabase(readEnvironment().MONGODB_URI);
  const count = await importStorefrontCategories(connection);
  console.info('Category migration complete. Entries processed:', count);
} catch {
  console.error('Category migration failed. Check connectivity, transactions and existing category identities.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
