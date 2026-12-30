import { createHash, randomUUID } from 'node:crypto';
import { MongoServerError, ObjectId, type ClientSession, type Filter, type Sort } from 'mongodb';
import type { Connection } from 'mongoose';
import { ApiError } from '../auth/service.js';
import type { ProductRow } from '../catalog/models.js';
import { maxStock } from '../catalog/validation.js';
import { maxLines, maxQuantity } from '../cart/validation.js';
import { liveExternalRefunds, queueRefund, refundBlocksFulfilment, type Binding } from '../payments/records.js';
import { businessRange } from '../dates.js';
import { isPayable } from '../catalog/validation.js';
import { orderView, type Checkout, type Line, type Order, type Status } from './model.js';

type Cart = { _id: string; revision: number; lines: { productId: string; quantity: number; observedPriceMinor: number }[] };
type Action = 'cancel' | 'expire' | 'received' | 'processing' | 'dispatched' | 'shipped' | 'delivered' | 'verified_payment';
export type VerifiedPayment = { orderId: string; reference: string; currency: 'INR'; amountMinor: number };
type AdminQuery = { page:number; limit:number; q?:string; status?:Status; paymentStatus?:Order['paymentStatus']; from?:string; to?:string; sort:'date-desc'|'date-asc'|'total-desc'|'total-asc' };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const conflict = (message: string) => new ApiError(409, message);
const overdue = { $lte: ['$reservation.expiresAt', '$$NOW'] };
const primaryImage = (p: ProductRow) => p.images?.[0] ?? p.media?.[0]?.url ?? '';

export class Orders {
  constructor(private connection: Connection) {}
  private get db() { return this.connection.db!; }
  private get rows() { return this.db.collection<Order>('orders'); }
  private get products() { return this.db.collection<ProductRow>('products'); }
  private get carts() { return this.db.collection<Cart>('carts'); }
  private async history(orderId:string, action:string, actorId:string, actorRole:string, previous:string|null, next:string,
    session:ClientSession, reason?:string, paymentId?:string) {
    await this.db.collection('orderHistory').insertOne({ orderId, action, actorId, actorRole, previous, next,
      at:new Date(), ...(reason && {reason}), ...(paymentId && {paymentId}) }, {session});
  }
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
      { session, projection: { sku: 1, name: 1, stock: 1, priceMinor: 1, images: 1, media: 1 } }).toArray();
    const lookup = new Map(products.map(p => [p._id,p]));
    const items: Line[] = [], issues: { productId: string; reason: string }[] = [], changedPrices: string[] = [];
    for (const { productId, quantity, observedPriceMinor } of lines) {
      const p = lookup.get(productId);
      // A price of zero or below can never be paid, so it is treated as not for sale.
      if (!p || !isPayable(p.priceMinor)) { issues.push({ productId, reason: 'unavailable' }); continue; }
      if (p.stock < quantity) issues.push({ productId, reason: 'insufficient_stock' });
      if (observedPriceMinor !== p.priceMinor) changedPrices.push(productId);
      items.push({ productId, sku: p.sku, name: p.name, quantity, unitPriceMinor: p.priceMinor, lineTotalMinor: p.priceMinor * quantity });
    }
    const subtotalMinor = items.reduce((sum, item) => sum + item.lineTotalMinor, 0);
    const revision = cart?.revision ?? 0;
    // Kept out of items so that changing a picture does not invalidate a reviewed quote.
    const images = new Map(products.map(p => [p._id, primaryImage(p)]));
    return { revision, images, items, issues, changedPrices, subtotalMinor, totalMinor: subtotalMinor, currency: 'INR' as const,
      canCheckout: !!items.length && !issues.length && Number.isSafeInteger(subtotalMinor), quoteFingerprint: hash([owner,revision,items,issues,subtotalMinor]) };
  }

  preview(owner: string) {
    return this.transaction(async session => { const { revision, images, ...view } = await this.quote(owner,session); return view; });
  }

  private async inventory(order: Order, movement: 'reserve' | 'release' | 'consume' | 'return', actorId: string,
    actorRole: 'customer' | 'admin' | 'system' | 'payment-provider', reason: string, session: ClientSession) {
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
      const product = await this.products.findOne({ _id: item.productId }, { session, projection: { stock: 1, reserved: 1 } });
      if (!product) throw new Error('Inventory product disappeared');
      const reserved = product.reserved ?? 0;
      await this.db.collection<{_id: string; [k: string]: unknown}>('catalogAudit').insertOne({
        _id: [order._id,movement,item.productId].join(':'), actorId, action: 'order.' + movement, target: item.productId,
        actorRole, reason, sku: item.sku, orderId: order._id, delta, reservedDelta, at: new Date(),
        previousAvailable: product.stock - delta, newAvailable: product.stock,
        previousReserved: reserved - reservedDelta, newReserved: reserved,
      }, { session });
    }
  }

  async hasRequest(customerId: string, checkoutRequestId: string) {
    return !!await this.rows.findOne({ customerId, checkoutRequestId }, { projection: { _id: 1 } });
  }

  async checkout(owner: string, input: Checkout, actorRole: 'customer' | 'admin' = 'customer', networkTag?: string) {
    if (input.paymentMethod !== 'online') throw new ApiError(400,'Online payment is the only checkout method.');
    const key = { customerId: owner, checkoutRequestId: input.checkoutRequestId };
    const fingerprint = hash([input.quoteFingerprint,'online',input.shippingAddress]);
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
        const now = new Date();
        const order: Order = { _id: id, ...key, requestFingerprint: fingerprint, cartRevision: quote.revision,
          paymentMethod: 'online', shippingAddress: input.shippingAddress, paymentStatus: 'pending',
          status: 'awaiting_payment', reservation: { state: 'active', expiresAt: new Date(+now + 900000) },
          items: quote.items.map(item => ({ ...item, imageUrl: quote.images.get(item.productId) ?? '' })), currency: 'INR', subtotalMinor: quote.subtotalMinor, totalMinor: quote.totalMinor,
          createdAt: now, updatedAt: now, ...(networkTag && { networkTag }) };
        await this.rows.insertOne(order,{ session });
        await this.history(id,'created',owner,actorRole,null,'awaiting_payment',session);
        await this.inventory(order,'reserve',owner,actorRole,'checkout',session);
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
    return (await this.views([await this.current(row)]))[0];
  }
  // Orders placed before image snapshots borrow the current product image, for display only.
  // One query per page of orders; the stored order is never rewritten.
  private async views(rows: Order[]) {
    const missing = [...new Set(rows.flatMap(row => row.items.filter(item => item.imageUrl === undefined).map(item => item.productId)))];
    const images = new Map(missing.length ? (await this.products.find({ _id: { $in: missing } },
      { projection: { images: 1, media: 1 }, maxTimeMS: 3000 }).toArray()).map(p => [p._id, primaryImage(p)]) : []);
    return rows.map(row => orderView({ ...row, items: row.items.map(item =>
      item.imageUrl === undefined ? { ...item, imageUrl: images.get(item.productId) } : item) }));
  }
  async list(page: number, limit: number, customerId?: string) {
    const filter = customerId ? { customerId } : {};
    const rows = await this.rows.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page-1)*limit).limit(limit).toArray();
    const current = [];
    for (const row of rows) current.push(await this.current(row));
    return { orders: await this.views(current), page, limit, total: await this.rows.countDocuments(filter) };
  }
  async adminList(query:AdminQuery) {
    const filter:Filter<Order> = {};
    if (query.status) filter.status=query.status;
    if (query.paymentStatus) filter.paymentStatus=query.paymentStatus;
    const created=businessRange(query.from,query.to);
    if (created) filter.createdAt=created;
    if (query.q) {
      const pattern=new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i');
      const users=await this.db.collection('users').find({email:pattern},{projection:{_id:1},maxTimeMS:3000}).limit(501).toArray();
      if (users.length>500) throw new ApiError(400,'Search is too broad. Enter a more specific email or name.');
      filter.$or=[{_id:pattern},{'shippingAddress.fullName':pattern},{customerId:{$in:users.map(user=>String(user._id))}}];
    }
    const sorts:Record<AdminQuery['sort'],Sort>={'date-desc':{createdAt:-1,_id:-1},'date-asc':{createdAt:1,_id:1},
      'total-desc':{totalMinor:-1,_id:-1},'total-asc':{totalMinor:1,_id:1}};
    const [rows,total]=await Promise.all([this.rows.find(filter,{maxTimeMS:3000}).sort(sorts[query.sort]).skip((query.page-1)*query.limit).limit(query.limit).toArray(),
      this.rows.countDocuments(filter,{maxTimeMS:3000})]);
    const ids=rows.map(row=>row.customerId).filter(id=>ObjectId.isValid(id)).map(id=>new ObjectId(id));
    const users=await this.db.collection('users').find({_id:{$in:ids}},{projection:{email:1},maxTimeMS:3000}).toArray();
    const emails=new Map(users.map(user=>[String(user._id),user.email as string]));
    const views=await this.views(rows);
    return {orders:rows.map((row,index)=>({...views[index],customerId:row.customerId,customerEmail:emails.get(row.customerId) ?? null})),page:query.page,limit:query.limit,total};
  }
  async adminDetails(id:string) {
    const row=await this.rows.findOne({_id:id});
    if (!row) throw new ApiError(404,'Order not found');
    const user=ObjectId.isValid(row.customerId) ? await this.db.collection('users').findOne({_id:new ObjectId(row.customerId)},{projection:{email:1}}) : null;
    const {history}=await this.adminHistory(id,1,20);
    return {customer:{id:row.customerId,email:user?.email ?? null},history};
  }
  async adminHistory(id:string,page:number,limit:number) {
    if (!await this.rows.findOne({_id:id},{projection:{_id:1}})) throw new ApiError(404,'Order not found');
    const filter={orderId:id};
    const [history,total]=await Promise.all([this.db.collection('orderHistory').find(filter,{projection:{_id:0,mail:0},maxTimeMS:3000})
      .sort({at:-1,_id:-1}).skip((page-1)*limit).limit(limit).toArray(),this.db.collection('orderHistory').countDocuments(filter,{maxTimeMS:3000})]);
    return {history,total,page,limit};
  }
  async cancel(id: string, owner: string, actorRole: 'customer' | 'admin' = 'customer') {
    return orderView(await this.transition(id,'cancel',owner,owner,undefined,actorRole));
  }
  async fulfil(id: string, action: 'received' | 'processing' | 'dispatched' | 'shipped' | 'delivered', admin: string) {
    return orderView(await this.transition(id,action,admin));
  }
  async adminCancel(id:string, admin:string, reason:string) {
    return orderView(await this.transition(id,'cancel',admin,undefined,undefined,'admin',reason));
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
      if (!['dispatched','shipped','delivered'].includes(row.status)) throw conflict('Only dispatched orders may be received back.');
      await this.inventory(row,'return',admin,'admin',reason,session);
      await queueRefund(this.db,row,session,admin,'admin');
      const now = new Date();
      const returned = await this.rows.findOneAndUpdate({ _id:id,status:row.status },{ $set:{
        status:'returned', returnReason:reason, returnedAt:now, updatedAt:now,
        paymentStatus:row.paymentStatus === 'pending' ? 'cancelled' : row.paymentStatus,
      } },{ session,returnDocument:'after' });
      await this.history(id,'returned',admin,'admin',row.status,'returned',session,reason,row.paymentReference);
      return orderView(returned!);
    });
  }

  private async transition(id: string, action: Action, actor: string, customerId?: string, payment?: VerifiedPayment,
    customerRole: 'customer' | 'admin' = 'customer', reason?:string) {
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
        if (expired) { const role=action === 'expire' ? 'system' : action === 'verified_payment' ? 'payment-provider' : customerId ? customerRole : 'admin';
          await this.inventory(row,'release',actor,role,'expiry',session); await this.history(id,'expired',actor,role,row.status,'expired',session,'expiry'); return expired; }
      }
      if (action === 'expire') return row;
      if (action === 'verified_payment') {
        if (!payment?.reference || payment.currency !== row.currency || payment.amountMinor !== row.totalMinor || row.paymentMethod !== 'online')
          throw conflict('Payment details mismatch.');
        if (row.paymentStatus === 'paid' && row.paymentReference === payment.reference) return row;
        if (row.status !== 'awaiting_payment' || row.reservation.state !== 'active') throw conflict('Order cannot accept payment.');
        const paid = await update({ status:'confirmed', paymentStatus:'paid', confirmedAt:now, paymentReference:payment.reference,
          reservation:{ state:'consumed', expiresAt:null } }, { $expr:{ $gt:['$reservation.expiresAt','$$NOW'] } });
        if (!paid) throw conflict('Payment arrived after the reservation deadline.');
        await this.inventory(row,'consume',actor,'payment-provider','payment captured',session);
        await this.history(id,'verified_payment',actor,'payment-provider',row.status,'confirmed',session,undefined,payment.reference);
        return paid;
      }
      if (action === 'cancel') {
        if (row.status === 'cancelled') return row;
        if (!['awaiting_payment','received','confirmed','processing'].includes(row.status)) throw conflict('Order cannot be cancelled.');
        if (row.status === 'awaiting_payment') {
          // Once checkout details reach the browser, money can be captured at any moment until the hold expires.
          const binding = await this.db.collection<Binding>('razorpayOrders').findOne({_id:id},{session});
          if (binding && (!binding.launchId || binding.issuedAt))
            throw conflict('Payment may still be in progress. Check the order after the reservation expires.');
          const activeAttempt = await this.db.collection<{_id:string;shopOrderId:string;providerStatus:string;status:string}>('razorpayPayments').findOne({shopOrderId:id,$or:[{providerStatus:{$in:['authorized','captured']}},{status:'processing'}]},{session});
          if (activeAttempt)
            throw conflict('Payment may still be in progress. Check the order after the reservation expires.');
        }
        if (customerRole === 'admin' && !customerId && row.paymentStatus === 'paid') {
          const binding=await this.db.collection<{_id:string}>('razorpayOrders').findOne({_id:id},{session});
          const attempt=row.paymentReference && await this.db.collection<{_id:string;shopOrderId:string;providerStatus:string}>('razorpayPayments')
            .findOne({_id:row.paymentReference,shopOrderId:id,providerStatus:'captured'},{session});
          const refund=await this.db.collection<{_id:string;paymentId:string;amount:number}>('razorpayRefunds').findOne({_id:id},{session});
          if (row.paymentMethod !== 'online' || !row.paymentReference || !binding || !attempt ||
            (refund && (refund.paymentId!==row.paymentReference || refund.amount!==row.totalMinor)))
            throw conflict('Paid order requires manual refund reconciliation.');
        }
        await this.inventory(row,row.reservation.state === 'consumed' ? 'return' : 'release',actor,customerRole,'cancellation',session);
        await queueRefund(this.db,row,session,actor,customerRole);
        const existingCart = await this.carts.findOne({ _id: row.customerId }, { session });
        const restoredLines = [...(existingCart?.lines ?? [])];
        for (const item of row.items) {
          const idx = restoredLines.findIndex(line => line.productId === item.productId);
          if (idx >= 0) {
            restoredLines[idx] = { ...restoredLines[idx], quantity: Math.min(maxQuantity, restoredLines[idx].quantity + item.quantity) };
          } else if (restoredLines.length < maxLines) {
            restoredLines.push({ productId: item.productId, quantity: Math.min(maxQuantity, item.quantity), observedPriceMinor: item.unitPriceMinor });
          }
        }
        if (existingCart) {
          await this.carts.updateOne({ _id: row.customerId, revision: existingCart.revision }, { $set: { lines: restoredLines }, $inc: { revision: 1 }, $currentDate: { updatedAt: true } }, { session });
        } else if (restoredLines.length) {
          await this.db.collection<{ _id: string; revision: number; lines: Cart['lines']; createdAt: Date; updatedAt: Date }>('carts').insertOne({ _id: row.customerId, revision: 1, lines: restoredLines, createdAt: now, updatedAt: now }, { session });
        }
        const cancelled=(await update({ status:'cancelled', cancelledAt:now, paymentStatus:row.paymentStatus === 'paid' ? 'paid' : 'cancelled',
          reservation:{ ...row.reservation, state:'released' } }))!;
        await this.history(id,'cancelled',actor,customerRole,row.status,'cancelled',session,reason,row.paymentReference);
        return cancelled;
      }
      const from: Record<'received' | 'processing' | 'dispatched' | 'shipped' | 'delivered', Status[]> = { received:['confirmed'], processing:['received','confirmed'], dispatched:['received','confirmed','processing'], shipped:['processing','dispatched'], delivered:['dispatched','shipped'] };
      if (row.status === action) return row;
      if (!from[action].includes(row.status)) throw conflict('Invalid fulfilment transition.');
      if (!['paid','cash_collected'].includes(row.paymentStatus)) throw conflict('Order is not paid.');
      // Delivery only records what already happened. Every earlier step stops for a refunded order.
      if (action !== 'delivered' && refundBlocksFulfilment(await liveExternalRefunds(this.db,id,session),row.totalMinor))
        throw conflict('A refund was issued in Razorpay. Review it under Payment exceptions before fulfilling.');
      if (action === 'dispatched' || action === 'shipped') {
        if (row.reservation.state === 'active') await this.inventory(row,'consume',actor,'admin',action === 'dispatched' ? 'dispatch' : 'shipment',session);
        const shipped=(await update({ status:action, ...(action === 'dispatched' ? { dispatchedAt:now } : { shippedAt:now }), reservation:{ state:'consumed',expiresAt:null } }))!;
        await this.history(id,action,actor,'admin',row.status,action,session); return shipped;
      }
      const changed=(await update({ status:action, ...(action === 'received' && {receivedAt:now}), ...(action === 'processing' && {processingAt:now}), ...(action === 'delivered' && { deliveredAt:now }) }))!;
      await this.history(id,action,actor,'admin',row.status,action,session); return changed;
    });
    if (result.status === 'expired' && action !== 'expire') throw conflict('Reservation expired.');
    return result;
  }
}
