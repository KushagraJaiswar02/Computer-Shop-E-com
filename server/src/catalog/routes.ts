import { Router, type RequestHandler } from 'express';
import { ApiError } from '../auth/service.js';
import { requireCsrf } from '../auth/security.js';
import { emptyBody } from '../auth/validation.js';
import { Catalog } from './service.js';
import { createBrand, createCategory, createProduct, editBrand, editCategory, editProduct, inventoryHistoryQuery, listing, adminListing, publish, slug, stockAdjustment } from './validation.js';

export function publicCatalog(catalog: Catalog) {
  const api = Router();
  api.get('/catalog/facets', async (req,res) => { res.json(await catalog.facets(slug.optional().parse(req.query.category))); });
  api.get('/products', async (req, res) => { res.json(await catalog.list(listing.parse(req.query))); });
  api.get('/products/:slug', async (req, res) => {
    emptyBody.parse(req.query);
    res.json({ product: await catalog.product(slug.parse(req.params.slug)) });
  });
  api.get('/categories', async (req, res) => {
    emptyBody.parse(req.query);
    res.json({ categories: await catalog.categoryTree() });
  });
  api.get('/categories/:slug', async (req, res) => {
    emptyBody.parse(req.query);
    res.json({ category: (await catalog.categoryTree(slug.parse(req.params.slug)))[0] });
  });
  api.get('/brands', async (req, res) => {
    emptyBody.parse(req.query);
    res.json({ brands: await catalog.listBrands(false) });
  });
  return api;
}

export function adminCatalog(catalog: Catalog, authenticate: RequestHandler) {
  const api = Router();
  api.use(authenticate, (req, res, next) => {
    if (req.user?.role !== 'admin') throw new ApiError(403, 'Administrator required');
    if (['GET','HEAD'].includes(req.method)) return next();
    return requireCsrf(req, res, next);
  });
  api.get('/products', async (req, res) => { res.json(await catalog.list(adminListing.parse(req.query), true)); });
  api.get('/products/:slug/stock/history', async (req, res) => {
    const { page, limit } = inventoryHistoryQuery.parse(req.query);
    res.json(await catalog.stockHistory(slug.parse(req.params.slug), page, limit));
  });
  api.get('/products/:slug', async (req, res) => {
    emptyBody.parse(req.query);
    res.json({ product: await catalog.product(slug.parse(req.params.slug), true) });
  });
  api.post('/products', async (req, res) => {
    const input = createProduct.parse(req.body);
    await catalog.createProduct(req.user!.id, input);
    res.status(201).json({ slug: input.slug });
  });
  api.patch('/products/:slug', async (req, res) => {
    const { expectedUpdatedAt, ...patch } = editProduct.parse(req.body);
    await catalog.editProduct(req.user!.id, slug.parse(req.params.slug), patch, expectedUpdatedAt);
    res.sendStatus(204);
  });
  api.patch('/products/:slug/publication', async (req, res) => {
    await catalog.setPublication(req.user!.id, slug.parse(req.params.slug), publish.parse(req.body).published);
    res.sendStatus(204);
  });
  api.post('/products/:slug/restore', async (req,res) => {
    emptyBody.parse(req.query); emptyBody.parse(req.body);
    await catalog.restore(req.user!.id,slug.parse(req.params.slug));
    res.sendStatus(204);
  });
  api.delete('/products/:slug', async (req, res) => {
    emptyBody.parse(req.body);
    await catalog.setPublication(req.user!.id, slug.parse(req.params.slug), false, true);
    res.sendStatus(204);
  });
  api.delete('/products/:slug/permanent', async (req, res) => {
    emptyBody.parse(req.body);
    await catalog.deleteProduct(req.user!.id, slug.parse(req.params.slug));
    res.sendStatus(204);
  });
  api.post('/products/:slug/stock', async (req, res) => {
    res.json(await catalog.adjustStock(req.user!.id, slug.parse(req.params.slug), stockAdjustment.parse(req.body)));
  });
  api.post('/categories', async (req, res) => {
    res.status(201).json({ category: await catalog.createCategory(req.user!.id, createCategory.parse(req.body)) });
  });
  api.patch('/categories/:slug', async (req, res) => {
    res.json({ category: await catalog.editCategory(req.user!.id, slug.parse(req.params.slug), editCategory.parse(req.body)) });
  });
  api.delete('/categories/:slug', async (req, res) => {
    emptyBody.parse(req.body);
    await catalog.deleteCategory(req.user!.id, slug.parse(req.params.slug));
    res.sendStatus(204);
  });
  api.get('/brands', async (req, res) => {
    emptyBody.parse(req.query);
    res.json({ brands: await catalog.listBrands(true) });
  });
  api.post('/brands', async (req, res) => {
    res.status(201).json({ brand: await catalog.createBrand(req.user!.id, createBrand.parse(req.body)) });
  });
  api.patch('/brands/:slug', async (req, res) => {
    res.json({ brand: await catalog.editBrand(req.user!.id, slug.parse(req.params.slug), editBrand.parse(req.body)) });
  });
  api.delete('/brands/:slug', async (req, res) => {
    emptyBody.parse(req.body);
    await catalog.deleteBrand(req.user!.id, slug.parse(req.params.slug));
    res.sendStatus(204);
  });
  return api;
}
