import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { ApiError } from './service.js';
import { AdminCustomers } from './adminCustomers.js';
const n=z.string().regex(/^[1-9]\d{0,4}$/).transform(Number);
const paging={page:n.default(1),limit:n.pipe(z.number().max(100)).default(20)};
const list=z.strictObject({...paging,q:z.string().trim().min(1).max(100).optional(),status:z.enum(['active','suspended']).optional(),from:z.iso.date().optional(),to:z.iso.date().optional(),sort:z.enum(['date-desc','date-asc','name-asc','name-desc']).default('date-desc')}).refine(v=>!v.from||!v.to||v.from<=v.to);
const pagination=z.strictObject(paging);
const id=z.string().regex(/^[a-f0-9]{24}$/);
export function adminCustomerRoutes(service:AdminCustomers,authenticate:RequestHandler,securityActionsEnabled:boolean) {
  const router=Router();
  router.use(authenticate,(req,_res,next)=>{if(req.user?.role!=='admin')throw new ApiError(403,'Administrator required');next();});
  router.get('/',async(req,res)=>{res.json(await service.list(list.parse(req.query)));});
  router.get('/:id',async(req,res)=>{z.strictObject({}).parse(req.query);res.json({...await service.detail(id.parse(req.params.id)),securityActionsEnabled});});
  router.get('/:id/activity',async(req,res)=>{const {page,limit}=pagination.parse(req.query);res.json(await service.activity(id.parse(req.params.id),page,limit));});
  router.get('/:id/audit',async(req,res)=>{const {page,limit}=pagination.parse(req.query);res.json(await service.audit(id.parse(req.params.id),page,limit));});
  return router;
}
