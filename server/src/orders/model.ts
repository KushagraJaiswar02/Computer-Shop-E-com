import { z } from 'zod';
import { MongoServerError, type Db } from 'mongodb';
import { maxLines, maxQuantity } from '../cart/validation.js';

const addressText = (max: number) => z.string().trim().min(1).max(max);
export const address = z.strictObject({
  fullName: addressText(80), street: addressText(240), city: addressText(100), state: addressText(100),
  postalCode: z.string().trim().regex(/^[A-Za-z0-9 -]{3,12}$/),
  phone: z.string().trim().max(32).regex(/^[+\d\s().-]+$/).refine(s => /^\d{7,15}$/.test(s.replace(/\D/g, ''))),
});
export const checkoutInput = z.strictObject({
  checkoutRequestId: z.uuid(), quoteFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  paymentMethod: z.literal('online'), shippingAddress: address,
});
export type Checkout = z.infer<typeof checkoutInput>;
export type Status = 'awaiting_payment' | 'received' | 'confirmed' | 'processing' | 'dispatched' | 'shipped' | 'delivered' | 'cancelled' | 'expired' | 'returned';
export type Line = { productId: string; sku: string; name: string; quantity: number; unitPriceMinor: number; lineTotalMinor: number;
  // Image at purchase. '' = the product had none; absent = order predates image snapshots.
  imageUrl?: string };
export type Order = Omit<Checkout,'quoteFingerprint'> & {
  _id: string; customerId: string; requestFingerprint: string; cartRevision: number;
  status: Status; paymentStatus: 'pending' | 'paid' | 'cash_collected' | 'cancelled' | 'expired';
  reservation: { state: 'active' | 'released' | 'consumed'; expiresAt: Date | null };
  items: Line[]; currency: 'INR'; subtotalMinor: number; totalMinor: number; createdAt: Date; updatedAt: Date;
  receivedAt?: Date; confirmedAt?: Date; processingAt?: Date; dispatchedAt?: Date; cancelledAt?: Date; shippedAt?: Date; deliveredAt?: Date; cashCollectedAt?: Date;
  paymentReference?: string; returnedAt?: Date; returnReason?: 'refused_delivery' | 'customer_return';
  paymentLaunchRevision?: number;
  // Keyed digest of the buyer's network, used only to limit unpaid reservations.
  networkTag?: string;
};
export async function prepareOrders(db: Db) {
  const money = { bsonType:'number', minimum:0, maximum:Number.MAX_SAFE_INTEGER, multipleOf:1 };
  const string = { bsonType:'string' }, date = { bsonType:'date' };
  const addressFields = ['fullName','street','city','state','postalCode','phone'];
  const properties = {
    _id:string, customerId:string, checkoutRequestId:string, requestFingerprint:string,
    cartRevision:{ bsonType:'number', minimum:1, multipleOf:1 },
    status:{ enum:['awaiting_payment','received','confirmed','processing','dispatched','shipped','delivered','expired','cancelled','returned'] },
    paymentMethod:{ enum:['cod','online'] }, paymentStatus:{ enum:['pending','paid','cash_collected','cancelled','expired'] },
    currency:{ enum:['INR'] }, subtotalMinor:money, totalMinor:money, createdAt:date, updatedAt:date,
    shippingAddress:{ bsonType:'object', required:addressFields, additionalProperties:false,
      properties:Object.fromEntries(addressFields.map(key => [key,string])) },
    reservation:{ bsonType:'object', required:['state','expiresAt'], additionalProperties:false,
      properties:{ state:{ enum:['active','released','consumed'] }, expiresAt:{ bsonType:['date','null'] } } },
    items:{ bsonType:'array', minItems:1, maxItems:maxLines, items:{ bsonType:'object', additionalProperties:false,
      required:['productId','sku','name','quantity','unitPriceMinor','lineTotalMinor'],
      properties:{ productId:string, sku:string, name:string, quantity:{ bsonType:'number',minimum:1,maximum:maxQuantity,multipleOf:1 },
        unitPriceMinor:money, lineTotalMinor:money, imageUrl:string } } },
  };
  const validator = { $jsonSchema:{ bsonType:'object', required:Object.keys(properties), additionalProperties:false,
    properties:{ ...properties, receivedAt:date, confirmedAt:date, processingAt:date, dispatchedAt:date, cancelledAt:date, shippedAt:date, deliveredAt:date,
      cashCollectedAt:date, paymentReference:string, networkTag:string, paymentLaunchRevision:{bsonType:'number',minimum:1,multipleOf:1},
      returnedAt:date, returnReason:{ enum:['refused_delivery','customer_return'] } } } };
  try { await db.createCollection('orders',{ validator }); }
  catch(error) {
    if (!(error instanceof MongoServerError && error.code === 48)) throw error;
    await db.command({collMod:'orders',validator});
  }
  const rows = db.collection<Order>('orders');
  await rows.createIndex({ customerId: 1, checkoutRequestId: 1 }, { unique: true });
  await rows.createIndex({ customerId: 1 }, { unique: true, partialFilterExpression: { status: 'awaiting_payment' } });
  await rows.createIndex({ 'reservation.expiresAt': 1, _id: 1 }, { partialFilterExpression: { status: 'awaiting_payment' } });
  await rows.createIndex({ networkTag: 1 }, { partialFilterExpression: { status: 'awaiting_payment' } });
  await rows.createIndex({ customerId: 1, createdAt: -1, _id: -1 });
  await rows.createIndex({ createdAt: -1, _id: -1 });
  await rows.createIndex({ paymentReference: 1 }, { unique: true, sparse: true });
  await rows.createIndex({ status: 1, createdAt: -1, _id: -1 });
  await rows.createIndex({ paymentStatus: 1, createdAt: -1, _id: -1 });
  await rows.createIndex({ totalMinor: 1, _id: 1 });
  await db.collection('orderHistory').createIndex({ orderId: 1, at: -1, _id: -1 });
}
export function orderView(row: Order) {
  return { id: row._id, status: row.status, paymentMethod: row.paymentMethod, paymentStatus: row.paymentStatus,
    reservationState: row.reservation.state, expiresAt: row.reservation.expiresAt, currency: row.currency,
    items: row.items.map(({ productId, sku, name, quantity, unitPriceMinor, lineTotalMinor, imageUrl }) =>
      ({ productId, sku, name, quantity, unitPriceMinor, lineTotalMinor, ...(imageUrl && { imageUrl }) })),
    shippingAddress: address.parse(row.shippingAddress), subtotalMinor: row.subtotalMinor, totalMinor: row.totalMinor,
    createdAt: row.createdAt, updatedAt: row.updatedAt, receivedAt: row.receivedAt, confirmedAt: row.confirmedAt, processingAt: row.processingAt, dispatchedAt: row.dispatchedAt,
    shippedAt: row.shippedAt, deliveredAt: row.deliveredAt, cancelledAt: row.cancelledAt, cashCollectedAt: row.cashCollectedAt,
    returnedAt: row.returnedAt, returnReason: row.returnReason };
}
