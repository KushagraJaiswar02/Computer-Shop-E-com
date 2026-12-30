import { z } from 'zod';

export const slug = z.string().max(96).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const name = z.string().trim().min(1).max(180);
const description = z.string().trim().max(4000);
const image = z.string().max(2048).refine(value => {
  if (/[\\\s]/.test(value)) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  const url = URL.parse(value);
  return url?.protocol === 'https:' && !url.username && !url.password;
});
const nonEmpty = (value: object) => Object.keys(value).length > 0;
export const maxStock = 1_000_000;
const money = z.int().min(0).max(10_000_000_000);
/** One rupee, the smallest amount Razorpay accepts. A lower price would create orders nobody can pay. */
export const minPriceMinor = 100;
export const isPayable = (priceMinor: unknown) => Number.isSafeInteger(priceMinor) && (priceMinor as number) >= minPriceMinor;
const price = money.min(minPriceMinor);

export const mediaItem = z.strictObject({
  url: image,
  alt: z.string().trim().max(200).default(''),
  mediaId: z.uuid().optional(),
});

export const seriesItem = z.strictObject({
  id: slug,
  name,
  description: z.string().trim().max(1000).optional(),
});

export const createBrand = z.strictObject({
  slug,
  name,
  description: description.default(''),
  logoUrl: image.nullable().default(null),
  seriesList: z.array(seriesItem).max(64).default([]),
});

export const editBrand = z.strictObject({
  name,
  description,
  logoUrl: image.nullable(),
  seriesList: z.array(seriesItem).max(64),
}).partial().refine(nonEmpty);

const categoryFields = z.strictObject({
  name, description: description.default(''), image: image.optional(), iconName: name.optional(),
  featuredTechSpecs: z.array(name).max(32).default([]), order: z.int().min(0).max(10000).default(0),
});
export const createCategory = categoryFields.extend({ slug, parentId: slug.nullable().default(null) });
// Patch schemas omit defaults so changing one field preserves all others.
export const editCategory = z.strictObject({
  name, description, image, iconName: name, featuredTechSpecs: z.array(name).max(32), order: z.int().min(0).max(10000),
}).partial().refine(nonEmpty);

const productFields = z.strictObject({
  name, sku: z.string().trim().min(1).max(80).toUpperCase(), brandId: slug, brandName: name,
  categoryId: slug, subcategoryId: slug.nullable(), series: name.nullable(),
  priceMinor: price, originalPriceMinor: price.nullable(),
  shortDescription: z.string().trim().max(2000), description,
  images: z.array(image).max(12),
  media: z.array(mediaItem).max(12).optional(),
  attributes: z.array(z.strictObject({ name, value: name, group: name.optional() })).max(80),
  warrantyMonths: z.int().min(0).max(240), isFeatured: z.boolean(), allowBackorder: z.boolean(),
});
export const createProduct = productFields.extend({
  slug, subcategoryId: slug.nullable().default(null), series: name.nullable().default(null),
  originalPriceMinor: price.nullable().default(null), shortDescription: productFields.shape.shortDescription.default(''),
  description: description.default(''), images: productFields.shape.images.default([]),
  attributes: productFields.shape.attributes.default([]), warrantyMonths: productFields.shape.warrantyMonths.default(0),
  isFeatured: z.boolean().default(false), allowBackorder: z.boolean().default(false),
});
export const editProduct = productFields.partial().extend({ expectedUpdatedAt: z.iso.datetime().optional() })
  .refine(value => Object.keys(value).some(key => key !== 'expectedUpdatedAt'));
export const publish = z.strictObject({ published: z.boolean() });
export const stockAdjustment = z.strictObject({
  adjustmentId: z.uuid(), delta: z.int().min(-maxStock).max(maxStock).refine(n => n !== 0),
  reason: z.enum(['delivery','correction','damage','return']),
});

const pageNumber = z.string().regex(/^[1-9]\d{0,4}$/).transform(Number);
const rupees = z.string().regex(/^\d{1,9}(?:\.\d{1,2})?$/).transform(value => {
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2,'0'));
}).pipe(money);
const listingFields = {
  page: pageNumber.default(1), limit: pageNumber.pipe(z.number().max(100)).default(24),
  q: z.string().max(200).transform(value => value.normalize('NFKC').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1).max(100)).optional(), category: slug.optional(), subcategory: slug.optional(),
  brand: z.string().max(512).transform(value => value.split(',')).pipe(z.array(slug).min(1).max(16)).optional(),
  sort: z.enum(['featured','price-asc','price-desc','newest','discount']).default('featured'),
  inStock: z.stringbool({ truthy: ['true'], falsy: ['false'] }).optional(),
  deal: z.stringbool({ truthy: ['true'], falsy: ['false'] }).optional(),
  spec: z.string().max(4000).transform((raw, ctx) => {
    try { return z.array(z.tuple([z.string().min(1).max(200), z.string().min(1).max(500)])).max(16).parse(JSON.parse(raw)); }
    catch { ctx.addIssue({code:'custom',message:'Invalid specifications'}); return z.NEVER; }
  }).optional(),
  minPrice: rupees.optional(), maxPrice: rupees.optional(),
};
const validPriceRange = (v: { minPrice?: number; maxPrice?: number }) => v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice;
// Deep pages make the database walk past everything before them, so public listings stop at 10,000 products.
export const listing = z.strictObject(listingFields).refine(validPriceRange).refine(v => v.page * v.limit <= 10_000);
export const adminListing = z.strictObject({ ...listingFields,
  sort: z.enum(['featured','price-asc','price-desc','newest','discount','stock-asc','stock-desc']).default('featured'),
  publication: z.enum(['published','draft','archived']).optional(),
  stock: z.enum(['in','low','out','attention']).optional(),
}).refine(validPriceRange);
export const inventoryHistoryQuery = z.strictObject({ page: pageNumber.default(1), limit: pageNumber.pipe(z.number().max(100)).default(20) });
export type CategoryInput = z.infer<typeof createCategory>;
export type BrandInput = z.infer<typeof createBrand>;
export type BrandPatch = z.infer<typeof editBrand>;
export type ProductInput = z.infer<typeof createProduct>;
export type Listing = z.infer<typeof adminListing>;
export type Adjustment = z.infer<typeof stockAdjustment>;
