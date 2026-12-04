import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireCsrf } from '../auth/security.js';
import { ApiError } from '../auth/service.js';
import { emptyBody } from '../auth/validation.js';
import { checkoutInput } from './model.js';
import type { Payments } from '../payments/service.js';
import { Orders } from './service.js';

const integer = z.string().regex(/^[1-9]\d{0,4}$/).transform(Number);
const pagination = z.strictObject({ page:integer.default(1), limit:integer.pipe(z.number().max(100)).default(20) });
const guard: RequestHandler = (req,res,next) => {
  if (['GET','HEAD'].includes(req.method)) { emptyBody.parse(req.body); return next(); }
  emptyBody.parse(req.query);
  return requireCsrf(req,res,next);
};
export function checkoutRouter(orders: Orders, authenticate: RequestHandler, limit:RequestHandler, payments?:Payments) {
  const api = Router();
  api.use(authenticate,guard);
  api.get('/preview', async (req,res) => { emptyBody.parse(req.query); res.json({...await orders.preview(req.user!.id),paymentEnabled:!!payments}); });
  api.post('/', limit, async (req,res) => {
    const { order,created } = await orders.checkout(req.user!.id,checkoutInput.parse(req.body));
    let payment;
    if (payments && order.status==='awaiting_payment') {
      // Checkout has committed. Return its identity even when the provider needs a retry.
      try { payment=await payments.start(order.id,req.user!.id); } catch { payment=null; }
    }
    res.status(created ? 201 : 200).json({ order,payment });
  });
  return api;
}
export function orderRouter(orders: Orders, authenticate: RequestHandler, admin:boolean, limit:RequestHandler, payments?:Payments) {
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
    const id=z.uuid().parse(req.params.id);
    const order=await orders.detail(id,admin ? undefined : req.user!.id);
    res.json({order,payment:await payments?.summary(id,admin)});
  });
  if (!admin && payments) {
    api.post('/:id/payment',limit,async(req,res)=>{
      emptyBody.parse(req.body);
      res.json(await payments.start(z.uuid().parse(req.params.id),req.user!.id));
    });
    api.post('/:id/payment/verify',limit,async(req,res)=>{
      const input=z.strictObject({razorpay_order_id:z.string().max(100),razorpay_payment_id:z.string().max(100),
        razorpay_signature:z.string().length(64)}).parse(req.body);
      const id=z.uuid().parse(req.params.id);
      await payments.verify(id,req.user!.id,input);
      res.json({order:await orders.detail(id,req.user!.id)});
    });
  }
  if (admin) api.patch('/:id/status',async (req,res) => {
    const {action} = z.strictObject({ action:z.enum(['processing','shipped','delivered']) }).parse(req.body);
    res.json({ order:await orders.fulfil(z.uuid().parse(req.params.id),action,req.user!.id) });
  });
  else api.post('/:id/cancel',limit,async (req,res) => {
    emptyBody.parse(req.body);
    res.json({ order:await orders.cancel(z.uuid().parse(req.params.id),req.user!.id) });
  });
  if (admin) api.post('/:id/returns',async (req,res) => {
    const { reason } = z.strictObject({ reason:z.enum(['refused_delivery','customer_return']), receivedInSellableCondition:z.literal(true) }).parse(req.body);
    res.json({ order:await orders.receiveReturn(z.uuid().parse(req.params.id),reason,req.user!.id) });
  });
  return api;
}
