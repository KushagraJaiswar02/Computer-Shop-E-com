import { randomUUID } from 'node:crypto';
import { MongoServerError, type ClientSession, type Filter, type Sort } from 'mongodb';
import type { Connection } from 'mongoose';
import { ApiError } from '../auth/service.js';
import { publicBrand, publicCategory, publicProduct, type AuditRow, type BrandRow, type CategoryRow, type ProductRow } from './models.js';
import { createProduct, isPayable, maxStock, type BrandInput, type BrandPatch, type CategoryInput, type ProductInput, type Adjustment, type Listing } from './validation.js';
import type { MediaAssetRow } from './media.js';


const visible = { published: true, archived: false };
const missing = () => new ApiError(404, 'Catalogue item not found');

function discount(price: number, original: number | null) {
  if (original === null) return 0;
  if (original < price) throw new ApiError(400, 'Original price must cover the selling price');
  return original ? Math.round((original - price) * 100 / original) : 0;
}

export class Catalog {
  private readonly products;
  private readonly categories;
  private readonly brands;
  private readonly mediaAssets;
  private readonly audit;
  constructor(private readonly connection: Connection) {
    this.products = connection.db!.collection<ProductRow>('products');
    this.categories = connection.db!.collection<CategoryRow>('categories');
    this.brands = connection.db!.collection<BrandRow>('brands');
    this.mediaAssets = connection.db!.collection<MediaAssetRow>('mediaAssets');
    this.audit = connection.db!.collection<AuditRow>('catalogAudit');
  }

  async facets(category?: string) {
    const match = category ? {...visible, categoryId:category} : visible;
    const [bounds, brands, specs] = await Promise.all([
      this.products.aggregate([{$match:match}, {$group:{_id:null,min:{$min:'$priceMinor'},max:{$max:'$priceMinor'}}}]).next(),
      this.products.aggregate([{$match:match}, {$group:{_id:'$brandId',name:{$first:'$brandName'}}}, {$sort:{name:1}}, {$project:{_id:0,id:'$_id',name:1}}]).toArray(),
      category ? this.products.aggregate([{$match:match}, {$unwind:'$attributes'}, {$group:{_id:'$attributes.name',values:{$addToSet:'$attributes.value'}}}, {$sort:{_id:1}}]).toArray() : [],
    ]);
    return {min:(bounds?.min ?? 0)/100,max:(bounds?.max ?? 0)/100,brands,specs};
  }

  private async write<T>(operation: (session: ClientSession) => Promise<T>) {
    try {
      return await this.connection.getClient().withSession(session => session.withTransaction(() => operation(session), {
        readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority', journal: true },
      }));
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw new ApiError(409, 'Catalogue identifier already exists');
      throw error;
    }
  }

  private event(session: ClientSession, actorId: string, action: string, target: string, fields?: string[]) {
    return this.audit.insertOne({ _id: randomUUID(), actorId, action, target, at: new Date(), fields }, { session });
  }

  async categoryTree(id?: string) {
    const items = await this.categories.find(id ? { $or: [{ _id: id }, { parentId: id }] } : {}).sort({ order: 1, _id: 1 }).toArray();
    const children = new Map<string, ReturnType<typeof publicCategory>[]>();
    for (const c of items) {
      if (c.parentId) {
        const group = children.get(c.parentId) ?? [];
        group.push(publicCategory(c));
        children.set(c.parentId, group);
      }
    }
    const roots = items.filter(c => id ? c._id === id : c.parentId === null);
    if (id && !roots.length) throw missing();
    return roots.map(c => ({ ...publicCategory(c), subcategories: children.get(c._id) ?? [] }));
  }

  // Touch each reference in the transaction to serialize assignment with category deletion.
  private async reference(id: string, parentId: string | null, session: ClientSession) {
    const result = await this.categories.updateOne({ _id: id, parentId }, { $inc: { revision: 1 } }, { session });
    if (!result.matchedCount) throw new ApiError(400, 'Invalid category relationship');
  }

  async createCategory(actor: string, { slug, ...data }: CategoryInput) {
    return this.write(async session => {
      if (data.parentId) await this.reference(data.parentId, null, session);
      const row = { _id: slug, ...data, revision: 0 };
      await this.categories.insertOne(row, { session });
      await this.event(session, actor, 'category.create', slug);
      return publicCategory(row);
    });
  }

  async editCategory(actor: string, id: string, patch: Partial<Omit<CategoryInput,'slug'|'parentId'>>) {
    return this.write(async session => {
      const row = await this.categories.findOneAndUpdate({ _id: id }, { $set: patch }, { session, returnDocument: 'after' });
      if (!row) throw missing();
      await this.event(session, actor, 'category.edit', id, Object.keys(patch));
      return publicCategory(row);
    });
  }

  async deleteCategory(actor: string, id: string) {
    return this.write(async session => {
      const used = await this.products.findOne({ $or: [{ categoryId: id }, { subcategoryId: id }] }, { session, projection: { _id: 1 } });
      if (used || await this.categories.findOne({ parentId: id }, { session, projection: { _id: 1 } }))
        throw new ApiError(409, 'Category is still referenced');
      if (!(await this.categories.deleteOne({ _id: id }, { session })).deletedCount) throw missing();
      await this.event(session, actor, 'category.delete', id);
    });
  }

  private async verifyLogoUrl(logoUrl: string | null | undefined, session: ClientSession) {
    if (!logoUrl || !logoUrl.startsWith('/api/media/files/')) return;
    const exists = await this.mediaAssets.findOne({ url: logoUrl }, { session, projection: { _id: 1 } });
    if (!exists) throw new ApiError(400, 'Invalid uploaded brand logo reference');
  }

  private async verifyMediaItems(media: ProductInput['media'], session: ClientSession) {
    if (!media?.length) return;
    const withId = media.filter((m): m is typeof m & { mediaId: string } => Boolean(m.mediaId));
    if (!withId.length) {
      for (const item of media) {
        if (item.url.startsWith('/api/media/files/')) {
          const exists = await this.mediaAssets.findOne({ url: item.url }, { session, projection: { _id: 1 } });
          if (!exists) throw new ApiError(400, 'Invalid uploaded media reference');
        }
      }
      return;
    }
    const ids = [...new Set(withId.map(m => m.mediaId))];
    const rows = await this.mediaAssets.find({ _id: { $in: ids } }, { session }).toArray();
    const byId = new Map(rows.map(r => [r._id, r]));
    for (const item of media) {
      if (item.mediaId) {
        const asset = byId.get(item.mediaId);
        if (!asset || asset.url !== item.url) throw new ApiError(400, 'Invalid uploaded media reference');
      } else if (item.url.startsWith('/api/media/files/')) {
        const exists = await this.mediaAssets.findOne({ url: item.url }, { session, projection: { _id: 1 } });
        if (!exists) throw new ApiError(400, 'Invalid uploaded media reference');
      }
    }
  }

  async listBrands(includeCounts = false) {
    const items = await this.brands.find({}).sort({ name: 1, _id: 1 }).toArray();
    if (!includeCounts) return items.map(b => publicBrand(b));
    const counts = await this.products.aggregate<{ _id: string; count: number }>([
      { $match: { archived: false } },
      { $group: { _id: '$brandId', count: { $sum: 1 } } },
    ]).toArray();
    const byBrand = new Map(counts.map(c => [c._id, c.count]));
    return items.map(b => publicBrand(b, byBrand.get(b._id) ?? 0));
  }

  async createBrand(actor: string, { slug, ...data }: BrandInput) {
    return this.write(async session => {
      await this.verifyLogoUrl(data.logoUrl, session);
      const now = new Date();
      const row: BrandRow = { _id: slug, ...data, createdAt: now, updatedAt: now };
      await this.brands.insertOne(row, { session });
      await this.event(session, actor, 'brand.create', slug);
      return publicBrand(row, 0);
    });
  }

  async editBrand(actor: string, id: string, patch: BrandPatch) {
    return this.write(async session => {
      await this.verifyLogoUrl(patch.logoUrl, session);
      const row = await this.brands.findOneAndUpdate(
        { _id: id },
        { $set: { ...patch, updatedAt: new Date() } },
        { session, returnDocument: 'after' }
      );
      if (!row) throw missing();
      if (patch.name !== undefined) {
        await this.products.updateMany(
          { brandId: id },
          { $set: { brandName: row.name, updatedAt: new Date() } },
          { session }
        );
      }
      await this.event(session, actor, 'brand.edit', id, Object.keys(patch));
      const count = await this.products.countDocuments({ brandId: id, archived: false }, { session });
      return publicBrand(row, count);
    });
  }

  async deleteBrand(actor: string, id: string) {
    return this.write(async session => {
      const used = await this.products.findOne({ brandId: id }, { session, projection: { _id: 1 } });
      if (used) throw new ApiError(409, 'Brand is associated with existing products and cannot be deleted');
      if (!(await this.brands.deleteOne({ _id: id }, { session })).deletedCount) throw missing();
      await this.event(session, actor, 'brand.delete', id);
    });
  }

  private async serialize(rows: ProductRow[], admin: boolean) {
    const ids = new Set(rows.flatMap(p => p.subcategoryId ? [p.categoryId,p.subcategoryId] : [p.categoryId]));
    const categories = await this.categories.find({ _id: { $in: [...ids] } }, { projection: { name: 1 } }).toArray();
    const names = new Map(categories.map(c => [c._id,c.name]));
    const movementTimes = admin && rows.length ? await this.audit.aggregate<{_id:string; at:Date}>([
      { $match: { target: { $in: rows.map(row => row._id) }, action: { $in: ['stock.adjust','order.reserve','order.consume','order.release','order.return'] } } },
      { $sort: { at: -1, _id: -1 } }, { $group: { _id: '$target', at: { $first: '$at' } } },
    ], { maxTimeMS: 3000 }).toArray() : [];
    const inventoryUpdated = new Map(movementTimes.map(row => [row._id, row.at]));
    return rows.map(row => {
      const product = publicProduct(row, names);
      return admin ? { ...product, reserved: row.reserved ?? 0, inventoryUpdatedAt: inventoryUpdated.get(row._id)?.toISOString() ?? null, updatedAt: row.updatedAt.toISOString(), published: row.published, archived: row.archived, allowBackorder: row.allowBackorder } : product;
    });
  }

  async product(id: string, admin = false) {
    const row = await this.products.findOne({ _id: id, ...(admin ? {} : visible) });
    if (!row) throw missing();
    return (await this.serialize([row], admin))[0];
  }

  async list(query: Listing, admin = false) {
    const filter: Filter<ProductRow> = admin ? {} : { ...visible };
    if (admin && query.publication === 'published') Object.assign(filter, { published: true, archived: false });
    if (admin && query.publication === 'draft') Object.assign(filter, { published: false, archived: false });
    if (admin && query.publication === 'archived') filter.archived = true;
    if (admin && query.stock === 'in') filter.stock = { $gt: 0 };
    if (admin && query.stock === 'low') filter.stock = { $gt: 0, $lt: 5 };
    if (admin && query.stock === 'out') filter.stock = 0;
    if (admin && query.stock === 'attention') filter.stock = { $lt: 5 };
    if (query.category) filter.categoryId = query.category;
    if (query.subcategory) filter.subcategoryId = query.subcategory;
    if (query.brand) filter.brandId = { $in: query.brand };
    const conditions: Filter<ProductRow>[] = [];
    for (const [name,value] of query.spec ?? []) conditions.push({attributes:{$elemMatch:{name,value}}});
    if (query.inStock) conditions.push({ stock: { $gt: 0 } });
    if (query.deal) filter.discountPercent = { $gt: 0 };
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      filter.priceMinor = { ...(query.minPrice !== undefined && { $gte: query.minPrice }),
        ...(query.maxPrice !== undefined && { $lte: query.maxPrice }) };
    }
    if (query.q) {
      const expression = new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const categoryIds = await this.categories.distinct('_id', { name: expression }, { maxTimeMS: 2000 });
      conditions.push({ $or: [{ name: expression }, { sku: expression }, { brandName: expression }, { shortDescription: expression },
        { series: expression }, { 'attributes.name': expression }, { 'attributes.value': expression },
        { categoryId: { $in: categoryIds } }, { subcategoryId: { $in: categoryIds } }] });
    }
    if (conditions.length) filter.$and = conditions;
    const sorts: Record<Listing['sort'], Sort> = { featured: { isFeatured: -1 }, newest: { createdAt: -1 },
      'price-asc': { priceMinor: 1 }, 'price-desc': { priceMinor: -1 }, discount: { discountPercent: -1 },
      'stock-asc': { stock: 1 }, 'stock-desc': { stock: -1 } };
    const [rows, total] = await Promise.all([
      this.products.find(filter, { maxTimeMS: 3000 }).sort({ ...sorts[query.sort] as Record<string,1|-1>, _id: 1 })
        .skip((query.page - 1) * query.limit).limit(query.limit).toArray(),
      this.products.countDocuments(filter, { maxTimeMS: 3000 }),
    ]);
    return { products: await this.serialize(rows, admin), total, page: query.page, limit: query.limit };
  }

  async createProduct(actor: string, { slug, ...data }: ProductInput) {
    await this.write(async session => {
      await this.reference(data.categoryId, null, session);
      if (data.subcategoryId) await this.reference(data.subcategoryId, data.categoryId, session);
      await this.verifyMediaItems(data.media, session);
      const now = new Date();
      await this.products.insertOne({ ...data, _id: slug, stock: 0, reserved: 0, published: false, archived: false,
        discountPercent: discount(data.priceMinor, data.originalPriceMinor), createdAt: now, updatedAt: now }, { session });
      await this.event(session, actor, 'product.create', slug);
    });
  }

  async editProduct(actor: string, id: string, patch: Partial<Omit<ProductInput,'slug'>>, expectedUpdatedAt?: string) {
    await this.write(async session => {
      const row = await this.products.findOne({ _id: id, archived: false }, { session });
      if (!row) throw missing();
      if (expectedUpdatedAt && row.updatedAt.toISOString() !== expectedUpdatedAt) throw new ApiError(409, 'Product changed. Reload it before saving.');
      if (patch.media !== undefined) await this.verifyMediaItems(patch.media, session);
      const next = { ...row, ...patch };
      if (next.categoryId !== row.categoryId || next.subcategoryId !== row.subcategoryId) {
        await this.reference(next.categoryId, null, session);
        if (next.subcategoryId) await this.reference(next.subcategoryId, next.categoryId, session);
      }
      await this.products.updateOne({ _id: id }, { $set: { ...patch, updatedAt: new Date(),
        discountPercent: discount(next.priceMinor, next.originalPriceMinor) } }, { session });
      await this.event(session, actor, 'product.edit', id, Object.keys(patch));
    });
  }

  async setPublication(actor: string, id: string, published: boolean, archive = false) {
    await this.write(async session => {
      if (published) {
        const row = await this.products.findOne({ _id: id, archived: false }, { session, projection: { priceMinor: 1 } });
        if (row && !isPayable(row.priceMinor)) throw new ApiError(400, 'Set a price of at least ₹1 before publishing this product.');
      }
      const result = await this.products.updateOne({ _id: id, archived: false },
        { $set: { published, archived: archive, updatedAt: new Date() } }, { session });
      if (!result.matchedCount) throw missing();
      await this.event(session, actor, archive ? 'product.archive' : published ? 'product.publish' : 'product.unpublish', id);
    });
  }

  async deleteProduct(actor: string, id: string) {
    await this.write(async session => {
      const row = await this.products.findOne({ _id: id }, { session });
      if (!row) throw missing();
      if ((row.reserved ?? 0) > 0) {
        throw new ApiError(409, 'Product has reserved stock for pending orders and cannot be deleted.');
      }
      const inOrders = await this.connection.db!.collection('orders').findOne(
        { 'items.productId': id },
        { session, projection: { _id: 1 } }
      );
      if (inOrders) {
        throw new ApiError(409, 'Product is referenced by existing orders and must remain archived.');
      }
      await this.connection.db!.collection('carts').updateMany(
        { 'lines.productId': id },
        { $pull: { lines: { productId: id } } } as never,
        { session }
      );
      await this.products.deleteOne({ _id: id }, { session });
      await this.event(session, actor, 'product.delete', id);
    });
  }

  async restore(actor:string,id:string) {
    await this.write(async session => {
      const row=await this.products.findOne({_id:id,archived:true},{session});
      if (!row) throw missing();
      const { _id,stock,reserved,published,archived,discountPercent,createdAt,updatedAt,...fields }=row;
      if (!createProduct.safeParse({slug:_id,...fields}).success || !Number.isInteger(stock) || stock<0 ||
          !Number.isInteger(reserved ?? 0) || (reserved ?? 0)<0 || stock+(reserved ?? 0)>maxStock ||
          (row.originalPriceMinor!==null && row.originalPriceMinor<row.priceMinor))
        throw new ApiError(409,'Archived product requires correction before restoration');
      await this.reference(row.categoryId,null,session);
      if(row.subcategoryId) await this.reference(row.subcategoryId,row.categoryId,session);
      const result=await this.products.updateOne({_id:id,archived:true},{$set:{archived:false,published:false,updatedAt:new Date()}},{session});
      if(!result.matchedCount) throw new ApiError(409,'Product changed. Reload and retry.');
      await this.event(session,actor,'product.restore',id);
    });
  }

  async adjustStock(actor: string, id: string, adjustment: Adjustment) {
    return this.write(async session => {
      const { delta, adjustmentId, reason } = adjustment;
      const key = 'stock:' + adjustmentId;
      const prior = await this.audit.findOne({ _id: key }, { session });
      if (prior) {
        if (prior.target !== id || prior.actorId !== actor || prior.delta !== delta || prior.reason !== reason)
          throw new ApiError(409, 'Adjustment identifier already used');
        return { stock: prior.stock!, adjustmentId };
      }
      const row = await this.products.findOneAndUpdate({ _id: id, archived: false,
        stock: { $gte: Math.max(0, -delta) },
        $expr: { $lte: [{ $add: ['$stock', { $ifNull: ['$reserved', 0] }, delta] }, maxStock] } },
      { $inc: { stock: delta }, $set: { updatedAt: new Date() } }, { session, returnDocument: 'after' });
      if (!row) {
        if (!await this.products.findOne({ _id: id, archived: false }, { session, projection: { _id: 1 } })) throw missing();
        throw new ApiError(409, 'Stock adjustment exceeds available range');
      }
      await this.audit.insertOne({ _id: key, actorId: actor, action: 'stock.adjust', target: id,
        actorRole: 'admin', sku: row.sku, at: new Date(), delta, reservedDelta: 0, reason, stock: row.stock,
        previousAvailable: row.stock - delta, newAvailable: row.stock, previousReserved: row.reserved ?? 0, newReserved: row.reserved ?? 0 }, { session });
      return { stock: row.stock, adjustmentId };
    });
  }

  async stockHistory(id: string, page: number, limit: number) {
    if (!await this.products.findOne({ _id: id }, { projection: { _id: 1 } })) throw missing();
    const filter = { target: id, action: { $in: ['stock.adjust','order.reserve','order.consume','order.release','order.return'] } };
    const [events, total] = await Promise.all([
      this.audit.find(filter, { maxTimeMS: 3000 }).sort({ at: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
      this.audit.countDocuments(filter, { maxTimeMS: 3000 }),
    ]);
    return { events: events.map(e => ({ id: e._id, productId: e.target, sku: e.sku ?? null, action: e.action,
      delta: e.delta ?? null, reservedDelta: e.reservedDelta ?? null, reason: e.reason ?? null, actorId: e.actorId,
      actorRole: e.actorRole ?? null, orderId: e.orderId ?? null, at: e.at,
      previousAvailable: e.previousAvailable ?? null, newAvailable: e.newAvailable ?? null,
      previousReserved: e.previousReserved ?? null, newReserved: e.newReserved ?? null })), total, page, limit };
  }
}
