import type { Connection } from 'mongoose';
import type { Order } from './model.js';
import { Orders } from './service.js';

export class ExpiryWorker {
  private cursor?: { date: Date; id: string };
  private orders: Orders;
  constructor(private connection: Connection) { this.orders = new Orders(connection); }
  async sweep() {
    const after = this.cursor;
    const rows = await this.connection.db!.collection<Order>('orders').find({
      status:'awaiting_payment', 'reservation.expiresAt':{ $lte:new Date() },
      ...(after && { $or:[{ 'reservation.expiresAt':{ $gt:after.date } },
        { 'reservation.expiresAt':after.date, _id:{ $gt:after.id } }] }),
    }, { projection:{ _id:1,'reservation.expiresAt':1 } }).sort({ 'reservation.expiresAt':1,_id:1 }).limit(50).toArray();
    let failures = 0;
    for (const row of rows) {
      try { await this.orders.expire(row._id); }
      catch { failures++; console.error({ event:'order_expiry_failed',orderId:row._id }); }
    }
    const last = rows.at(-1);
    this.cursor = rows.length === 50 && last ? { date:last.reservation.expiresAt!,id:last._id } : undefined;
    return { scanned:rows.length, failures };
  }
}
export function startExpiryWorker(connection: Connection) {
  const worker = new ExpiryWorker(connection);
  return startSweep(() => worker.sweep(),'order_expiry_scan_failed');
}
export function startSweep(sweep:()=>Promise<unknown>, failureEvent:string) {
  let stopped = false, timer: NodeJS.Timeout | undefined;
  async function tick() {
    try { await sweep(); }
    catch { console.error({ event:failureEvent }); }
    if (!stopped) { timer = setTimeout(() => { running = tick(); },30000); timer.unref(); }
  }
  let running = tick();
  return async () => { stopped = true; clearTimeout(timer); await running; };
}
