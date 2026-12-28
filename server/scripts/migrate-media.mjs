// Copies images uploaded to local disk (before database storage) into MongoDB. Safe to run again.
// Usage: pnpm --filter @compshop/server build && MEDIA_DIR=/old/uploads pnpm --filter @compshop/server migrate:media
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { Binary } from 'mongodb';
import { connectDatabase } from '../dist/config/database.js';
import { readEnvironment } from '../dist/config/env.js';
import { detectImageFormat, resolveMediaDir } from '../dist/catalog/media.js';
import { stripMetadata } from '../dist/catalog/metadata.js';

try {
  const connection = await connectDatabase(readEnvironment().MONGODB_URI);
  const files = connection.db.collection('mediaFiles');
  let copied = 0, present = 0;
  const missing = [];
  for await (const asset of connection.db.collection('mediaAssets').find()) {
    if (await files.findOne({ _id: asset.filename }, { projection: { _id: 1 } })) { present++; continue; }
    const data = await readFile(path.join(resolveMediaDir(), path.basename(asset.filename))).catch(() => null);
    if (!data) { missing.push(asset.filename); continue; }
    const format = detectImageFormat(data);
    let clean;
    try { clean = stripMetadata(data, format.ext); } catch { missing.push(asset.filename); continue; }
    await files.insertOne({ _id: asset.filename, data: new Binary(clean) });
    await connection.db.collection('mediaAssets').updateOne({ _id: asset._id }, { $set: { sizeBytes: clean.length } });
    copied++;
  }
  console.info(`Images copied: ${copied}. Already stored: ${present}. Missing or damaged: ${missing.length}.`);
  if (missing.length) { console.info('Upload these again:', missing.join(', ')); process.exitCode = 1; }
} catch {
  console.error('Image migration failed. Check the database connection and MEDIA_DIR.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
