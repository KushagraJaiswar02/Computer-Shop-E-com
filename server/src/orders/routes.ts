import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireCsrf } from '../auth/security.js';
import { ApiError } from '../auth/service.js';
import { emptyBody } from '../auth/validation.js';
import { checkoutInput } from './model.js';
import type { Payments } from '../payments/service.js';
import type { Db } from 'mongodb';
import { customerPaymentSummary } from '../payments/records.js';
import { Orders } from './service.js';
import { assertMayReserve } from './holds.js';

const integer = z.string().regex(/^[1-9]\d{0,4}$/).transform(Number);
const pagination = z.strictObject({ page:integer.default(1), limit:integer.pipe(z.number().max(100)).default(20) });
const adminList = z.strictObject({ page:integer.default(1), limit:integer.pipe(z.number().max(100)).default(20),
  q:z.string().trim().min(1).max(100).optional(), status:z.enum(['awaiting_payment','received','confirmed','processing','dispatched','shipped','delivered','cancelled','expired','returned']).optional(),
  paymentStatus:z.enum(['pending','paid','cash_collected','cancelled','expired']).optional(),
  from:z.iso.date().optional(), to:z.iso.date().optional(), sort:z.enum(['date-desc','date-asc','total-desc','total-asc']).default('date-desc'),
}).refine(value => !value.from || !value.to || value.from <= value.to);
const guard: RequestHandler = (req,res,next) => {
  if (['GET','HEAD'].includes(req.method)) { emptyBody.parse(req.body); return next(); }
  emptyBody.parse(req.query);
  return requireCsrf(req,res,next);
};
export function checkoutRouter(orders: Orders, authenticate: RequestHandler, limit:RequestHandler, db:Db,
  networkTag:(req:Request)=>string, payments?:Payments) {
  const api = Router();
  api.use(authenticate,guard);
  api.get('/preview', async (req,res) => { emptyBody.parse(req.query); res.json({...await orders.preview(req.user!.id),paymentEnabled:!!payments,
    ...(payments && {paymentMode:payments.mode}),emailVerified:req.user!.emailVerified}); });
  api.post('/', limit, async (req,res) => {
    const input = checkoutInput.parse(req.body);
    const tag = networkTag(req);
    // A repeat of a request that already created an order only reads it back.
    if (!await orders.hasRequest(req.user!.id,input.checkoutRequestId)) await assertMayReserve(db,req.user!.id,tag);
    const { order,created } = await orders.checkout(req.user!.id,input,req.user!.role,tag);
    let payment;
    if (payments && order.status==='awaiting_payment') {
      // Checkout has committed. Return its identity even when the provider needs a retry.
      try { payment=await payments.start(order.id,req.user!.id,input.checkoutRequestId); } catch { payment=null; }
    }
    res.status(created ? 201 : 200).json({ order,payment });
  });
  return api;
}
export function orderRouter(orders: Orders, authenticate: RequestHandler, admin:boolean, limit:RequestHandler, db:Db, payments?:Payments) {
  const api = Router();
  api.use(authenticate);
  if (admin) api.use((req,_res,next) => {
    if (req.user!.role !== 'admin') throw new ApiError(403,'Administrator required');
    next();
  });
  api.use(guard);
  api.get('/', async (req,res) => {
    if (admin) { res.json(await orders.adminList(adminList.parse(req.query))); return; }
    const {page,limit} = pagination.parse(req.query);
    res.json(await orders.list(page,limit,req.user!.id));
  });
  if (admin) api.get('/:id/history', async (req,res) => {
    const {page,limit}=pagination.parse(req.query);
    res.json(await orders.adminHistory(z.uuid().parse(req.params.id),page,limit));
  });
  api.get('/:id', async (req,res) => {
    emptyBody.parse(req.query);
    const id=z.uuid().parse(req.params.id);
    const order=await orders.detail(id,admin ? undefined : req.user!.id);
    const payment=admin ? await payments?.summary(id,true) : await customerPaymentSummary(db,id,!!payments);
    res.json({order,payment, ...(admin ? await orders.adminDetails(id) : {})});
  });
  if (!admin && payments) {
    api.post('/:id/payment',limit,async(req,res)=>{
      const {operationId}=z.strictObject({operationId:z.uuid()}).parse(req.body);
      res.json(await payments.start(z.uuid().parse(req.params.id),req.user!.id,operationId));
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
    const {action} = z.strictObject({ action:z.enum(['received','processing','dispatched','shipped','delivered']) }).parse(req.body);
    const id=z.uuid().parse(req.params.id);
    if (action==='dispatched' || action==='shipped') await payments?.reconcileOrderRefunds(id);
    res.json({ order:await orders.fulfil(id,action,req.user!.id) });
  });
  if (admin) api.post('/:id/cancel',limit,async (req,res) => {
    const { reason } = z.strictObject({reason:z.string().trim().min(1).max(500)}).parse(req.body);
    res.json({order:await orders.adminCancel(z.uuid().parse(req.params.id),req.user!.id,reason)});
  });
  else api.post('/:id/cancel',limit,async (req,res) => {
    emptyBody.parse(req.body);
    res.json({ order:await orders.cancel(z.uuid().parse(req.params.id),req.user!.id,req.user!.role) });
  });
  if (admin) api.post('/:id/returns',async (req,res) => {
    const { reason } = z.strictObject({ reason:z.enum(['refused_delivery','customer_return']), receivedInSellableCondition:z.literal(true) }).parse(req.body);
    res.json({ order:await orders.receiveReturn(z.uuid().parse(req.params.id),reason,req.user!.id) });
  });
  return api;
}
