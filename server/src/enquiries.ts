import { randomUUID } from 'node:crypto';
import express, { type RequestHandler } from 'express';
import { MongoServerError, type Db } from 'mongodb';
import { z } from 'zod';
import { requireCsrf } from './auth/security.js';
import { ApiError, authenticatedUser } from './auth/service.js';
import { networkKey } from './auth/rateLimit.js';
import { emptyBody } from './auth/validation.js';
import { slug } from './catalog/validation.js';
import type { ProductRow } from './catalog/models.js';

const statuses = ['New', 'Under Review', 'Quotation Sent', 'Resolved'] as const;
const renamed = { 'In Review': 'Under Review', Closed: 'Resolved' } as const;
// Control characters other than newline and tab are rejected; React escapes the rest on output.
const plain = /^[^\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]*$/;
const text = (max: number) => z.string().trim().min(1).max(max).regex(plain);
const submissionType = z.enum(['component_availability', 'bulk_procurement', 'product_question']);
const submission = z.strictObject({
  requestId: z.uuid(), customerName: text(80), email: z.email().max(254),
  phone: z.string().trim().max(32).regex(/^[+\d\s().-]+$/).refine(value => /^\d{7,15}$/.test(value.replace(/\D/g, ''))).optional(),
  companyName: text(120).optional(), targetBudget: text(60).optional(), message: text(2000),
  enquiryType: submissionType, productId: slug.optional(),
// A product question needs its product; the other requests need a phone number to call back.
}).refine(value => value.enquiryType === 'product_question' ? !!value.productId : !value.productId && !!value.phone);
// The product is copied when the question is asked, so it stays readable after the listing changes.
type ProductSnapshot = { id: string; name: string; sku: string; priceMinor: number; imageUrl?: string };
type Enquiry = Omit<z.infer<typeof submission>, 'productId'> & { _id: string; userId?: string; product?: ProductSnapshot;
  note?: string; updatedBy?: string; mail?: string; status: typeof statuses[number]; createdAt: Date; updatedAt: Date };

const number = z.string().regex(/^[1-9]\d{0,4}$/).transform(Number);
const listing = z.strictObject({ page: number.default(1), limit: number.pipe(z.number().max(100)).default(20),
  q: z.string().trim().min(1).max(100).optional(), status: z.enum([...statuses, 'open']).optional(),
  type: submissionType.optional(), sort: z.enum(['date-desc', 'date-asc']).default('date-desc') });
type Limit = (res: express.Response, scope: string, key: string, limit: number, windowSeconds: number) => Promise<void>;

const view = ({ _id, requestId: _request, userId: _user, updatedAt: _updated, note: _note, updatedBy: _by, mail: _mail, ...row }: Enquiry) => ({ id: _id, ...row });
const staffView = (row: Enquiry) => ({ ...view(row), note: row.note ?? '', updatedAt: row.updatedAt, hasAccount: !!row.userId });

export async function prepareEnquiries(db: Db) {
  const rows = db.collection<Enquiry>('enquiries');
  for (const [from, to] of Object.entries(renamed)) await rows.updateMany({ status: from as never }, { $set: { status: to } });
  await rows.createIndex({ requestId: 1 }, { unique: true });
  await rows.createIndex({ createdAt: -1, _id: -1 });
  await rows.createIndex({ status: 1, createdAt: -1 });
  await rows.createIndex({ userId: 1, createdAt: -1 }, { sparse: true });
  await rows.createIndex({ email: 1, createdAt: -1 });
}

export function publicEnquiries(db: Db, secret: string, limit: Limit, authenticate: RequestHandler, received: () => void) {
  const router = express.Router(), rows = db.collection<Enquiry>('enquiries');
  router.post('/', requireCsrf, async (req, res) => {
    await limit(res, 'enquiry-ip', networkKey(req.ip ?? ''), 5, 3600);
    await limit(res, 'enquiry-all', 'all', 200, 3600);
    const { productId, ...input } = submission.parse(req.body);
    input.email = input.email.toLowerCase();
    // A repeated click or a retry after a lost response returns the first record.
    const repeat = await rows.findOne({ $or: [{ requestId: input.requestId },
      { email: input.email, message: input.message, ...(productId && { 'product.id': productId }), createdAt: { $gt: new Date(Date.now() - 10 * 60000) } }] });
    if (repeat) { res.status(200).json({ id: repeat._id }); return; }
    let product: ProductSnapshot | undefined;
    if (productId) {
      const row = await db.collection<ProductRow>('products').findOne({ _id: productId, published: true, archived: false },
        { projection: { name: 1, sku: 1, priceMinor: 1, images: 1, media: 1 } });
      if (!row) throw new ApiError(404, 'This product is no longer available.');
      const imageUrl = row.images?.[0] ?? row.media?.[0]?.url;
      product = { id: row._id, name: row.name, sku: row.sku, priceMinor: row.priceMinor, ...(imageUrl && { imageUrl }) };
    }
    const user = req.session.identity ? await authenticatedUser(req.session.identity, secret) : null;
    const now = new Date(), row: Enquiry = { _id: randomUUID(), ...input, ...(product && { product }), ...(user && { userId: user.id }), status: 'New', createdAt: now, updatedAt: now };
    try { await rows.insertOne(row); }
    catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
      res.status(200).json({ id: (await rows.findOne({ requestId: input.requestId }))!._id });
      return;
    }
    res.status(201).json({ id: row._id });
    received();
  });
  router.get('/mine', authenticate, async (req, res) => {
    z.strictObject({}).parse(req.query);
    const found = await rows.find({ userId: req.user!.id }).sort({ createdAt: -1 }).limit(100).toArray();
    res.json({ enquiries: found.map(view) });
  });
  return router;
}

export function adminEnquiries(db: Db, authenticate: RequestHandler) {
  const router = express.Router(), rows = db.collection<Enquiry>('enquiries');
  const admin: RequestHandler = (req, _res, next) => { if (req.user?.role !== 'admin') throw new ApiError(403, 'Administrator required'); next(); };
  router.get('/enquiries', authenticate, admin, async (req, res) => {
    const query = listing.parse(req.query), match: Record<string, unknown> = {};
    if (query.status) match.status = query.status === 'open' ? { $in: ['New', 'Under Review', 'Quotation Sent'] } : query.status;
    if (query.type) match.enquiryType = query.type;
    if (query.q) {
      const pattern = new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      match.$or = ['customerName', 'email', 'phone', 'companyName', 'message', 'product.name', 'product.sku'].map(field => ({ [field]: pattern }));
    }
    const [found, total] = await Promise.all([
      rows.find(match, { maxTimeMS: 5000 }).sort({ createdAt: query.sort === 'date-asc' ? 1 : -1, _id: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).toArray(),
      rows.countDocuments(match, { maxTimeMS: 5000 }),
    ]);
    res.json({ enquiries: found.map(staffView), total, page: query.page, limit: query.limit });
  });
  router.patch('/enquiries/:id', authenticate, admin, requireCsrf, async (req, res) => {
    emptyBody.parse(req.query);
    const change = z.strictObject({ status: z.enum(statuses).optional(), note: z.string().trim().max(2000).regex(plain).optional() })
      .refine(value => value.status !== undefined || value.note !== undefined).parse(req.body);
    const result = await rows.updateOne({ _id: z.uuid().parse(req.params.id) }, { $set: { ...change, updatedBy: req.user!.id, updatedAt: new Date() } });
    if (!result.matchedCount) throw new ApiError(404, 'Enquiry not found');
    res.sendStatus(204);
  });
  return router;
}
