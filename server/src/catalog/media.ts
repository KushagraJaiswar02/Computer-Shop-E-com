import { randomUUID } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Router, type Request, type RequestHandler } from 'express';
import type { Connection } from 'mongoose';
import { Binary, type Db } from 'mongodb';
import { z } from 'zod';
import { ApiError } from '../auth/service.js';
import { requireCsrf } from '../auth/security.js';
import { emptyBody } from '../auth/validation.js';
import { stripMetadata } from './metadata.js';

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_MULTIPART_BYTES = MAX_MEDIA_BYTES + 256 * 1024;

export interface MediaAssetRow {
  _id: string;
  filename: string;
  originalName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  alt: string;
  url: string;
  createdBy: string;
  createdAt: Date;
}

const safeFilename = /^[a-f0-9-]{36}\.(?:jpg|png|webp)$/;
const uuidParam = z.uuid();
const listQuery = z.strictObject({
  page: z.string().regex(/^[1-9]\d{0,4}$/).transform(Number).default(1),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).pipe(z.number().max(60)).default(24),
  q: z.string().trim().max(100).optional(),
});

// Image bytes live in MongoDB: they survive redeploys and are covered by database backups.
export type MediaFileRow = { _id: string; data: Binary };
const files = (db: Db) => db.collection<MediaFileRow>('mediaFiles');

// Only read for files uploaded before images moved into the database.
export function resolveMediaDir(): string {
  return process.env.MEDIA_DIR?.trim()
    ? path.resolve(process.env.MEDIA_DIR.trim())
    : path.resolve(process.cwd(), 'uploads');
}

export function detectImageFormat(bytes: Buffer): { ext: 'jpg' | 'png' | 'webp'; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' } | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mimeType: 'image/webp' };
  }
  return null;
}

async function readRequestBuffer(req: Request, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new ApiError(413, 'Uploaded file exceeds the 5 MB limit.');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total);
}

export function serializeMedia(row: MediaAssetRow) {
  return {
    id: row._id,
    filename: row.filename,
    originalName: row.originalName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    alt: row.alt,
    url: row.url,
    createdAt: row.createdAt.toISOString(),
  };
}

export function publicMedia(db: Db, mediaDir = resolveMediaDir()) {
  const api = Router();
  api.get('/media/files/:filename', async (req, res) => {
    const filename = req.params.filename;
    if (!safeFilename.test(filename)) {
      throw new ApiError(404, 'Media file not found');
    }
    const stored = await files(db).findOne({ _id: filename });
    const data = stored ? Buffer.from(stored.data.buffer) : await readFile(path.join(mediaDir, filename)).catch(() => null);
    if (!data) throw new ApiError(404, 'Media file not found');
    const ext = filename.split('.').pop();
    const contentType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(data);
  });
  return api;
}

export function adminMedia(connection: Connection, authenticate: RequestHandler, mediaDir = resolveMediaDir()) {
  const api = Router();
  const assets = connection.db!.collection<MediaAssetRow>('mediaAssets');
  const products = connection.db!.collection('products');
  const brands = connection.db!.collection('brands');

  api.use(authenticate, (req, res, next) => {
    if (req.user?.role !== 'admin') throw new ApiError(403, 'Administrator required');
    if (['GET', 'HEAD'].includes(req.method)) return next();
    return requireCsrf(req, res, next);
  });

  api.get('/media', async (req, res) => {
    const { page, limit, q } = listQuery.parse(req.query);
    const filter = q
      ? {
          $or: [
            { originalName: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
            { alt: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
          ],
        }
      : {};
    const [items, total] = await Promise.all([
      assets.find(filter, { maxTimeMS: 3000 }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
      assets.countDocuments(filter, { maxTimeMS: 3000 }),
    ]);
    res.json({ items: items.map(serializeMedia), total, page, limit });
  });

  api.post('/media', async (req, res) => {
    const contentType = req.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      throw new ApiError(415, 'Multipart form data is required.');
    }
    const raw = await readRequestBuffer(req, MAX_MULTIPART_BYTES);
    let form: FormData;
    try {
      form = await new Response(new Uint8Array(raw), { headers: { 'content-type': contentType } }).formData();
    } catch {
      throw new ApiError(400, 'Invalid multipart upload payload.');
    }
    const entry = form.get('file');
    if (!(entry instanceof File)) {
      throw new ApiError(400, 'An image file field named "file" is required.');
    }
    if (entry.size === 0) {
      throw new ApiError(400, 'Uploaded image file is empty.');
    }
    if (entry.size > MAX_MEDIA_BYTES) {
      throw new ApiError(413, 'Image file must be 5 MB or smaller.');
    }
    const uploaded = Buffer.from(await entry.arrayBuffer());
    const detected = detectImageFormat(uploaded);
    if (!detected) {
      throw new ApiError(400, 'Only JPEG, PNG, and WebP images are supported.');
    }
    let bytes: Buffer;
    try {
      bytes = stripMetadata(uploaded, detected.ext);
    } catch {
      throw new ApiError(400, 'The image file is damaged. Export it again and retry.');
    }

    const altRaw = form.get('alt');
    const alt = typeof altRaw === 'string' ? altRaw.trim().slice(0, 200) : '';
    const originalName = (entry.name || `upload.${detected.ext}`).replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const id = randomUUID();
    const filename = `${id}.${detected.ext}`;
    const url = `/api/media/files/${filename}`;
    await files(connection.db!).insertOne({ _id: filename, data: new Binary(bytes) });

    const doc: MediaAssetRow = {
      _id: id,
      filename,
      originalName,
      mimeType: detected.mimeType,
      sizeBytes: bytes.length,
      alt,
      url,
      createdBy: req.user!.id,
      createdAt: new Date(),
    };

    try {
      await assets.insertOne(doc);
    } catch (error) {
      await files(connection.db!).deleteOne({ _id: filename });
      throw error;
    }

    res.status(201).json({ media: serializeMedia(doc) });
  });

  api.delete('/media/:id', async (req, res) => {
    emptyBody.parse(req.body);
    const id = uuidParam.parse(req.params.id);
    const asset = await assets.findOne({ _id: id });
    if (!asset) throw new ApiError(404, 'Media asset not found');

    const [inProduct, inBrand, inOrder] = await Promise.all([
      products.findOne({ $or: [{ images: asset.url }, { 'media.mediaId': id }] }, { projection: { _id: 1 } }),
      brands.findOne({ logoUrl: asset.url }, { projection: { _id: 1 } }),
      connection.db!.collection('orders').findOne({ 'items.imageUrl': asset.url }, { projection: { _id: 1 } }),
    ]);
    if (inProduct || inBrand) {
      throw new ApiError(409, 'Media asset is currently in use and cannot be deleted.');
    }
    if (inOrder) throw new ApiError(409, 'Media asset is part of a past order and cannot be deleted.');

    await assets.deleteOne({ _id: id });
    await files(connection.db!).deleteOne({ _id: asset.filename });
    await unlink(path.join(mediaDir, asset.filename)).catch(() => undefined);
    res.sendStatus(204);
  });

  return api;
}
