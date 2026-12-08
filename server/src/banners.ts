import express from 'express';
import type { Connection } from 'mongoose';
import { z } from 'zod';
import { requireCsrf } from './auth/security.js';
import { ApiError } from './auth/service.js';

const media = z.string().max(500000).regex(/^(?:$|https?:\/\/[^\s]+|\/brand\/[\w.-]+|data:image\/(?:jpeg|png|webp);base64,[\w+/=]+)$/i);
const slide = z.object({
  id: z.string().min(1).max(120), heroMode: z.enum(['home','shop','gaming','brands','hot_deals','new_arrivals']),
  title: z.string().max(250), description: z.string().max(2000), eyebrow: z.string().max(150).optional(),
  imageUrl: media, mobileImageUrl: media.optional(), imageAlt: z.string().max(500).optional(),
  useCustomImage: z.boolean().optional(), useCustomCopy: z.boolean().optional(),
  imagePosition: z.string().max(40), textPosition: z.enum(['left','right']),
  ctaLabel: z.string().max(150), ctaUrl: z.string().max(2048).regex(/^(?:\/(?![\/\\])|https?:\/\/)/),
  isActive: z.boolean(), sortOrder: z.number().int().nonnegative()
});
const settings = z.object({heroSlides:z.array(slide).max(64), heroIntervalMs:z.number().int().min(2000).max(30000)});
export function mountBanners(app: express.Express, connection: Connection) {
  const collection = connection.db!.collection<{_id:string; revision:number; settings:z.infer<typeof settings>}>('storefrontBanners');
  app.get('/api/banners', async (_req,res) => {
    const doc = await collection.findOne({_id:'homepage'});
    res.set('Cache-Control','no-store').json({revision:doc?.revision ?? 0, settings:doc?.settings ?? null});
  });
  app.patch('/api/admin/banners', requireCsrf, express.json({limit:'4mb'}), async (req,res) => {
    const body = z.object({revision:z.number().int().nonnegative(), settings}).parse(req.body);
    const conflict = () => new ApiError(409,'Banners changed in another session. Reload before publishing.');
    try {
      const result = await collection.updateOne({_id:'homepage', revision:body.revision},
        {$set:{settings:body.settings}, $inc:{revision:1}}, {upsert:body.revision===0});
      if (!result.matchedCount && !result.upsertedCount) throw conflict();
    } catch (error) {
      if (error && typeof error==='object' && 'code' in error && error.code===11000) throw conflict();
      throw error;
    }
    res.json({revision:body.revision+1});
  });
}
