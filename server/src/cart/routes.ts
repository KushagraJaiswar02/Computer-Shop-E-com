import { Router, type RequestHandler } from 'express';
import { requireCsrf } from '../auth/security.js';
import { emptyBody } from '../auth/validation.js';
import { slug } from '../catalog/validation.js';
import { addBody, quantityBody, removeBody } from './validation.js';
import type { Carts } from './service.js';

export function cartRouter(carts: Carts, authenticate: RequestHandler) {
  const router = Router();
  router.use(authenticate, (req, res, next) => {
    emptyBody.parse(req.query);
    if (['GET','HEAD'].includes(req.method)) { emptyBody.parse(req.body); next(); }
    else requireCsrf(req, res, next);
  });
  const read: RequestHandler = async (req, res) => { res.json(await carts.read(req.user!.id)); };
  router.get('/', read);
  router.post('/items', async (req, _res, next) => {
    const { productId, quantity, expectedRevision } = addBody.parse(req.body);
    await carts.set(req.user!.id, productId, quantity, true, expectedRevision);
    next();
  }, read);
  router.patch('/items/:productId', async (req, _res, next) => {
    const {quantity,expectedRevision}=quantityBody.parse(req.body);
    await carts.set(req.user!.id, slug.parse(req.params.productId), quantity, false, expectedRevision);
    next();
  }, read);
  router.delete('/items/:productId', async (req, _res, next) => {
    const {expectedRevision}=removeBody.parse(req.body);
    await carts.remove(req.user!.id, slug.parse(req.params.productId),expectedRevision);
    next();
  }, read);
  router.delete('/', async (req, _res, next) => {
    const {expectedRevision}=removeBody.parse(req.body);
    await carts.remove(req.user!.id,undefined,expectedRevision);
    next();
  }, read);
  return router;
}
