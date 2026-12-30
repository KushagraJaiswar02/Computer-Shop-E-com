import { randomBytes } from 'node:crypto';
import { ObjectId } from 'mongodb';
import type { Connection } from 'mongoose';
import { ApiError } from './service.js';
import type { Outbox } from '../mail/outbox.js';
import { accountStatus } from '../mail/templates.js';

/** This operation is available only to a currently active administrator. */
export async function setCustomerActive(connection:Connection, actorId:string, targetId:string, active:boolean, reason:string, outbox?:Outbox) {
  if (!ObjectId.isValid(actorId) || !ObjectId.isValid(targetId) || actorId === targetId) throw new ApiError(403,'Account action denied');
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500) throw new ApiError(400,'Reason required');
  return connection.getClient().withSession(session => session.withTransaction(async () => {
    const db=connection.db!;
    const users=db.collection('users');
    const actor=await users.findOne({_id:new ObjectId(actorId),role:'admin',isActive:true},{session,projection:{_id:1}});
    if (!actor) throw new ApiError(403,'Administrator required');
    const target=await users.findOne({_id:new ObjectId(targetId)},{session,projection:{role:1,isActive:1,emailVerified:1,email:1,name:1}});
    if (!target || target.role !== 'customer') throw new ApiError(404,'Customer not found');
    if (target.isActive === active) return {isActive:active,changed:false};
    if (typeof target.isActive !== 'boolean') throw new ApiError(409,'Account status requires reconciliation');
    const version=randomBytes(32).toString('hex');
    const updated=await users.updateOne({_id:new ObjectId(targetId),role:'customer',isActive:target.isActive},
      {$set:{isActive:active,securityVersion:version,updatedAt:new Date()}},{session});
    if (!updated.matchedCount) throw new ApiError(409,'Account changed. Retry the request.');
    await db.collection('sessions').deleteMany({'session.identity.userId':targetId},{session});
    await db.collection('customerSecurityAudit').insertOne({actorId,targetId,action:active?'reactivate':'suspend',
      reason:reason.trim(),previousActive:target.isActive,newActive:active,at:new Date()},{session});
    if (target.emailVerified === true) await outbox?.add('account-status:' + version,'auth.status',target.email,accountStatus(target.name,active),{session});
    return {isActive:active,changed:true};
  },{readPreference:'primary',readConcern:{level:'snapshot'},writeConcern:{w:'majority',journal:true}}));
}
