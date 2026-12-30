import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Connection } from 'mongoose';
import { ApiError } from './service.js';
import type { Outbox } from '../mail/outbox.js';
import { requireCsrf } from './security.js';
import { setCustomerActive } from './customerSecurity.js';

export function customerSecurityRouter(connection:Connection, authenticate:RequestHandler, outbox?:Outbox) {
  const router=Router();
  router.use(authenticate,(req,res,next)=>{
    if(req.user?.role!=='admin') throw new ApiError(403,'Administrator required');
    return requireCsrf(req,res,next);
  });
  router.post('/:id/:action',async(req,res)=>{
    z.strictObject({}).parse(req.query);
    const id=z.string().regex(/^[a-f0-9]{24}$/).parse(req.params.id);
    const action=z.enum(['suspend','reactivate']).parse(req.params.action);
    const {reason}=z.strictObject({reason:z.string().trim().min(1).max(500)}).parse(req.body);
    res.json(await setCustomerActive(connection,req.user!.id,id,action==='reactivate',reason,outbox));
    outbox?.kick();
  });
  return router;
}
