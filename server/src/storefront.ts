import express, { type RequestHandler } from 'express';
import type { Db } from 'mongodb';
import { z } from 'zod';
import { requireCsrf } from './auth/security.js';
import { ApiError } from './auth/service.js';

const sectionIds = ['hero', 'categories', 'featured_products', 'deals', 'bestsellers', 'new_arrivals', 'brands', 'reviews', 'trust_support'] as const;
const link = z.string().max(2048).regex(/^(?:$|\/(?![\/\\])[^\s]*|https?:\/\/[^\s]+)$/i);
const section = z.strictObject({ id: z.enum(sectionIds), title: z.string().max(120), subtitle: z.string().max(250).optional(),
  enabled: z.boolean(), order: z.number().int().min(0).max(50), itemLimit: z.number().int().min(1).max(24).optional() });
const unique = (values: string[]) => new Set(values).size === values.length;
const productIds = z.array(z.string().min(1).max(120)).max(24).refine(unique, 'Duplicate product');
const settings = z.strictObject({
  sections: z.array(section).max(sectionIds.length).refine(rows => unique(rows.map(row => row.id)), 'Duplicate section'),
  announcement: z.strictObject({ enabled: z.boolean(), text: z.string().max(300), highlightText: z.string().max(40).optional(),
    linkText: z.string().max(60).optional(), linkUrl: link.optional() }),
  featuredProductIds: productIds, dealProductIds: productIds,
});
type Settings = z.infer<typeof settings>;

export function mountStorefront(app: express.Express, db: Db, authenticate: RequestHandler) {
  const collection = db.collection<{ _id: string; revision: number; settings: Settings; updatedBy: string; updatedAt: Date }>('storefrontSettings');
  const products = db.collection<{ _id: string; published: boolean; archived: boolean }>('products');
  const visible = async (ids: string[]) => {
    const found = new Set((await products.find({ _id: { $in: ids }, published: true, archived: false }, { projection: { _id: 1 } }).toArray()).map(row => row._id));
    return ids.filter(id => found.has(id));
  };
  app.get('/api/storefront', async (_req, res) => {
    const doc = await collection.findOne({ _id: 'homepage' });
    res.set('Cache-Control', 'no-store').json({ revision: doc?.revision ?? 0, settings: doc && {
      // Products removed or unpublished since saving are left out instead of breaking the page.
      ...doc.settings, featuredProductIds: await visible(doc.settings.featuredProductIds), dealProductIds: await visible(doc.settings.dealProductIds),
    } });
  });
  app.patch('/api/admin/storefront', authenticate, (req, _res, next) => {
    if (req.user?.role !== 'admin') throw new ApiError(403, 'Administrator required');
    next();
  }, requireCsrf, async (req, res) => {
    const body = z.strictObject({ revision: z.number().int().nonnegative(), settings }).parse(req.body);
    for (const ids of [body.settings.featuredProductIds, body.settings.dealProductIds])
      if ((await visible(ids)).length !== ids.length) throw new ApiError(400, 'A selected product is not available in the shop. Remove it and save again.');
    const conflict = () => new ApiError(409, 'The homepage changed in another session. Reload before saving.');
    try {
      const result = await collection.updateOne({ _id: 'homepage', revision: body.revision },
        { $set: { settings: body.settings, updatedBy: req.user!.id, updatedAt: new Date() }, $inc: { revision: 1 } }, { upsert: body.revision === 0 });
      if (!result.matchedCount && !result.upsertedCount) throw conflict();
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 11000) throw conflict();
      throw error;
    }
    res.json({ revision: body.revision + 1 });
  });
}
