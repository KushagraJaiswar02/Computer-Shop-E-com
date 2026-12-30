import type { ClientSession, Db } from 'mongodb';
import type { Order } from '../orders/model.js';
import { ApiError } from '../auth/service.js';
import { ConfigurationError } from '../config/env.js';

export type Provider = 'razorpay-test' | 'razorpay-live';
export type Binding = { _id:string; customerId:string; provider:Provider; amountMinor:number; currency:'INR';
  providerOrderId?:string; createdAt:Date; updatedAt:Date; leaseUntil:Date;
  launchId?:string; operationId?:string; issuedAt?:Date;
  nextPaymentCheck?:Date; lastPaymentCheck?:Date; paymentCheckCount?:number; paymentCheckOutcome?:'checked'|'unresolved'|'error'|'mismatch' };
export type Attempt = { _id:string; internalPaymentId:string; shopOrderId:string; providerOrderId:string; amountMinor:number; currency:'INR';
  launchId?:string;
  providerStatus:'captured'|'authorized'|'failed'; status:'processing'|'paid'|'failed'|'reconciliation';
  failureCode?:string; createdAt:Date; updatedAt:Date; verifiedAt?:Date;
  // Set once the need to return an unapplied capture has been decided.
  refundCheckedAt?:Date };
export type Refund = { _id:string; paymentId:string; amount:number; status:'requested'|'pending'|'processed'|'failed';
  providerRefundId?:string; sendAttempts?:number; lastFailureAt?:Date; createdAt:Date; updatedAt:Date; nextAttempt:Date;
  // lastError is shown to staff only. stoppedAt ends automatic attempts until staff retry.
  lastError?:{kind:'transient'|'permanent';message:string}; needsAttentionAt?:Date; stoppedAt?:Date;
  generation?:number; previousRefundIds?:string[] };
/** A refund created outside this application, for example in the Razorpay Dashboard. */
export type ExternalRefund = { _id:string; orderId:string; paymentId:string; amount:number; status:'pending'|'processed'|'failed';
  createdAt:Date; updatedAt:Date; releasedAt?:Date; releasedBy?:string; releaseReason?:string };
export async function liveExternalRefunds(db:Db, orderId:string, session?:ClientSession) {
  return db.collection<ExternalRefund>('razorpayExternalRefunds').find({orderId,status:{$ne:'failed'}},session ? {session} : {}).toArray();
}
export const refundTotal = (rows:{amount:number}[]) => rows.reduce((sum,row)=>sum+row.amount,0);
/** Fulfilment stays blocked for a full refund, or a partial one that staff have not released. */
export const refundBlocksFulfilment = (rows:ExternalRefund[], total:number) =>
  rows.length>0 && (refundTotal(rows)>=total || rows.some(row=>!row.releasedAt));
export async function customerPaymentSummary(db:Db, orderId:string, enabled:boolean) {
  const [attempts,refund,external]=await Promise.all([
    db.collection<Attempt>('razorpayPayments').find({shopOrderId:orderId}).sort({updatedAt:-1}).limit(20).toArray(),
    db.collection<Refund>('razorpayRefunds').findOne({_id:orderId}),
    liveExternalRefunds(db,orderId),
  ]);
  const capture=attempts.find(attempt=>attempt.providerStatus==='captured');
  let refundStatus:string|undefined=refund?.status;
  if(!refundStatus && external.length) refundStatus=external.some(row=>row.status==='pending') ? 'pending' :
    refundTotal(external)>=(capture?.amountMinor ?? Infinity) ? 'processed' : 'partially_refunded';
  return {enabled,status:(capture ?? attempts[0])?.status ?? 'pending',refundStatus};
}

/** A refund is allowed only for a captured payment bound to this exact order, never above its total. */
export async function validateRefundEligibility(db:Db, order:Order, paymentId:string, amount:number, session?:ClientSession) {
  const options=session ? {session} : {};
  const binding=await db.collection<Binding>('razorpayOrders').findOne({_id:order._id},options);
  const attempt=await db.collection<Attempt>('razorpayPayments').findOne({_id:paymentId},options);
  const otherRefund=await db.collection<Refund>('razorpayRefunds').findOne({paymentId,_id:{$ne:order._id}},options);
  if(order.paymentMethod!=='online' || order.currency!=='INR' || !Number.isSafeInteger(amount) || amount<=0 ||
     amount>order.totalMinor || !binding || binding.customerId!==order.customerId || !['razorpay-test','razorpay-live'].includes(binding.provider) ||
     !binding.providerOrderId || binding.amountMinor!==order.totalMinor || binding.currency!==order.currency || !attempt ||
     attempt._id!==paymentId || attempt.shopOrderId!==order._id || attempt.providerOrderId!==binding.providerOrderId ||
     attempt.providerStatus!=='captured' || attempt.amountMinor!==order.totalMinor || attempt.currency!==order.currency || otherRefund)
    throw new ApiError(409,'Refund requires payment reconciliation; contact support.');
  return attempt;
}
export async function queueRefund(db:Db, order:Order, session:ClientSession, actorId:string, actorRole:'customer'|'admin') {
  if (order.paymentStatus !== 'paid') return;
  if (!order.paymentReference) throw new ApiError(409,'Refund requires payment reconciliation; contact support.');
  // Money already returned outside the application is never sent a second time.
  const amount=order.totalMinor-refundTotal(await liveExternalRefunds(db,order._id,session));
  if (amount<=0) return;
  await validateRefundEligibility(db,order,order.paymentReference,amount,session);
  const existing=await db.collection<Refund>('razorpayRefunds').findOne({_id:order._id},{session});
  if(existing && (existing.paymentId!==order.paymentReference || existing.amount!==amount))
    throw new ApiError(409,'Refund requires payment reconciliation; contact support.');
  const now = new Date();
  const result=await db.collection<Refund>('razorpayRefunds').updateOne({_id:order._id},{$setOnInsert:{
    paymentId:order.paymentReference, amount, status:'requested', createdAt:now,updatedAt:now,nextAttempt:now,
  }},{upsert:true,session});
  if (result.upsertedCount) await db.collection('orderHistory').insertOne({orderId:order._id,action:'refund_requested',
    actorId,actorRole,previous:null,next:'requested',paymentId:order.paymentReference,at:now},{session});
}
/** Money captured for an order that already closed unpaid is queued for return. */
export async function queueLateRefund(db:Db, order:Order, attempt:Attempt, session:ClientSession) {
  if (!['expired','cancelled'].includes(order.status) || order.paymentStatus==='paid' || order.paymentReference) return;
  const amount=order.totalMinor-refundTotal(await liveExternalRefunds(db,order._id,session));
  if (amount<=0) return;
  const refunds=db.collection<Refund>('razorpayRefunds');
  if (await refunds.findOne({$or:[{_id:order._id},{paymentId:attempt._id}]},{session})) return;
  try { await validateRefundEligibility(db,order,attempt._id,amount,session); }
  catch(e) { if (e instanceof ApiError) return; throw e; } // Stays a payment exception for staff.
  const now=new Date();
  await refunds.insertOne({_id:order._id,paymentId:attempt._id,amount,status:'requested',createdAt:now,updatedAt:now,nextAttempt:now},{session});
  await db.collection('orderHistory').insertOne({orderId:order._id,action:'refund_requested',actorId:'razorpay',
    actorRole:'payment-provider',previous:null,next:'requested',reason:'payment captured after the order closed',
    paymentId:attempt._id,at:now},{session});
}
export async function preparePayments(db:Db, provider:Provider) {
  // Test and live records must never share a database: the sweeps would ask one account about the other's payments.
  if (await db.collection<Binding>('razorpayOrders').findOne({provider:{$ne:provider}},{projection:{_id:1}}))
    throw new ConfigurationError('RAZORPAY_MODE does not match the payments already in this database. Use a separate database for live payments.');
  await db.collection('razorpayOrders').createIndex({providerOrderId:1},{unique:true,sparse:true});
  await db.collection('razorpayPayments').createIndex({internalPaymentId:1},{unique:true,sparse:true});
  await db.collection('razorpayPayments').createIndex({shopOrderId:1,updatedAt:-1});
  await db.collection('razorpayPayments').createIndex({status:1,updatedAt:1});
  await db.collection('razorpayRefunds').createIndex({providerRefundId:1},{unique:true,sparse:true});
  await db.collection('razorpayRefunds').createIndex({paymentId:1},{unique:true});
  await db.collection('razorpayRefunds').createIndex({status:1,nextAttempt:1});
  await db.collection('razorpayExternalRefunds').createIndex({orderId:1,status:1});
  await db.collection('razorpayExternalRefunds').createIndex({paymentId:1});
  await db.collection('razorpayEvents').createIndex({status:1,updatedAt:1});
  await db.collection('razorpayEvents').createIndex({'event.providerOrderId':1,createdAt:-1});
  await db.collection('razorpayEvents').createIndex({'event.providerPaymentId':1,createdAt:-1});
  await db.collection('razorpayOrders').createIndex({createdAt:-1,_id:-1});
  await db.collection('razorpayOrders').createIndex({nextPaymentCheck:1,_id:1},{sparse:true});
  await db.collection('razorpayRefunds').createIndex({createdAt:-1,_id:-1});
  await db.collection('razorpayRefunds').createIndex({status:1,createdAt:-1});
}
