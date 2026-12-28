import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { ApiError } from '../auth/service.js';
import { requireCsrf } from '../auth/security.js';
import { emptyBody } from '../auth/validation.js';
import { AdminPaymentReads } from './admin.js';
import type { Payments } from './service.js';

const number=z.string().regex(/^[1-9]\d{0,4}$/).transform(Number);
const fields={page:number.default(1),limit:number.pipe(z.number().max(100)).default(20),q:z.string().trim().min(1).max(100).optional(),
  from:z.iso.date().optional(),to:z.iso.date().optional(),sort:z.enum(['date-desc','date-asc','amount-desc','amount-asc']).default('date-desc')};
const payments=z.strictObject({...fields,status:z.enum(['pending','processing','paid','failed','reconciliation']).optional()})
  .refine(value=>!value.from || !value.to || value.from<=value.to);
const refunds=z.strictObject({...fields,status:z.enum(['requested','pending','processed','failed']).optional()})
  .refine(value=>!value.from || !value.to || value.from<=value.to);
const pagination=z.strictObject({page:number.default(1),limit:number.pipe(z.number().max(100)).default(20)});

export function adminPayments(reads:AdminPaymentReads,authenticate:RequestHandler,service?:Payments) {
  const router=Router();
  router.use(authenticate,(req,_res,next)=>{if(req.user?.role!=='admin') throw new ApiError(403,'Administrator required');next();});
  router.get('/payments',async(req,res)=>{res.json(await reads.payments(payments.parse(req.query)));});
  router.get('/payments/:orderId',async(req,res)=>{z.strictObject({}).parse(req.query);res.json(await reads.detail(z.uuid().parse(req.params.orderId)));});
  router.get('/refunds',async(req,res)=>{res.json(await reads.refunds(refunds.parse(req.query)));});
  router.get('/payment-exceptions',async(req,res)=>{const {page,limit}=pagination.parse(req.query);res.json(await reads.exceptions(page,limit));});
  const configured=()=>{if(!service) throw new ApiError(503,'Payments are not configured.');return service;};
  router.post('/refunds/:orderId/retry',requireCsrf,async(req,res)=>{
    emptyBody.parse(req.body);z.strictObject({}).parse(req.query);
    await configured().retryRefund(z.uuid().parse(req.params.orderId),req.user!.id);res.sendStatus(204);
  });
  router.post('/external-refunds/:refundId/allow-fulfilment',requireCsrf,async(req,res)=>{
    const {reason}=z.strictObject({reason:z.string().trim().min(1).max(500)}).parse(req.body);z.strictObject({}).parse(req.query);
    await configured().allowFulfilment(z.string().regex(/^rfnd_[A-Za-z0-9]+$/).parse(req.params.refundId),req.user!.id,reason);
    res.sendStatus(204);
  });
  return router;
}
