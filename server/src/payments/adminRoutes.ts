import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { ApiError } from '../auth/service.js';
import { AdminPaymentReads } from './admin.js';

const number=z.string().regex(/^[1-9]\d{0,4}$/).transform(Number);
const fields={page:number.default(1),limit:number.pipe(z.number().max(100)).default(20),q:z.string().trim().min(1).max(100).optional(),
  from:z.iso.date().optional(),to:z.iso.date().optional(),sort:z.enum(['date-desc','date-asc','amount-desc','amount-asc']).default('date-desc')};
const payments=z.strictObject({...fields,status:z.enum(['pending','processing','paid','failed','reconciliation']).optional()})
  .refine(value=>!value.from || !value.to || value.from<=value.to);
const refunds=z.strictObject({...fields,status:z.enum(['requested','pending','processed','failed']).optional()})
  .refine(value=>!value.from || !value.to || value.from<=value.to);
const pagination=z.strictObject({page:number.default(1),limit:number.pipe(z.number().max(100)).default(20)});

export function adminPayments(reads:AdminPaymentReads,authenticate:RequestHandler) {
  const router=Router();
  router.use(authenticate,(req,_res,next)=>{if(req.user?.role!=='admin') throw new ApiError(403,'Administrator required');next();});
  router.get('/payments',async(req,res)=>{res.json(await reads.payments(payments.parse(req.query)));});
  router.get('/payments/:orderId',async(req,res)=>{z.strictObject({}).parse(req.query);res.json(await reads.detail(z.uuid().parse(req.params.orderId)));});
  router.get('/refunds',async(req,res)=>{res.json(await reads.refunds(refunds.parse(req.query)));});
  router.get('/payment-exceptions',async(req,res)=>{const {page,limit}=pagination.parse(req.query);res.json(await reads.exceptions(page,limit));});
  return router;
}
