import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireCsrf } from '../auth/security.js';
import { ApiError } from '../auth/service.js';
import { emptyBody } from '../auth/validation.js';
import { checkoutInput } from './model.js';
import { Orders } from './service.js';

const integer = z.string().regex(/^[1-9]\d{0,4}$/).transform(Number);
const pagination = z.strictObject({ page:integer.default(1), limit:integer.pipe(z.number().max(100)).default(20) });
const guard: RequestHandler = (req,res,next) => {
  if (['GET','HEAD'].includes(req.method)) { emptyBody.parse(req.body); return next(); }
  emptyBody.parse(req.query);
  return requireCsrf(req,res,next);
};
export function checkoutRouter(orders: Orders, authenticate: RequestHandler) {
  const api = Router();
  api.use(authenticate,guard);
  api.get('/preview', async (req,res) => { emptyBody.parse(req.query); res.json(await orders.preview(req.user!.id)); });
  api.post('/', async (req,res) => {
    const { order,created } = await orders.checkout(req.user!.id,checkoutInput.parse(req.body));
    res.status(created ? 201 : 200).json({ order });
  });
  return api;
}
export function orderRouter(orders: Orders, authenticate: RequestHandler, admin = false) {
  const api = Router();
  api.use(authenticate);
  if (admin) api.use((req,_res,next) => {
    if (req.user!.role !== 'admin') throw new ApiError(403,'Administrator required');
    next();
  });
  api.use(guard);
  api.get('/', async (req,res) => {
    const {page,limit} = pagination.parse(req.query);
    res.json(await orders.list(page,limit,admin ? undefined : req.user!.id));
  });
  api.get('/:id', async (req,res) => {
    emptyBody.parse(req.query);
    res.json({ order:await orders.detail(z.uuid().parse(req.params.id),admin ? undefined : req.user!.id) });
  });
  if (admin) api.patch('/:id/status',async (req,res) => {
    const {action} = z.strictObject({ action:z.enum(['processing','shipped','delivered','cash_collected']) }).parse(req.body);
    res.json({ order:await orders.fulfil(z.uuid().parse(req.params.id),action,req.user!.id) });
  });
  else api.post('/:id/cancel',async (req,res) => {
    emptyBody.parse(req.body);
    res.json({ order:await orders.cancel(z.uuid().parse(req.params.id),req.user!.id) });
  });
  if (admin) api.post('/:id/returns',async (req,res) => {
    const { reason } = z.strictObject({ reason:z.enum(['refused_delivery','customer_return']), receivedInSellableCondition:z.literal(true) }).parse(req.body);
    res.json({ order:await orders.receiveReturn(z.uuid().parse(req.params.id),reason,req.user!.id) });
  });
  return api;
}
