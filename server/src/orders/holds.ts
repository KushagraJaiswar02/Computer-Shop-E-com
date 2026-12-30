// Limits on unpaid reservations. A hold takes stock away from other customers for free, so an account
// that keeps letting holds lapse has to wait before the next one. Paying for an order clears the record.
import { ObjectId, type Db } from 'mongodb';
import { ApiError } from '../auth/service.js';
import type { Order } from './model.js';

export const HOLD_POLICY = {
  windowHours: 24,
  /** Lapsed holds allowed without any delay. */
  free: 3,
  /** Wait after the third, fourth, and any later lapsed hold, counted from the last one. */
  waitMinutes: [15, 60, 360],
  /** Unpaid holds open at once from one network. High enough for an office or a shared mobile address. */
  perNetwork: 10,
} as const;

export async function assertMayReserve(db: Db, owner: string, networkTag: string) {
  const user = ObjectId.isValid(owner) ? await db.collection('users').findOne({ _id: new ObjectId(owner), isActive: true }, { projection: { emailVerified: 1 } }) : null;
  if (!user) throw new ApiError(401, 'Authentication required');
  if (user.emailVerified !== true) throw new ApiError(403, 'Confirm your email address before placing an order.');

  const orders = db.collection<Order>('orders'), now = new Date();
  const since = new Date(+now - HOLD_POLICY.windowHours * 3600000);
  const lastPaid = await orders.findOne({ customerId: owner, paymentStatus: 'paid', createdAt: { $gte: since } }, { sort: { createdAt: -1 }, projection: { createdAt: 1 } });
  const recent = await orders.find({ customerId: owner, createdAt: { $gte: lastPaid?.createdAt ?? since },
    $or: [{ status: 'expired' }, { status: 'cancelled', paymentStatus: 'cancelled' }, { status: 'awaiting_payment', 'reservation.expiresAt': { $lte: now } }] },
  { projection: { updatedAt: 1 } }).sort({ updatedAt: -1 }).limit(50).toArray();
  // A payment that arrived too late was still an honest attempt.
  const captured = new Set((await db.collection('razorpayPayments').find({ shopOrderId: { $in: recent.map(row => row._id) }, providerStatus: 'captured' },
    { projection: { shopOrderId: 1 } }).toArray()).map(row => row.shopOrderId as string));
  const lapsed = recent.filter(row => !captured.has(row._id));
  if (lapsed.length >= HOLD_POLICY.free) {
    const minutes = HOLD_POLICY.waitMinutes[Math.min(lapsed.length - HOLD_POLICY.free, HOLD_POLICY.waitMinutes.length - 1)];
    const wait = Math.ceil((+lapsed[0].updatedAt + minutes * 60000 - +now) / 60000);
    if (wait > 0) {
      console.warn(JSON.stringify({ event: 'reservation_cooldown', customerId: owner, lapsed: lapsed.length }));
      throw new ApiError(429, `Several of your recent orders were not paid for. You can place another in ${wait} minute${wait === 1 ? '' : 's'}, or contact the shop for help.`);
    }
  }
  if (await orders.countDocuments({ networkTag, status: 'awaiting_payment' }) >= HOLD_POLICY.perNetwork) {
    console.warn(JSON.stringify({ event: 'reservation_network_limit' }));
    throw new ApiError(429, 'Too many unpaid orders are open from your network. Try again in a few minutes.');
  }
}
