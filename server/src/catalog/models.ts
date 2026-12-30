import type { Db } from 'mongodb';
import { MongoServerError } from 'mongodb';
import { maxStock, type BrandInput, type CategoryInput, type ProductInput } from './validation.js';

export type CategoryRow = Omit<CategoryInput, 'slug'> & { _id: string; revision: number };
export type BrandRow = Omit<BrandInput, 'slug'> & { _id: string; createdAt: Date; updatedAt: Date };
export type ProductRow = Omit<ProductInput, 'slug'> & {
  _id: string; stock: number; reserved?: number; published: boolean; archived: boolean; discountPercent: number; createdAt: Date; updatedAt: Date;
};
export type AuditRow = {
  _id: string; actorId: string; action: string; target: string; at: Date; fields?: string[];
  delta?: number; reason?: string; stock?: number;
  sku?: string; actorRole?: string; orderId?: string; reservedDelta?: number;
  previousAvailable?: number; newAvailable?: number; previousReserved?: number; newReserved?: number;
};

export async function prepareCatalog(db: Db) {
  const topology = await db.admin().command({ hello: 1 });
  if (!topology.setName) throw new Error('The catalogue requires a MongoDB replica set');
  const price = { bsonType: 'number', minimum: 0, maximum: 10_000_000_000, multipleOf: 1 };
  const units = { bsonType: 'number', minimum: 0, maximum: maxStock, multipleOf: 1 };
  const validator = { $expr: { $lte: [{ $add: ['$stock', { $ifNull: ['$reserved', 0] }] }, maxStock] }, $jsonSchema: { bsonType: 'object',
    required: ['sku', 'categoryId', 'stock','priceMinor','published','archived','createdAt','updatedAt'],
    properties: { _id: { bsonType: 'string' }, stock: units, reserved: units,
      priceMinor: price, originalPriceMinor: { anyOf: [price, { bsonType: 'null' }] },
      published: { bsonType: 'bool' }, archived: { bsonType: 'bool' } } } };
  try { await db.createCollection('products', { validator }); }
  catch (error) {
    if (!(error instanceof MongoServerError && error.code === 48)) throw error;
    await db.command({ collMod: 'products', validator });
  }
  await db.collection('products').createIndex({ sku: 1 }, { unique: true });
  await db.collection('products').createIndex({ published: 1, archived: 1, categoryId: 1, subcategoryId: 1 });
  // One index per public sort order. Each ends in _id because the listing breaks ties with it.
  for (const [field, order] of [['isFeatured', -1], ['createdAt', -1], ['priceMinor', 1], ['discountPercent', -1]] as const)
    await db.collection('products').createIndex({ published: 1, archived: 1, [field]: order, _id: 1 });
  await db.collection('products').createIndex({ brandId: 1, published: 1, archived: 1 });
  await db.collection('categories').createIndex({ parentId: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
  await db.collection('brands').createIndex({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
  await db.collection('mediaAssets').createIndex({ createdAt: -1, _id: -1 });
  await db.collection('catalogAudit').createIndex({ target: 1, at: -1 });
}

export function publicCategory(c: CategoryRow) {
  return { id: c._id, slug: c._id, name: c.name, parentId: c.parentId, description: c.description,
    iconName: c.iconName, image: c.image, featuredTechSpecs: c.featuredTechSpecs, order: c.order };
}

export function publicBrand(b: BrandRow, productCount?: number) {
  return {
    id: b._id,
    slug: b._id,
    name: b.name,
    description: b.description,
    logoUrl: b.logoUrl,
    seriesList: b.seriesList,
    ...(productCount !== undefined ? { productCount } : {}),
  };
}

export function publicProduct(p: ProductRow, names: Map<string,string>) {
  // Backorders wait for a business decision. The cart cannot accept them, so the shop must not offer them.
  const stockStatus = p.stock === 0 ? 'out_of_stock' : p.stock < 5 ? 'low_stock' : 'in_stock';
  return { id: p._id, slug: p._id, name: p.name, sku: p.sku, brandId: p.brandId, brandName: p.brandName,
    categoryId: p.categoryId, categoryName: names.get(p.categoryId), subcategoryId: p.subcategoryId,
    subcategoryName: p.subcategoryId ? names.get(p.subcategoryId) : undefined, series: p.series,
    priceMinor: p.priceMinor, originalPriceMinor: p.originalPriceMinor, currency: 'INR', discountPercent: p.discountPercent,
    stock: p.stock, stockStatus, shortDescription: p.shortDescription, description: p.description,
    images: p.images, ...(p.media ? { media: p.media } : {}), attributes: p.attributes, warrantyMonths: p.warrantyMonths, isFeatured: p.isFeatured,
    createdAt: p.createdAt.toISOString() };
}
