// Turns committed business events into emails. Orders, refunds and enquiries never call the mail code:
// they record what happened in their own transaction, and this reads those records afterwards.
import { ObjectId, type Db, type Filter } from 'mongodb';
import type { Order } from '../orders/model.js';
import type { Attempt } from '../payments/records.js';
import type { Outbox } from './outbox.js';
import { compose, reference, rupees, type Content } from './templates.js';

type Marked = { mail?: 'queued' | 'skipped' };
type History = Marked & { _id: ObjectId; orderId: string; action: string; at: Date; amountMinor?: number; reason?: string; actorRole?: string };
export type EnquiryMail = Marked & { _id: string; customerName: string; email: string; phone?: string; companyName?: string; targetBudget?: string;
  message: string; product?: { id: string; name: string; sku: string }; createdAt: Date };
type Refund = { _id: string; amount: number };

const batch = 100;
/** Older events are not emailed: after a long outage a late "order placed" would only confuse. */
const maxAgeMs = 24 * 3600000;

export class Notifications {
  constructor(private readonly db: Db, private readonly outbox: Outbox, private readonly staff: string[], private readonly site: string) {}
  private get history() { return this.db.collection<History>('orderHistory'); }
  private get attempts() { return this.db.collection<Attempt & Marked>('razorpayPayments'); }
  private get enquiries() { return this.db.collection<EnquiryMail>('enquiries'); }

  async prepare() {
    await this.history.createIndex({ mail: 1, at: 1 });
    await this.attempts.createIndex({ mail: 1, providerStatus: 1, updatedAt: 1 });
    await this.enquiries.createIndex({ mail: 1, createdAt: 1 });
    // Records that existed before email was switched on are never announced.
    if (this.outbox.enabled) await this.db.collection<{ _id: string; since: Date }>('mailState')
      .updateOne({ _id: 'events' }, { $setOnInsert: { since: new Date() } }, { upsert: true });
  }

  async sweep() {
    if (!this.outbox.enabled) return;
    const state = await this.db.collection<{ _id: string; since: Date }>('mailState').findOne({ _id: 'events' });
    const since = new Date(Math.max(state ? +state.since : Date.now(), Date.now() - maxAgeMs));
    const unsent = { mail: { $exists: false } };
    for (const row of await this.history.find({ ...unsent, at: { $gte: since } } as Filter<History>).sort({ at: 1, _id: 1 }).limit(batch).toArray())
      await this.settle('order', () => this.orderEvent(row), sent => this.history.updateOne({ _id: row._id }, { $set: { mail: sent } }));
    for (const row of await this.attempts.find({ ...unsent, providerStatus: 'failed', updatedAt: { $gte: since } } as Filter<Attempt & Marked>).limit(batch).toArray())
      await this.settle('payment', () => this.paymentFailed(row), sent => this.attempts.updateOne({ _id: row._id }, { $set: { mail: sent } }));
    for (const row of await this.enquiries.find({ ...unsent, createdAt: { $gte: since } } as Filter<EnquiryMail>).limit(batch).toArray())
      await this.settle('enquiry', () => this.enquiry(row), sent => this.enquiries.updateOne({ _id: row._id }, { $set: { mail: sent } }));
    await this.outbox.drain();
  }

  /** Queue first, mark second. A crash in between repeats the queueing, which the outbox key makes harmless. */
  private async settle(kind: string, queue: () => Promise<boolean>, mark: (sent: 'queued' | 'skipped') => Promise<unknown>) {
    try { await mark(await queue() ? 'queued' : 'skipped'); }
    catch { console.error(JSON.stringify({ event: 'notification_failed', kind })); }
  }

  /** Order emails go only to the confirmed address of the account that placed the order. */
  private async customer(order: Order) {
    if (!ObjectId.isValid(order.customerId)) return null;
    const user = await this.db.collection('users').findOne({ _id: new ObjectId(order.customerId), emailVerified: true }, { projection: { email: 1, name: 1 } });
    return user && { email: user.email as string, name: user.name as string };
  }
  private async toStaff(key: string, kind: string, content: Content) {
    for (const address of this.staff) await this.outbox.add(key + ':staff', kind, address, content);
    return this.staff.length > 0;
  }

  private async orderEvent(row: History) {
    const order = await this.db.collection<Order>('orders').findOne({ _id: row.orderId });
    if (!order) return false;
    const ref = reference(order._id), key = 'order:' + row._id, items = { items: order.items, totalMinor: order.totalMinor };
    let queued = false;
    if (row.action === 'verified_payment') {
      const a = order.shippingAddress;
      queued = await this.toStaff(key, 'staff.order', compose(`New paid order ${ref}`, `New paid order ${ref}`,
        [items, { facts: [['Deliver to', `${a.fullName}\n${a.street}\n${a.city}, ${a.state} ${a.postalCode}`], ['Phone', a.phone]] }],
        { label: 'Open orders', url: this.site + '/admin/orders?q=' + order._id }));
    }
    if (row.action === 'refund_failed') queued = await this.toStaff(key, 'staff.refund', compose(`Refund failed for order ${ref}`,
      `A refund needs attention`, [`Razorpay could not complete the refund for order ${ref}. Open Payment exceptions to retry it.`],
      { label: 'Open payment exceptions', url: this.site + '/admin/payment-exceptions' }));

    const content = await this.customerContent(row, order, ref, items);
    const customer = content && await this.customer(order);
    if (!content || !customer) return queued;
    const [subject, heading, blocks] = content;
    await this.outbox.add(key, 'order.' + row.action, customer.email, compose(subject, heading, [`Hello ${customer.name},`, ...blocks],
      { label: 'View your order', url: this.site + '/account/orders/' + order._id }));
    return true;
  }

  private async customerContent(row: History, order: Order, ref: string, items: { items: Order['items']; totalMinor: number }):
    Promise<[string, string, Parameters<typeof compose>[2]] | null> {
    const refund = async () => rupees(row.amountMinor ?? (await this.db.collection<Refund>('razorpayRefunds').findOne({ _id: order._id }))?.amount ?? order.totalMinor);
    switch (row.action) {
      case 'created': return [`Order ${ref} placed`, 'We have your order',
        [`Order ${ref} is saved and your items are held for 15 minutes while you complete the payment. We will confirm it as soon as the payment arrives.`, items]];
      case 'verified_payment': return [`Payment received for order ${ref}`, 'Your order is confirmed',
        [`We received your payment of ${rupees(order.totalMinor)} for order ${ref}.`, items]];
      case 'expired': return [`Order ${ref} was not completed`, 'Your order was not completed',
        [`We did not receive a payment for order ${ref} in time, so the items were released. If money left your account, it will be refunded automatically.`]];
      case 'received': return [`Order ${ref} accepted`, 'The shop has accepted your order', [`We are getting order ${ref} ready.`]];
      case 'processing': return [`Order ${ref} is being prepared`, 'Your order is being prepared', [`We are preparing order ${ref}.`, items]];
      case 'dispatched': return [`Order ${ref} has been dispatched`, 'Your order has been dispatched', [`Order ${ref} has left the shop.`, items]];
      case 'shipped': return [`Order ${ref} has shipped`, 'Your order is on its way', [`Order ${ref} is on its way to you.`, items]];
      case 'delivered': return [`Order ${ref} delivered`, 'Your order was delivered', [`Order ${ref} is marked as delivered. Contact us if you have not received it.`]];
      case 'cancelled': return [`Order ${ref} cancelled`, 'Your order was cancelled',
        [`Order ${ref} has been cancelled.` + (order.paymentStatus === 'paid' ? ' Your payment will be refunded to the original payment method.' : ' You have not been charged.'), items]];
      case 'returned': return [`Return received for order ${ref}`, 'We received your return', [`The items from order ${ref} are back with us.`]];
      case 'refund_requested': return [`Refund started for order ${ref}`, 'Your refund has been started',
        [`We are refunding ${await refund()} for order ${ref} to your original payment method.`]];
      case 'refund_processed': case 'external_refund_processed': return [`Refund completed for order ${ref}`, 'Your refund has been processed',
        [`A refund of ${await refund()} for order ${ref} has been processed. Your bank decides when it appears in your account.`]];
      default: return null;
    }
  }

  private async paymentFailed(attempt: Attempt) {
    const order = await this.db.collection<Order>('orders').findOne({ _id: attempt.shopOrderId });
    // Once paid, expired or cancelled, the order's own emails say what matters.
    if (order?.status !== 'awaiting_payment') return false;
    const customer = await this.customer(order), ref = reference(order._id);
    if (!customer) return false;
    await this.outbox.add('payment-failed:' + attempt._id, 'payment.failed', customer.email, compose(`Payment did not go through for order ${ref}`,
      'Your payment did not go through', [`Hello ${customer.name},`, `The payment of ${rupees(order.totalMinor)} for order ${ref} was not completed. You can try again while your items are held.`],
      { label: 'View your order', url: this.site + '/account/orders/' + order._id }), { validMs: 15 * 60000 });
    return true;
  }

  private enquiry(row: EnquiryMail) {
    return this.toStaff('enquiry:' + row._id, 'staff.enquiry', compose(`New enquiry from ${row.customerName}`, 'New customer enquiry',
      [{ facts: [...(row.product ? [['Product', `${row.product.name} (${row.product.sku})`] as [string, string]] : []), ['Name', row.customerName], ['Email', row.email],
        ...(row.phone ? [['Phone', row.phone] as [string, string]] : []), ...(row.companyName ? [['Company', row.companyName] as [string, string]] : []),
        ...(row.targetBudget ? [['Budget', row.targetBudget] as [string, string]] : [])] }, row.message],
      { label: 'Open enquiries', url: this.site + '/admin/enquiries' }));
  }
}
