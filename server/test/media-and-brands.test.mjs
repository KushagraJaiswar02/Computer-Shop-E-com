import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { detectImageFormat } from '../dist/catalog/media.js';
import { publicProduct } from '../dist/catalog/models.js';
import { createBrand, createProduct, editBrand } from '../dist/catalog/validation.js';
import { createApp } from '../dist/app.js';
import { registerCustomer } from '../dist/auth/service.js';
import { provisionFirstAdmin } from '../dist/auth/provisionAdmin.js';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { stripMetadata } from '../dist/catalog/metadata.js';

// Complete 1x1 images: uploads are parsed to remove metadata, so header-only stubs are not accepted.
const chunk = (type, data) => { const size = Buffer.alloc(4); size.writeUInt32BE(data.length);
  return Buffer.concat([size, Buffer.from(type), data, Buffer.alloc(4)]); };
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IHDR = chunk('IHDR', Buffer.from([0,0,0,1, 0,0,0,1, 8,0,0,0,0]));
const IDAT = chunk('IDAT', Buffer.from([0x78,0x9c,0x63,0x00,0x00,0x00,0x02,0x00,0x01]));
const IEND = chunk('IEND', Buffer.alloc(0));
const VALID_PNG = Buffer.concat([PNG_HEAD, IHDR, IDAT, IEND]);
const segment = (marker, data) => Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data]);
const JFIF = segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1'));
const SCAN = Buffer.concat([segment(0xda, Buffer.from([1,1,0,0,63,0])), Buffer.from([0x12,0xff,0x00,0x34]), Buffer.from([0xff,0xd9])]);
const VALID_JPEG = Buffer.concat([Buffer.from([0xff,0xd8]), JFIF, SCAN]);
const riff = (...chunks) => { const body = Buffer.concat([Buffer.from('WEBP'), ...chunks]); const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length); return Buffer.concat([Buffer.from('RIFF'), size, body]); };
const part = (type, data) => { const size = Buffer.alloc(4); size.writeUInt32LE(data.length);
  return Buffer.concat([Buffer.from(type), size, data, Buffer.alloc(data.length & 1)]); };
const VALID_WEBP = riff(part('VP8L', Buffer.from([0x2f,0,0,0,0,0])));

test('uploaded images lose location and camera metadata but keep orientation', () => {
  const secret = Buffer.from('GPS 18.5204N 73.8567E');
  const exif = turn => Buffer.concat([Buffer.from('Exif\0\0', 'latin1'),
    Buffer.from([0x4d,0x4d,0,42,0,0,0,8,0,1,1,0x12,0,3,0,0,0,1,0,turn,0,0,0,0,0,0]), secret]);
  const jpeg = stripMetadata(Buffer.concat([Buffer.from([0xff,0xd8]), JFIF, segment(0xe1, exif(6)), segment(0xfe, secret), SCAN, secret]), 'jpg');
  assert.equal(jpeg.includes(secret), false);
  assert.ok(jpeg.includes(Buffer.from([1,0x12,0,3,0,0,0,1,0,6])), 'orientation is kept');
  assert.ok(jpeg.includes(SCAN));
  assert.deepEqual(stripMetadata(Buffer.concat([PNG_HEAD, IHDR, chunk('tEXt', secret), IDAT, chunk('eXIf', secret), IEND, secret]), 'png'), VALID_PNG);
  const webp = stripMetadata(riff(part('VP8X', Buffer.from([0x0c,0,0,0,0,0,0,0,0,0])), part('VP8L', Buffer.from([0x2f,0,0,0,0,0])), part('EXIF', secret), part('XMP ', secret)), 'webp');
  assert.equal(webp.includes(secret), false);
  assert.equal(webp[20], 0);
  assert.equal(webp.readUInt32LE(4), webp.length - 8);
  for (const [bytes, format] of [[VALID_PNG, 'png'], [VALID_JPEG, 'jpg'], [VALID_WEBP, 'webp']]) assert.deepEqual(stripMetadata(bytes, format), bytes);
  assert.throws(() => stripMetadata(Buffer.concat([PNG_HEAD, IHDR]), 'png'));
  assert.throws(() => stripMetadata(Buffer.from([0xff,0xd8,0xff,0xe0,0xff,0xff,0,0,0,0,0,0]), 'jpg'));
});

test('detectImageFormat validates JPEG, PNG, WebP magic bytes and rejects invalid payloads', () => {
  assert.deepEqual(detectImageFormat(VALID_PNG), { ext: 'png', mimeType: 'image/png' });
  assert.deepEqual(detectImageFormat(VALID_JPEG), { ext: 'jpg', mimeType: 'image/jpeg' });
  assert.deepEqual(detectImageFormat(VALID_WEBP), { ext: 'webp', mimeType: 'image/webp' });
  assert.equal(detectImageFormat(Buffer.from('<html>not an image</html>')), null);
  assert.equal(detectImageFormat(Buffer.alloc(4)), null);
});

test('brand and multi-image product schemas validate normalized slugs and preserve legacy single-image products', () => {
  const brand = createBrand.parse({
    slug: 'asus-rog',
    name: 'ASUS ROG',
    description: 'Gaming hardware',
    logoUrl: '/api/media/files/11111111-1111-4111-8111-111111111111.png',
    seriesList: [{ id: 'strix', name: 'Strix' }],
  });
  assert.equal(brand.slug, 'asus-rog');
  assert.throws(() => createBrand.parse({ slug: 'Invalid Slug!', name: 'Bad' }));
  assert.throws(() => editBrand.parse({}));

  const legacy = createProduct.parse({
    slug: 'legacy-gpu',
    name: 'Legacy GPU',
    sku: 'LEG-1',
    brandId: 'asus-rog',
    brandName: 'ASUS ROG',
    categoryId: 'gpus',
    priceMinor: 49900,
    images: ['/brand/hero-gaming.webp'],
  });
  assert.equal(legacy.images.length, 1);
  assert.equal(legacy.media, undefined);

  const multi = createProduct.parse({
    slug: 'multi-gpu',
    name: 'Multi GPU',
    sku: 'MUL-1',
    brandId: 'asus-rog',
    brandName: 'ASUS ROG',
    categoryId: 'gpus',
    priceMinor: 59900,
    images: ['/api/media/files/11111111-1111-4111-8111-111111111111.png', 'https://cdn.example.com/2.png'],
    media: [
      { url: '/api/media/files/11111111-1111-4111-8111-111111111111.png', alt: 'Front view', mediaId: '11111111-1111-4111-8111-111111111111' },
      { url: 'https://cdn.example.com/2.png', alt: 'Side view' },
    ],
  });
  assert.equal(multi.media?.length, 2);

  const serialized = publicProduct(
    {
      ...legacy,
      _id: legacy.slug,
      stock: 5,
      published: true,
      archived: false,
      discountPercent: 0,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    },
    new Map([['gpus', 'Graphics Cards']])
  );
  assert.deepEqual(serialized.images, ['/brand/hero-gaming.webp']);
  assert.equal('media' in serialized, false);
});

test('media uploads, brand CRUD, inline brand creation, and multi-image products enforce auth and integrity', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t);
  const uploadDir = await mkdtemp(path.join(os.tmpdir(), 'compshop-media-'));
  process.env.MEDIA_DIR = uploadDir;
  t.after(async () => {
    delete process.env.MEDIA_DIR;
    await rm(uploadDir, { recursive: true, force: true });
  });

  const password = randomBytes(24).toString('hex');
  await registerCustomer({ name: 'Customer', email: 'cust@example.test', password });
  await provisionFirstAdmin(connection, { name: 'Admin', email: 'admin@example.test', password });

  const app = await createApp({ ...env, TRUST_PROXY: '127.0.0.1' }, connection);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  function makeClient() {
    let cookie = '';
    let csrf = '';
    return {
      async json(p, method = 'GET', body, extra = {}) {
        const res = await fetch(base + p, {
          method,
          headers: {
            Origin: env.FRONTEND_ORIGINS[0],
            'X-Forwarded-Proto': 'https',
            Cookie: cookie,
            'X-CSRF-Token': csrf,
            'Content-Type': 'application/json',
            ...extra,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (res.headers.has('set-cookie')) cookie = res.headers.getSetCookie().find(c => c.includes('compshop.sid=')).split(';')[0];
        const data = res.status === 204 ? null : await res.json();
        if (data?.csrfToken) csrf = data.csrfToken;
        return { status: res.status, data };
      },
      async upload(p, bytes, filename = 'img.png', mime = 'image/png') {
        const form = new FormData();
        form.append('file', new Blob([bytes], { type: mime }), filename);
        form.append('alt', 'Test image');
        const res = await fetch(base + p, {
          method: 'POST',
          headers: {
            Origin: env.FRONTEND_ORIGINS[0],
            'X-Forwarded-Proto': 'https',
            Cookie: cookie,
            'X-CSRF-Token': csrf,
          },
          body: form,
        });
        return { status: res.status, data: await res.json() };
      },
    };
  }

  const guest = makeClient();
  const customer = makeClient();
  const admin = makeClient();
  await customer.json('/auth/csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1' });
  await customer.json('/auth/login', 'POST', { email: 'cust@example.test', password });
  await admin.json('/auth/csrf', 'POST', {}, { 'X-CSRF-Bootstrap': '1' });
  await admin.json('/auth/login', 'POST', { email: 'admin@example.test', password });

  // Upload authorization
  assert.equal((await guest.upload('/admin/media', VALID_PNG)).status, 401);
  assert.equal((await customer.upload('/admin/media', VALID_PNG)).status, 403);

  // Invalid file bytes rejected
  assert.equal((await admin.upload('/admin/media', Buffer.from('not-an-image'), 'bad.png', 'image/png')).status, 400);

  // Valid PNG & JPEG uploads succeed
  const up1 = await admin.upload('/admin/media', VALID_PNG, 'front.png', 'image/png');
  const up2 = await admin.upload('/admin/media', VALID_JPEG, 'side.jpg', 'image/jpeg');
  assert.equal(up1.status, 201);
  assert.equal(up2.status, 201);

  const served = await fetch(`http://127.0.0.1:${server.address().port}${up1.data.media.url}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');

  // A redeploy starts with an empty disk: the image must still be served, byte for byte.
  await rm(uploadDir, { recursive: true, force: true });
  const redeployed = await fetch(`http://127.0.0.1:${server.address().port}${up1.data.media.url}`);
  assert.equal(redeployed.status, 200);
  assert.deepEqual(Buffer.from(await redeployed.arrayBuffer()), VALID_PNG);

  // Brand CRUD + duplicate prevention
  const cat = await admin.json('/admin/categories', 'POST', { slug: 'gpus', name: 'GPUs' });
  assert.equal(cat.status, 201);

  const b1 = await admin.json('/admin/brands', 'POST', {
    slug: 'nvidia',
    name: 'NVIDIA',
    description: 'Graphics',
    logoUrl: up1.data.media.url,
    seriesList: [{ id: 'geforce-rtx', name: 'GeForce RTX' }],
  });
  assert.equal(b1.status, 201);
  assert.equal((await admin.json('/admin/brands', 'POST', { slug: 'nvidia-2', name: 'nvidia' })).status, 409);

  // Forged mediaId rejected
  const forged = await admin.json('/admin/products', 'POST', {
    slug: 'forged-product',
    name: 'Forged',
    sku: 'FRG-1',
    brandId: 'nvidia',
    brandName: 'NVIDIA',
    categoryId: 'gpus',
    priceMinor: 10000,
    images: ['https://evil.example.com/x.png'],
    media: [{ url: 'https://evil.example.com/x.png', alt: 'Fake', mediaId: up1.data.media.id }],
  });
  assert.equal(forged.status, 400);

  // Product with multiple ordered images
  const created = await admin.json('/admin/products', 'POST', {
    slug: 'rtx-4090',
    name: 'RTX 4090',
    sku: 'RTX4090',
    brandId: 'nvidia',
    brandName: 'NVIDIA',
    categoryId: 'gpus',
    priceMinor: 15990000,
    images: [up1.data.media.url, up2.data.media.url],
    media: [
      { url: up1.data.media.url, alt: 'Front', mediaId: up1.data.media.id },
      { url: up2.data.media.url, alt: 'Side', mediaId: up2.data.media.id },
    ],
  });
  assert.equal(created.status, 201);

  // Reorder images (make up2 primary)
  const patched = await admin.json('/admin/products/rtx-4090', 'PATCH', {
    images: [up2.data.media.url, up1.data.media.url],
    media: [
      { url: up2.data.media.url, alt: 'Side primary', mediaId: up2.data.media.id },
      { url: up1.data.media.url, alt: 'Front', mediaId: up1.data.media.id },
    ],
  });
  assert.equal(patched.status, 204);

  // Brand & used media cannot be deleted while referenced
  assert.equal((await admin.json('/admin/brands/nvidia', 'DELETE', {})).status, 409);
  assert.equal((await admin.json(`/admin/media/${up1.data.media.id}`, 'DELETE', {})).status, 409);
  const spare = await admin.upload('/admin/media', VALID_PNG, 'spare.png', 'image/png');
  // A picture recorded on a past order outlives the product that used it.
  await connection.db.collection('orders').insertOne({ items: [{ imageUrl: spare.data.media.url }] }, { bypassDocumentValidation: true });
  assert.equal((await admin.json(`/admin/media/${spare.data.media.id}`, 'DELETE', {})).status, 409);
  await connection.db.collection('orders').deleteMany({ 'items.imageUrl': spare.data.media.url });
  assert.equal((await admin.json(`/admin/media/${spare.data.media.id}`, 'DELETE', {})).status, 204);
  assert.equal(await connection.db.collection('mediaFiles').countDocuments(), 2);
});
