import type { ClientSession, Db } from 'mongodb';
import type { Order } from '../orders/model.js';
import { ApiError } from '../auth/service.js';

export type Binding = { _id:string; customerId:string; provider:'razorpay-test'; amountMinor:number; currency:'INR';
  providerOrderId?:string; createdAt:Date; updatedAt:Date; leaseUntil:Date;
  launchId?:string; operationId?:string; issuedAt?:Date;
  nextPaymentCheck?:Date; lastPaymentCheck?:Date; paymentCheckCount?:number; paymentCheckOutcome?:'checked'|'unresolved'|'error'|'mismatch' };
export type Attempt = { _id:string; internalPaymentId:string; shopOrderId:string; providerOrderId:string; amountMinor:number; currency:'INR';
  launchId?:string;
  providerStatus:'captured'|'authorized'|'failed'; status:'processing'|'paid'|'failed'|'reconciliation';
  failureCode?:string; createdAt:Date; updatedAt:Date; verifiedAt?:Date };
export type Refund = { _id:string; paymentId:string; amount:number; status:'requested'|'pending'|'processed'|'failed';
  providerRefundId?:string; sendAttempts?:number; lastFailureAt?:Date; createdAt:Date; updatedAt:Date; nextAttempt:Date };
export async function customerPaymentSummary(db:Db, orderId:string, enabled:boolean) {
  const [attempts,refund]=await Promise.all([
    db.collection<Attempt>('razorpayPayments').find({shopOrderId:orderId}).sort({updatedAt:-1}).limit(20).toArray(),
    db.collection<Refund>('razorpayRefunds').findOne({_id:orderId}),
  ]);
  const capture=attempts.find(attempt=>attempt.providerStatus==='captured');
  return {enabled,status:(capture ?? attempts[0])?.status ?? 'pending',refundStatus:refund?.status};
}

/** A full refund is allowed only for a captured payment bound to this exact order. */
export async function validateRefundEligibility(db:Db, order:Order, paymentId:string, amount:number, session?:ClientSession) {
  const options=session ? {session} : {};
  const binding=await db.collection<Binding>('razorpayOrders').findOne({_id:order._id},options);
  const attempt=await db.collection<Attempt>('razorpayPayments').findOne({_id:paymentId},options);
  const otherRefund=await db.collection<Refund>('razorpayRefunds').findOne({paymentId,_id:{$ne:order._id}},options);
  if(order.paymentMethod!=='online' || order.currency!=='INR' || !Number.isSafeInteger(amount) || amount<=0 ||
     amount!==order.totalMinor || !binding || binding.customerId!==order.customerId || binding.provider!=='razorpay-test' ||
     !binding.providerOrderId || binding.amountMinor!==amount || binding.currency!==order.currency || !attempt ||
     attempt._id!==paymentId || attempt.shopOrderId!==order._id || attempt.providerOrderId!==binding.providerOrderId ||
     attempt.providerStatus!=='captured' || attempt.amountMinor!==amount || attempt.currency!==order.currency || otherRefund)
    throw new ApiError(409,'Refund requires payment reconciliation; contact support.');
  return attempt;
}
export async function queueRefund(db:Db, order:Order, session:ClientSession, actorId:string, actorRole:'customer'|'admin') {
  if (order.paymentStatus !== 'paid') return;
  if (!order.paymentReference) throw new ApiError(409,'Refund requires payment reconciliation; contact support.');
  await validateRefundEligibility(db,order,order.paymentReference,order.totalMinor,session);
  const existing=await db.collection<Refund>('razorpayRefunds').findOne({_id:order._id},{session});
  if(existing && (existing.paymentId!==order.paymentReference || existing.amount!==order.totalMinor))
    throw new ApiError(409,'Refund requires payment reconciliation; contact support.');
  const now = new Date();
  const result=await db.collection<Refund>('razorpayRefunds').updateOne({_id:order._id},{$setOnInsert:{
    paymentId:order.paymentReference, amount:order.totalMinor, status:'requested', createdAt:now,updatedAt:now,nextAttempt:now,
  }},{upsert:true,session});
  if (result.upsertedCount) await db.collection('orderHistory').insertOne({orderId:order._id,action:'refund_requested',
    actorId,actorRole,previous:null,next:'requested',paymentId:order.paymentReference,at:now},{session});
}
export async function preparePayments(db:Db) {
  await db.collection('razorpayOrders').createIndex({providerOrderId:1},{unique:true,sparse:true});
  await db.collection('razorpayPayments').createIndex({internalPaymentId:1},{unique:true,sparse:true});
  await db.collection('razorpayPayments').createIndex({shopOrderId:1,updatedAt:-1});
  await db.collection('razorpayPayments').createIndex({status:1,updatedAt:1});
  await db.collection('razorpayRefunds').createIndex({providerRefundId:1},{unique:true,sparse:true});
  await db.collection('razorpayRefunds').createIndex({paymentId:1},{unique:true});
  await db.collection('razorpayRefunds').createIndex({status:1,nextAttempt:1});
  await db.collection('razorpayEvents').createIndex({status:1,updatedAt:1});
  await db.collection('razorpayEvents').createIndex({'event.providerOrderId':1,createdAt:-1});
  await db.collection('razorpayEvents').createIndex({'event.providerPaymentId':1,createdAt:-1});
  await db.collection('razorpayOrders').createIndex({createdAt:-1,_id:-1});
  await db.collection('razorpayOrders').createIndex({nextPaymentCheck:1,_id:1},{sparse:true});
  await db.collection('razorpayRefunds').createIndex({createdAt:-1,_id:-1});
  await db.collection('razorpayRefunds').createIndex({status:1,createdAt:-1});
}
