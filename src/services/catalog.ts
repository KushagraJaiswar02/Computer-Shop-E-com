import { api, ApiError } from './api';
import type { Brand, Category, Product, StockStatus } from '../types';

function invalid(): never { throw new Error('The shop returned invalid catalogue data.'); }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}
function string(value: unknown) { return typeof value === 'string' ? value : invalid(); }
function optional(value: unknown) { return value == null ? undefined : string(value); }
function integer(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
}
function list<T>(value: unknown, map: (row: unknown) => T) {
  return Array.isArray(value) ? value.map(map) : invalid();
}
export function rupees(minor: unknown) { return integer(minor) / 100; }
export function product(value: unknown): Product {
  const p = record(value);
  const status = string(p.stockStatus);
  if (p.currency !== 'INR' || !['in_stock','low_stock','out_of_stock','backorder'].includes(status)) return invalid();
  const discountPercent = integer(p.discountPercent);
  return {
    id: string(p.id), slug: string(p.slug), name: string(p.name), sku: string(p.sku),
    brandId: string(p.brandId), brandName: string(p.brandName), categoryId: string(p.categoryId),
    categoryName: optional(p.categoryName) ?? '', subcategoryId: optional(p.subcategoryId),
    subcategoryName: optional(p.subcategoryName), series: optional(p.series),
    price: rupees(p.priceMinor), originalPrice: p.originalPriceMinor == null ? undefined : rupees(p.originalPriceMinor),
    discountPercent, isDeal: discountPercent > 0, stock: integer(p.stock), stockStatus: status as StockStatus,
    isFeatured: p.isFeatured === true, images: list(p.images, string),
    ...(Array.isArray(p.media)
      ? {
          media: p.media.map(row => {
            const item = record(row);
            return { url: string(item.url), alt: optional(item.alt), mediaId: optional(item.mediaId) };
          }),
        }
      : {}),
    createdAt: string(p.createdAt),
    warrantyMonths: integer(p.warrantyMonths), shortDescription: string(p.shortDescription), description: string(p.description),
    attributes: list(p.attributes, row => {
      const attr = record(row);
      return { name: string(attr.name), value: string(attr.value), group: optional(attr.group) };
    }),
  };
}

export async function categories(): Promise<Category[]> {
  const data = record(await api('/api/categories'));
  return list(data.categories, row => {
    const c = record(row);
    return { id: string(c.id), slug: string(c.slug), name: string(c.name), description: string(c.description),
      image: optional(c.image) ?? '', iconName: optional(c.iconName) ?? '', featuredTechSpecs: list(c.featuredTechSpecs, string),
      subcategories: list(c.subcategories, row => {
        const sub = record(row);
        return { id: string(sub.id), slug: string(sub.slug), name: string(sub.name), description: string(sub.description) };
      }) };
  });
}

export async function bySlug(slug: string) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 96) return null;
  try { return product(record(await api(`/api/products/${encodeURIComponent(slug)}`)).product); }
  catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error; }
}

export async function productsPage(params: URLSearchParams) {
  const query = new URLSearchParams();
  for (const key of ['page','limit','q','brand','category','subcategory','deal','inStock','minPrice','maxPrice','sort','spec']) {
    const value = params.get(key)?.trim();
    if (value) query.set(key, value);
  }
  const sort = query.get('sort');
  if (sort === 'price-low') query.set('sort', 'price-asc');
  if (sort === 'price-high') query.set('sort', 'price-desc');
  if (sort === 'rating') query.set('sort', 'featured');
  const data = record(await api(`/api/products?${query}`));
  return { products: list(data.products, product), total: integer(data.total), page: integer(data.page), limit: integer(data.limit) };
}

export async function brands(): Promise<Brand[]> {
  const data = record(await api('/api/brands'));
  return list(data.brands, row => {
    const b = record(row);
    const id = string(b.id);
    return {
      id,
      slug: optional(b.slug) ?? id,
      name: string(b.name),
      description: optional(b.description) ?? '',
      logoUrl: b.logoUrl == null ? undefined : string(b.logoUrl),
      seriesList: Array.isArray(b.seriesList)
        ? b.seriesList.map(s => {
            const item = record(s);
            const sid = string(item.id);
            return { id: sid, slug: sid, brandId: id, name: string(item.name), description: optional(item.description) };
          })
        : [],
      ...(typeof b.productCount === 'number' ? { productCount: b.productCount } : {}),
    };
  });
}
