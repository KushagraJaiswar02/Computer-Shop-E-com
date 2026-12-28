import { createHmac, timingSafeEqual } from 'node:crypto';
import Razorpay from 'razorpay';
import type { Db } from 'mongodb';
import { z } from 'zod';
import type { Environment } from '../config/env.js';
import type { Order } from '../orders/model.js';

const orderId = z.string().regex(/^order_[A-Za-z0-9]+$/);
const paymentId = z.string().regex(/^pay_[A-Za-z0-9]+$/);
const providerOrder = z.object({
  id: orderId, receipt: z.string(), amount: z.int().positive(), currency: z.literal('INR'),
});
const payment = z.object({
  id: paymentId, order_id: orderId, amount: z.int().positive(), currency: z.literal('INR'),
  status: z.enum(['authorized', 'captured', 'failed']), error_code:z.string().regex(/^[A-Z0-9_]{1,64}$/).nullish(),
});
const webhook = z.object({
  event: z.enum(['payment.authorized', 'payment.captured', 'payment.failed']),
  created_at: z.int().nonnegative(),
  payload: z.object({ payment: z.object({ entity: payment }) }),
});

const refundEntity = z.object({ id:z.string().regex(/^rfnd_[A-Za-z0-9]+$/), payment_id:paymentId,
  amount:z.int().positive(), currency:z.literal('INR'), status:z.enum(['pending','processed','failed']) });
/** A provider rejection. 400/404/422 will not succeed on repetition without staff action. */
export class ProviderError extends Error {
  constructor(readonly status:number, message:string) { super(message); }
  get permanent() { return [400,404,422].includes(this.status); }
}
const refundWebhook = z.object({ event:z.enum(['refund.created','refund.processed','refund.failed']),
  created_at:z.int().nonnegative(), payload:z.object({refund:z.object({entity:refundEntity})}) });
export type RefundEvent = { eventId:string; refundId:string; providerPaymentId:string; amountMinor:number;
  currency:'INR'; status:'pending'|'processed'|'failed'; occurredAtSeconds:number };
export interface PaymentEvent {
  eventId: string;
  providerOrderId: string;
  providerPaymentId: string;
  status: 'authorized' | 'captured' | 'failed';
  amountMinor: number;
  currency: 'INR';
  failureCode?:string;
  occurredAtSeconds: number;
}

export interface PaymentEventInbox {
  // Atomically persist the normalized event once per provider, mode, and eventId.
  // Reject conflicting content for the same ID. Acknowledge only after durable commit.
  recordOnce(event: PaymentEvent | RefundEvent): Promise<'recorded' | 'duplicate'>;
}

function matchesSignature(secret: string, input: string | Buffer, signature: string) {
  if (typeof signature !== 'string' || signature.length !== 64 || /[^a-f0-9]/.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(input).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

async function bounded<T>(operation:Promise<T>):Promise<T> {
  let timer:NodeJS.Timeout | undefined;
  try {
    return await Promise.race([operation,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('Provider response timed out')),10000);
    })]);
  } finally { clearTimeout(timer); }
}

// Call with the result of readEnvironment. The SDK is constructed only when enabled.
export function createRazorpayService(env: Environment, db: Db,
  connect = (key_id: string, key_secret: string) => new Razorpay({ key_id, key_secret })) {
  if (!env.RAZORPAY_MODE) return null;
  const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: secret, RAZORPAY_WEBHOOK_SECRET: webhookSecret } = env;
  if (env.RAZORPAY_MODE !== 'test' || !keyId?.startsWith('rzp_test_') || !secret || !webhookSecret)
    throw new Error('Invalid Razorpay Test Mode configuration');
  const client = connect(keyId, secret);

  return {
    // Pass the authenticated customer ID. Schedule this after the shop transaction commits.
    async createProviderOrder(shopOrderId: string, customerId: string) {
      const row = await db.collection<Order>('orders').findOne({
        _id: shopOrderId, customerId, paymentMethod: 'online', paymentStatus: 'pending',
        status: 'awaiting_payment', 'reservation.state': 'active',
        $expr: { $gt: ['$reservation.expiresAt', '$$NOW'] },
      }, { projection: { totalMinor: 1, currency: 1 } });
      if (!row || row.currency !== 'INR' || !Number.isSafeInteger(row.totalMinor) || row.totalMinor <= 0)
        throw new Error('Shop order is ineligible for payment');
      const request = { receipt: row._id, amount: row.totalMinor, currency: row.currency };
      let response: unknown;
      try { response = await bounded(Promise.resolve(client.orders.create(request))); }
      catch { throw new Error('Razorpay order creation outcome unknown'); }
      const parsed = providerOrder.safeParse(response);
      if (!parsed.success || parsed.data.receipt !== row._id || parsed.data.amount !== row.totalMinor)
        throw new Error('Razorpay order response could not be reconciled');
      return { shopOrderId: row._id, providerOrderId: parsed.data.id, amountMinor: row.totalMinor, currency: row.currency };
    },

    async recoverOrder(receipt:string, amount:number) {
      const result = await bounded(client.orders.all({ receipt, count:2 }));
      if (!result.items.length) return null;
      const match = providerOrder.safeParse(result.items[0]);
      if (result.items.length !== 1 || !match.success || match.data.receipt !== receipt || match.data.amount !== amount)
        throw new Error('Provider order requires reconciliation');
      return match.data.id;
    },
    async fetchOrder(id:string) { return providerOrder.parse(await bounded(client.orders.fetch(orderId.parse(id)))); },
    async fetchOrderPayments(id:string) {
      const providerId=orderId.parse(id);
      const response=await bounded(client.orders.fetchPayments(providerId));
      const parsed=z.object({count:z.int().nonnegative().max(100),items:z.array(z.object({
        id:paymentId,order_id:orderId,amount:z.int().positive(),currency:z.literal('INR'),
        status:z.enum(['created','authorized','captured','failed','refunded']),error_code:z.string().nullish(),
      })).max(100)}).parse(response);
      if(parsed.count!==parsed.items.length || parsed.items.some(p=>p.order_id!==providerId))
        throw new Error('Provider order payments require investigation');
      return parsed.items;
    },
    async fetchPayment(id:string) {
      const result = await bounded(client.payments.fetch(paymentId.parse(id)));
      return z.object({id:paymentId,order_id:orderId,amount:z.int().positive(),currency:z.literal('INR'),
        status:z.enum(['captured','refunded','authorized','failed']),error_code:z.string().nullish()}).parse(result);
    },
    // key is the idempotency key and receipt. It changes only when staff retry a refund the provider failed.
    async refund(key:string, id:string, amount:number) {
      // SDK 2.9.8 filters custom headers. The official REST endpoint supports refund idempotency.
      const response = await fetch('https://api.razorpay.com/v1/payments/' + paymentId.parse(id) + '/refund', {
        method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
        headers:{Authorization:'Basic ' + Buffer.from(keyId + ':' + secret).toString('base64'),
          'Content-Type':'application/json','X-Refund-Idempotency':key},
        body:JSON.stringify({amount,receipt:key,speed:'normal'}),
      });
      if (!response.ok) {
        const body=await response.json().catch(()=>null) as {error?:{description?:unknown}}|null;
        const description=typeof body?.error?.description==='string' ? body.error.description.slice(0,200) : 'no description';
        throw new ProviderError(response.status,'Razorpay rejected the refund ('+response.status+'): '+description);
      }
      return refundEntity.parse(await response.json());
    },
    async fetchRefund(id:string) {
      return refundEntity.parse(await bounded(client.refunds.fetch(id)));
    },
    async listRefunds(id:string) {
      const payment = paymentId.parse(id);
      const response = await bounded(client.payments.fetchMultipleRefund(payment,{count:100}));
      const schema = refundEntity.extend({receipt:z.string().nullish()});
      const {count,items} = z.object({count:z.int().min(0).max(100),items:z.array(schema).max(100)}).parse(response);
      if (count!==items.length || items.some(item=>item.payment_id!==payment))
        throw new Error('Provider refund history requires review');
      return items;
    },
    // known lists refunds already accounted for (external or superseded), which are not this job's.
    async findRefundForPayment(id:string, receipt:string, amount:number, known:string[] = []) {
      const items = (await this.listRefunds(id)).filter(item=>!known.includes(item.id));
      if (!items.length) return null;
      if (items.length!==1 || items[0].receipt!==receipt || items[0].amount!==amount)
        throw new Error('Provider refund history requires review');
      return items[0];
    },
    // The first argument must come from the stored server-side provider order binding.
    verifyCheckoutSignature(storedProviderOrderId: string, providerPaymentId: string, signature: string) {
      return orderId.safeParse(storedProviderOrderId).success && paymentId.safeParse(providerPaymentId).success &&
        matchesSignature(secret, storedProviderOrderId + '|' + providerPaymentId, signature);
    },

    verifyWebhookSignature(rawBody: Buffer, signature: string) {
      return Buffer.isBuffer(rawBody) && matchesSignature(webhookSecret, rawBody, signature);
    },

    async receiveWebhook(rawBody: Buffer, signature: string, eventId: string, inbox: PaymentEventInbox) {
      if (!Buffer.isBuffer(rawBody) || !matchesSignature(webhookSecret, rawBody, signature))
        throw new Error('Invalid Razorpay webhook signature');
      if (!z.string().min(1).max(256).regex(/^\S+$/).safeParse(eventId).success)
        throw new Error('Invalid Razorpay event ID');
      let body: unknown;
      try { body = JSON.parse(rawBody.toString('utf8')); }
      catch { throw new Error('Invalid Razorpay webhook body'); }
      const refund = refundWebhook.safeParse(body);
      if (refund.success) {
        const entity = refund.data.payload.refund.entity;
        if (refund.data.event !== 'refund.created' && refund.data.event !== 'refund.' + entity.status)
          throw new Error('Inconsistent Razorpay refund event');
        return inbox.recordOnce({eventId,refundId:entity.id,providerPaymentId:entity.payment_id,
          amountMinor:entity.amount,currency:entity.currency,status:refund.data.event==='refund.created'?'pending':entity.status,occurredAtSeconds:refund.data.created_at});
      }
      const parsed = webhook.safeParse(body);
      if (!parsed.success) throw new Error('Unsupported Razorpay payment event');
      const entity = parsed.data.payload.payment.entity;
      if (parsed.data.event !== 'payment.' + entity.status) throw new Error('Inconsistent Razorpay payment event');
      return inbox.recordOnce({
        ...(entity.error_code && {failureCode:entity.error_code}), eventId, providerOrderId: entity.order_id, providerPaymentId: entity.id, status: entity.status,
        amountMinor: entity.amount, currency: entity.currency, occurredAtSeconds: parsed.data.created_at,
      });
    },
  };
}
