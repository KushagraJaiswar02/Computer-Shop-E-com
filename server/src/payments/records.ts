import type { ClientSession, Db } from 'mongodb';
import type { Order } from '../orders/model.js';

export type Binding = { _id:string; customerId:string; provider:'razorpay-test'; amountMinor:number; currency:'INR';
  providerOrderId?:string; createdAt:Date; updatedAt:Date; leaseUntil:Date };
export type Attempt = { _id:string; internalPaymentId:string; shopOrderId:string; providerOrderId:string; amountMinor:number; currency:'INR';
  providerStatus:'captured'|'authorized'|'failed'; status:'processing'|'paid'|'failed'|'reconciliation';
  failureCode?:string; createdAt:Date; updatedAt:Date; verifiedAt?:Date };
export type Refund = { _id:string; paymentId:string; amount:number; status:'requested'|'pending'|'processed'|'failed';
  providerRefundId?:string; sendAttempts?:number; lastFailureAt?:Date; createdAt:Date; updatedAt:Date; nextAttempt:Date };
export async function queueRefund(db:Db, order:Order, session:ClientSession, actorId:string, actorRole:'customer'|'admin') {
  if (order.paymentStatus !== 'paid' || !order.paymentReference) return;
  const binding = await db.collection<Binding>('razorpayOrders').findOne({ _id:order._id },{session});
  if (!binding) return; // Historical payments have no Razorpay binding.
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
  await db.collection('razorpayRefunds').createIndex({createdAt:-1,_id:-1});
  await db.collection('razorpayRefunds').createIndex({status:1,createdAt:-1});
}
