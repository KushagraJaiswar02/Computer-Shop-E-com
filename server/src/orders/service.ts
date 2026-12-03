import { createHash, randomUUID } from 'node:crypto';
import { MongoServerError, type ClientSession, type Filter } from 'mongodb';
import type { Connection } from 'mongoose';
import { ApiError } from '../auth/service.js';
import type { ProductRow } from '../catalog/models.js';
import { maxStock } from '../catalog/validation.js';
import { orderView, type Checkout, type Line, type Order, type Status } from './model.js';

type Cart = { _id: string; revision: number; lines: { productId: string; quantity: number; observedPriceMinor: number }[] };
type Action = 'cancel' | 'expire' | 'processing' | 'shipped' | 'delivered' | 'cash_collected' | 'verified_payment';
export type VerifiedPayment = { orderId: string; reference: string; currency: 'INR'; amountMinor: number };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const conflict = (message: string) => new ApiError(409, message);
const overdue = { $lte: ['$reservation.expiresAt', '$$NOW'] };
export class Orders {
  constructor(private connection: Connection) {}
  private get db() { return this.connection.db!; }
  private get rows() { return this.db.collection<Order>('orders'); }
  private get products() { return this.db.collection<ProductRow>('products'); }
  private get carts() { return this.db.collection<Cart>('carts'); }
  private transaction<T>(run: (session: ClientSession) => Promise<T>) {
    return this.connection.getClient().withSession(s => s.withTransaction(() => run(s), {
      readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority', journal: true },
      timeoutMS: 10000,
    }));
  }

  private async quote(owner: string, session: ClientSession) {
    const cart = await this.carts.findOne({ _id: owner }, { session });
    const lines = [...cart?.lines ?? []].sort((a,b) => a.productId.localeCompare(b.productId, 'en'));
    const products = await this.products.find({ _id: { $in: lines.map(l => l.productId) }, published: true, archived: false },
      { session, projection: { sku: 1, name: 1, stock: 1, priceMinor: 1 } }).toArray();
    const lookup = new Map(products.map(p => [p._id,p]));
    const items: Line[] = [], issues: { productId: string; reason: string }[] = [], changedPrices: string[] = [];
    for (const { productId, quantity, observedPriceMinor } of lines) {
      const p = lookup.get(productId);
      if (!p) { issues.push({ productId, reason: 'unavailable' }); continue; }
      if (p.stock < quantity) issues.push({ productId, reason: 'insufficient_stock' });
      if (observedPriceMinor !== p.priceMinor) changedPrices.push(productId);
      items.push({ productId, sku: p.sku, name: p.name, quantity, unitPriceMinor: p.priceMinor, lineTotalMinor: p.priceMinor * quantity });
    }
    const subtotalMinor = items.reduce((sum, item) => sum + item.lineTotalMinor, 0);
    const revision = cart?.revision ?? 0;
    return { revision, items, issues, changedPrices, subtotalMinor, totalMinor: subtotalMinor, currency: 'INR' as const,
      canCheckout: !!items.length && !issues.length, quoteFingerprint: hash([owner,revision,items,issues,subtotalMinor]) };
  }

  preview(owner: string) {
    return this.transaction(async session => { const { revision, ...view } = await this.quote(owner,session); return view; });
  }

  private async inventory(order: Order, movement: 'reserve' | 'release' | 'consume' | 'return', actorId: string, session: ClientSession) {
    for (const item of order.items) {
      const reserve = movement === 'reserve';
      const delta = reserve ? -item.quantity : movement === 'consume' ? 0 : item.quantity;
      const reservedDelta = reserve ? item.quantity : movement === 'return' ? 0 : -item.quantity;
      const filter: Filter<ProductRow> = reserve
        ? { published: true, archived: false, stock: { $gte: item.quantity }, priceMinor: item.unitPriceMinor }
        : movement === 'return'
          ? { $expr:{ $lte:[{ $add:['$stock',{ $ifNull:['$reserved',0] },item.quantity] },maxStock] } }
          : { reserved: { $gte: item.quantity } };
      const result = await this.products.updateOne({ _id: item.productId, ...filter },
        { $inc: { stock: delta, reserved: reservedDelta }, $currentDate: { updatedAt: true } }, { session });
      if (!result.matchedCount) {
        if (reserve) throw conflict('Stock or price changed. Review your cart.');
        if (movement === 'return') throw conflict('Inventory cannot accept all returned units.');
        throw new Error('Reservation inventory mismatch');
      }
      await this.db.collection<{_id: string; [k: string]: unknown}>('catalogAudit').insertOne({
        _id: [order._id,movement,item.productId].join(':'), actorId, action: 'order.' + movement, target: item.productId,
        orderId: order._id, delta, reservedDelta, at: new Date(),
      }, { session });
    }
  }

  async checkout(owner: string, input: Checkout) {
    const key = { customerId: owner, checkoutRequestId: input.checkoutRequestId };
    const fingerprint = hash([input.quoteFingerprint,input.paymentMethod,input.shippingAddress]);
    const replay = (o: Order) => {
      if (o.requestFingerprint !== fingerprint) throw conflict('Checkout request ID already used for different details.');
      return { created: false, order: orderView(o) };
    };
    const existing = await this.rows.findOne(key);
    if (existing) return replay(await this.current(existing));
    const pending = await this.rows.findOne({ customerId: owner, status: 'awaiting_payment', $expr: overdue });
    if (pending) await this.transition(pending._id,'expire','expiry');
    const id = randomUUID();
    try {
      return await this.transaction(async session => {
        const prior = await this.rows.findOne(key,{ session });
        if (prior) return replay(prior);
        const quote = await this.quote(owner,session);
        if (!quote.canCheckout) throw conflict('Cart is empty or contains unavailable quantities.');
        if (quote.quoteFingerprint !== input.quoteFingerprint) throw conflict('Cart or price changed. Review the new quote.');
        const now = new Date(), online = input.paymentMethod === 'online';
        const order: Order = { _id: id, ...key, requestFingerprint: fingerprint, cartRevision: quote.revision,
          paymentMethod: input.paymentMethod, shippingAddress: input.shippingAddress, paymentStatus: 'pending',
          status: online ? 'awaiting_payment' : 'confirmed', reservation: { state: 'active', expiresAt: online ? new Date(+now + 900000) : null },
          items: quote.items, currency: 'INR', subtotalMinor: quote.subtotalMinor, totalMinor: quote.totalMinor,
          createdAt: now, updatedAt: now, ...(!online && { confirmedAt: now }) };
        await this.rows.insertOne(order,{ session });
        await this.inventory(order,'reserve',owner,session);
        const cleared = await this.carts.updateOne({ _id: owner, revision: quote.revision },
          { $set: { lines: [] }, $inc: { revision: 1 }, $currentDate: { updatedAt: true } }, { session });
        if (!cleared.matchedCount) throw conflict('Cart changed. Review the new quote.');
        return { created: true, order: orderView(order) };
      });
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
      const prior = await this.rows.findOne(key);
      if (prior) return replay(await this.current(prior));
      throw conflict('An online checkout is already awaiting payment.');
    }
  }

  private async current(order: Order) {
    if (order.status === 'awaiting_payment' && order.reservation.expiresAt! <= new Date()) {
      return this.transition(order._id,'expire','expiry');
    }
    return order;
  }
  async detail(id: string, customerId?: string) {
    const row = await this.rows.findOne({ _id: id, ...(customerId && { customerId }) });
    if (!row) throw new ApiError(404,'Order not found');
    return orderView(await this.current(row));
  }
  async list(page: number, limit: number, customerId?: string) {
    const filter = customerId ? { customerId } : {};
    const rows = await this.rows.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page-1)*limit).limit(limit).toArray();
    const orders = [];
    for (const row of rows) orders.push(orderView(await this.current(row)));
    return { orders, page, limit, total: await this.rows.countDocuments(filter) };
  }
  async cancel(id: string, owner: string) {
    return orderView(await this.transition(id,'cancel',owner,owner));
  }
  async fulfil(id: string, action: 'processing' | 'shipped' | 'delivered' | 'cash_collected', admin: string) {
    return orderView(await this.transition(id,action,admin));
  }
  // Only a future adapter that authenticates the provider and binds its payment to this order may call this.
  async acceptVerifiedPayment(payment: VerifiedPayment) {
    return orderView(await this.transition(payment.orderId,'verified_payment','payment-provider',undefined,payment));
  }
  async expire(id: string) { await this.transition(id,'expire','expiry'); }

  async receiveReturn(id: string, reason: NonNullable<Order['returnReason']>, admin: string) {
    return this.transaction(async session => {
      const row = await this.rows.findOne({ _id:id },{ session });
      if (!row) throw new ApiError(404,'Order not found');
      if (row.status === 'returned' && row.returnReason === reason) return orderView(row);
      if (!['delivered','shipped'].includes(row.status)) throw conflict('Only dispatched orders may be received back.');
      await this.inventory(row,'return',admin,session);
      const now = new Date();
      const returned = await this.rows.findOneAndUpdate({ _id:id,status:row.status },{ $set:{
        status:'returned', returnReason:reason, returnedAt:now, updatedAt:now,
        paymentStatus:row.paymentStatus === 'pending' ? 'cancelled' : row.paymentStatus,
      } },{ session,returnDocument:'after' });
      return orderView(returned!);
    });
  }

  private async transition(id: string, action: Action, actor: string, customerId?: string, payment?: VerifiedPayment) {
    const result = await this.transaction(async session => {
      const owner = { _id: id, ...(customerId && { customerId }) };
      const row = await this.rows.findOne(owner,{ session });
      if (!row) throw new ApiError(404,'Order not found');
      const now = new Date();
      const update = async (changes: Partial<Order>, filter: Filter<Order> = {}) =>
        this.rows.findOneAndUpdate({ ...owner, status: row.status, ...filter }, { $set: { ...changes, updatedAt: now } },
          { session, returnDocument: 'after' });
      if (row.status === 'awaiting_payment') {
        const expired = await update({ status: 'expired', paymentStatus: 'expired', reservation: { ...row.reservation,state:'released' } },
          { $expr: overdue });
        if (expired) { await this.inventory(row,'release',actor,session); return expired; }
      }
      if (action === 'expire') return row;
      if (action === 'verified_payment') {
        if (!payment?.reference || payment.currency !== row.currency || payment.amountMinor !== row.totalMinor || row.paymentMethod !== 'online')
          throw conflict('Payment details mismatch.');
        if (row.paymentStatus === 'paid' && row.paymentReference === payment.reference) return row;
        if (row.status !== 'awaiting_payment') throw conflict('Order cannot accept payment.');
        const paid = await update({ status:'confirmed', paymentStatus:'paid', confirmedAt:now, paymentReference:payment.reference,
          reservation:{ state:'active', expiresAt:null } }, { $expr:{ $gt:['$reservation.expiresAt','$$NOW'] } });
        if (!paid) throw conflict('Payment arrived after the reservation deadline.');
        return paid;
      }
      if (action === 'cancel') {
        if (row.status === 'cancelled') return row;
        if (!['awaiting_payment','confirmed','processing'].includes(row.status)) throw conflict('Order cannot be cancelled.');
        await this.inventory(row,'release',actor,session);
        return (await update({ status:'cancelled', cancelledAt:now, paymentStatus:row.paymentStatus === 'paid' ? 'paid' : 'cancelled',
          reservation:{ ...row.reservation, state:'released' } }))!;
      }
      if (action === 'cash_collected') {
        if (row.paymentMethod !== 'cod' || row.status !== 'delivered') throw conflict('Cash can only be recorded for delivered COD orders.');
        if (row.paymentStatus === 'cash_collected') return row;
        return (await update({ paymentStatus:'cash_collected', cashCollectedAt:now }))!;
      }
      const from: Record<typeof action, Status> = { processing:'confirmed', shipped:'processing', delivered:'shipped' };
      if (row.status === action) return row;
      if (row.status !== from[action]) throw conflict('Invalid fulfilment transition.');
      if (action === 'shipped') {
        await this.inventory(row,'consume',actor,session);
        return (await update({ status:action, shippedAt:now, reservation:{ state:'consumed',expiresAt:null } }))!;
      }
      return (await update({ status:action, ...(action === 'delivered' && { deliveredAt:now }) }))!;
    });
    if (result.status === 'expired' && action !== 'expire') throw conflict('Reservation expired.');
    return result;
  }
}
