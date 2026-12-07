import { createHash, randomUUID } from 'node:crypto';
import { MongoServerError, type Db } from 'mongodb';
import { ApiError } from '../auth/service.js';
import type { Orders } from '../orders/service.js';
import type { createRazorpayService, PaymentEvent, RefundEvent } from './razorpay.js';
import type { Attempt, Binding, Refund } from './records.js';
import { customerPaymentSummary, validateRefundEligibility } from './records.js';
import type { Order } from '../orders/model.js';

type Gateway = NonNullable<ReturnType<typeof createRazorpayService>>;
type Event = PaymentEvent | RefundEvent;
type Receipt = { _id:string; digest:string; event:Event; status:'pending'|'done'|'retry'; createdAt:Date; updatedAt:Date; tries:number };
const duplicate = (e:unknown) => e instanceof MongoServerError && e.code === 11000;
const retry = () => new ApiError(503,'Payment is being reconciled. Refresh the order and retry.');
export class Payments {
  private bindings;
  private attempts;
  private receipts;
  private refunds;
  constructor(private db:Db, private orders:Orders, private gateway:Gateway, private key:string) {
    this.bindings = db.collection<Binding>('razorpayOrders');
    this.attempts = db.collection<Attempt>('razorpayPayments');
    this.receipts = db.collection<Receipt>('razorpayEvents');
    this.refunds = db.collection<Refund>('razorpayRefunds');
  }
  async start(id:string, owner:string) {
    const order = await this.orders.detail(id,owner);
    if (order.status !== 'awaiting_payment' || order.totalMinor < 1) throw new ApiError(409,'Order is not payable');
    const now = new Date();
    let row = await this.bindings.findOne({_id:id,customerId:owner});
    let acquired = false, recover = false;
    if (!row) {
      const fresh:Binding = {_id:id,customerId:owner,provider:'razorpay-test',amountMinor:order.totalMinor,currency:'INR',
        createdAt:now,updatedAt:now,leaseUntil:new Date(+now+30000),nextPaymentCheck:new Date(+now+30000)};
      try { await this.bindings.insertOne(fresh); row=fresh; acquired=true; }
      catch(e) { if (!duplicate(e)) throw e; row=await this.bindings.findOne({_id:id,customerId:owner}); }
    }
    if (!row) throw retry();
    let providerOrderId = row.providerOrderId;
    if (!providerOrderId) {
      if (!acquired) {
        const claim = await this.bindings.updateOne({_id:id,providerOrderId:{$exists:false},leaseUntil:{$lte:now}},
          {$set:{leaseUntil:new Date(+now+30000),updatedAt:now}});
        if (!claim.modifiedCount) throw retry();
        recover = true;
      }
      try {
        const existing = recover ? await this.gateway.recoverOrder(id,row.amountMinor) : null;
        if(recover && !existing) throw retry(); // Absence after a timeout is not proof that creation failed.
        providerOrderId = existing ?? (await this.gateway.createProviderOrder(id,owner)).providerOrderId;
        await this.bindings.updateOne({_id:id,providerOrderId:{$exists:false}},{$set:{providerOrderId,updatedAt:new Date()}});
        const stored = await this.bindings.findOne({_id:id});
        if (stored?.providerOrderId !== providerOrderId) throw retry();
      } catch { throw retry(); }
    }
    if ((await this.orders.detail(id,owner)).status !== 'awaiting_payment') throw new ApiError(409,'Order is no longer payable');
    await this.bindings.updateOne({_id:id,nextPaymentCheck:{$exists:false}},{$set:{nextPaymentCheck:new Date(Date.now()+30000)}});
    return {key:this.key,order_id:providerOrderId,amount:row.amountMinor,currency:row.currency};
  }
  async verify(id:string,owner:string,input:{razorpay_order_id:string;razorpay_payment_id:string;razorpay_signature:string}) {
    const row = await this.bindings.findOne({_id:id,customerId:owner});
    if (!row?.providerOrderId) throw new ApiError(404,'Payment order not found');
    if (input.razorpay_order_id !== row.providerOrderId ||
        !this.gateway.verifyCheckoutSignature(row.providerOrderId,input.razorpay_payment_id,input.razorpay_signature))
      throw new ApiError(400,'Invalid payment signature');
    let p;
    try { p = await this.gateway.fetchPayment(input.razorpay_payment_id); } catch { throw retry(); }
    if (p.id !== input.razorpay_payment_id || p.order_id !== row.providerOrderId || p.amount !== row.amountMinor || p.currency !== row.currency)
      throw new ApiError(409,'Provider payment details mismatch');
    if (p.status === 'refunded') return; // Refunds are reconciled by their own records.
    await this.observe(row,p.id,p.status,p.error_code ?? undefined);
  }
  private async observe(row:Binding,id:string,status:Attempt['providerStatus'],code?:string) {
    const now = new Date();
    const fresh:Attempt = {_id:id,internalPaymentId:randomUUID(),shopOrderId:row._id,providerOrderId:row.providerOrderId!,amountMinor:row.amountMinor,
      currency:'INR',providerStatus:status,status:status === 'failed' ? 'failed':'processing',createdAt:now,updatedAt:now};
    if (code && /^[A-Z0-9_]{1,64}$/.test(code)) fresh.failureCode=code;
    try { await this.attempts.insertOne(fresh); } catch(e) { if (!duplicate(e)) throw e; }
    const prior = await this.attempts.findOne({_id:id});
    if (!prior || prior.shopOrderId !== row._id || prior.providerOrderId!==row.providerOrderId ||
        prior.amountMinor!==row.amountMinor || prior.currency!==row.currency) throw new ApiError(409,'Payment reference conflict');
    if (status === 'captured') {
      await this.attempts.updateOne({_id:id,status:{$in:['failed','processing']}},{$set:{providerStatus:status,status:'processing',updatedAt:now}});
      await this.settle({...fresh,providerStatus:'captured'});
    } else if (status === 'failed') {
      await this.attempts.updateOne({_id:id,providerStatus:{$ne:'captured'}},{$set:{status:'failed',providerStatus:status,
        ...(fresh.failureCode && {failureCode:fresh.failureCode}),updatedAt:now}});
    }
  }
  private async settle(p:Attempt) {
    let status:'paid'|'reconciliation'='paid';
    try { await this.orders.acceptVerifiedPayment({orderId:p.shopOrderId,reference:p._id,amountMinor:p.amountMinor,currency:p.currency}); }
    catch(e) {
      if (!(e instanceof ApiError && e.status === 409)) throw e;
      status='reconciliation';
    }
    const now=new Date();
    await this.attempts.updateOne({_id:p._id,status:'processing'},{$set:{status,verifiedAt:now,updatedAt:now}});
  }
  async webhook(raw:Buffer,signature:string,id:string) {
    if (!this.gateway.verifyWebhookSignature(raw,signature)) throw new ApiError(400,'Invalid webhook signature');
    const digest=createHash('sha256').update(raw).digest('hex');
    let entered=false;
    try {
      await this.gateway.receiveWebhook(raw,signature,id,{recordOnce:async event=>{
        entered=true;
        const now=new Date();
        try { await this.receipts.insertOne({_id:id,event,digest,status:'pending',tries:0,createdAt:now,updatedAt:now}); }
        catch(e) { if (!duplicate(e)) throw e; }
        const receipt=await this.receipts.findOne({_id:id});
        if (!receipt || receipt.digest!==digest) throw new ApiError(409,'Conflicting webhook receipt');
        if (receipt.status==='done') return 'duplicate';
        await this.process(receipt);
        return 'recorded';
      }});
    } catch(e) {
      if (!entered) throw new ApiError(400,'Invalid webhook event');
      throw e;
    }
  }
  private async process(receipt:Receipt) {
    const event=receipt.event;
    try {
      if ('refundId' in event) {
        let job=await this.refunds.findOne({paymentId:event.providerPaymentId});
        if (!job) {
          // A staff-initiated full refund can resolve a late-capture exception in the Dashboard.
          const attempt=await this.attempts.findOne({_id:event.providerPaymentId,status:'reconciliation',
            providerStatus:'captured',amountMinor:event.amountMinor});
          if (attempt) {
            const now=new Date();
            await this.db.client.withSession(session=>session.withTransaction(async()=>{
              const result=await this.refunds.updateOne({_id:attempt.shopOrderId},{$setOnInsert:{paymentId:attempt._id,
                amount:event.amountMinor,status:'pending',providerRefundId:event.refundId,createdAt:now,updatedAt:now,nextAttempt:now}},
                {upsert:true,session});
              if (result.upsertedCount) await this.db.collection('orderHistory').insertOne({orderId:attempt.shopOrderId,
                action:'refund_pending',actorId:'razorpay',actorRole:'payment-provider',previous:null,next:'pending',
                paymentId:attempt._id,refundId:event.refundId,at:now},{session});
            },{readPreference:'primary',readConcern:{level:'snapshot'},writeConcern:{w:'majority',journal:true}}));
            job=await this.refunds.findOne({paymentId:attempt._id});
          }
        }
        if (!job) throw retry();
        await this.applyRefund(job,event.refundId,event.providerPaymentId,event.amountMinor,event.status);
      } else {
        let row=await this.bindings.findOne({providerOrderId:event.providerOrderId});
        if (!row) {
          const remote=await this.gateway.fetchOrder(event.providerOrderId);
          if (remote.id!==event.providerOrderId || remote.amount!==event.amountMinor) throw retry();
          row=await this.bindings.findOneAndUpdate({_id:remote.receipt,amountMinor:remote.amount,
            $or:[{providerOrderId:{$exists:false}},{providerOrderId:remote.id}]},
            {$set:{providerOrderId:remote.id,updatedAt:new Date()}},{returnDocument:'after'});
        }
        if (!row || row.amountMinor!==event.amountMinor || row.currency!==event.currency) throw retry();
        await this.observe(row,event.providerPaymentId,event.status,event.failureCode);
      }
      await this.receipts.updateOne({_id:receipt._id},{$set:{status:'done',updatedAt:new Date()},$inc:{tries:1}});
    } catch(e) {
      await this.receipts.updateOne({_id:receipt._id,status:{$ne:'done'}},{$set:{status:'retry',updatedAt:new Date()},$inc:{tries:1}});
      throw e;
    }
  }
  private async applyRefund(job:Refund,id:string,paymentId:string,amount:number,status:'pending'|'processed'|'failed') {
    if (job.paymentId!==paymentId || job.amount!==amount || (job.providerRefundId && job.providerRefundId!==id))
      throw new ApiError(409,'Refund requires reconciliation');
    await this.db.client.withSession(session=>session.withTransaction(async()=>{
      const current=await this.refunds.findOne({_id:job._id},{session});
      if (!current || (current.providerRefundId && current.providerRefundId!==id)) throw new ApiError(409,'Refund requires reconciliation');
      const now=new Date();
      const result=await this.refunds.updateOne({_id:job._id,$or:[{providerRefundId:id},{providerRefundId:{$exists:false}}],
        status:{$in:status==='processed'?['requested','pending','failed']:['requested','pending']}},
        {$set:{status,providerRefundId:id,updatedAt:now,nextAttempt:new Date(+now+60000)}},{session});
      if (result.matchedCount && current.status!==status) await this.db.collection('orderHistory').insertOne({orderId:job._id,
        action:'refund_'+status,actorId:'razorpay',actorRole:'payment-provider',previous:current.status,next:status,
        paymentId,refundId:id,at:now},{session});
    },{readPreference:'primary',readConcern:{level:'snapshot'},writeConcern:{w:'majority',journal:true}}));
  }
  async sweep() {
    const now=new Date();
    const unbound=await this.bindings.find({providerOrderId:{$exists:false},nextPaymentCheck:{$lte:now},leaseUntil:{$lte:now}}).sort({nextPaymentCheck:1,_id:1}).limit(10).toArray();
    for(const binding of unbound) {
      const lease=new Date(Date.now()+60000);
      const claim=await this.bindings.updateOne({_id:binding._id,providerOrderId:{$exists:false},nextPaymentCheck:binding.nextPaymentCheck,leaseUntil:{$lte:now}},{$set:{nextPaymentCheck:lease,lastPaymentCheck:now,leaseUntil:lease},$inc:{paymentCheckCount:1}});
      if(!claim.modifiedCount)continue;
      try {
        const providerOrderId=await this.gateway.recoverOrder(binding._id,binding.amountMinor);
        await this.bindings.updateOne({_id:binding._id,providerOrderId:{$exists:false},nextPaymentCheck:lease},{$set:{...(providerOrderId&&{providerOrderId}),paymentCheckOutcome:providerOrderId?'checked':'unresolved',nextPaymentCheck:new Date(Date.now()+60000)}});
      } catch {await this.bindings.updateOne({_id:binding._id,providerOrderId:{$exists:false},nextPaymentCheck:lease},{$set:{paymentCheckOutcome:'error',nextPaymentCheck:new Date(Date.now()+300000)}});}
    }
    const bindings=await this.bindings.find({providerOrderId:{$exists:true},nextPaymentCheck:{$lte:now}}).sort({nextPaymentCheck:1,_id:1}).limit(20).toArray();
    for(const binding of bindings) {
      const lease=new Date(Date.now()+60000);
      const claim=await this.bindings.updateOne({_id:binding._id,nextPaymentCheck:binding.nextPaymentCheck},{$set:{nextPaymentCheck:lease,lastPaymentCheck:now},$inc:{paymentCheckCount:1}});
      if(!claim.modifiedCount)continue;
      let outcome:'checked'|'unresolved'|'error'|'mismatch'='unresolved';
      try {
        const observed=await this.gateway.fetchOrderPayments(binding.providerOrderId!);
        if(observed.some(p=>p.amount!==binding.amountMinor || p.currency!==binding.currency || p.order_id!==binding.providerOrderId)) outcome='mismatch';
        else {
          for(const p of observed) if(p.status==='captured'||p.status==='authorized'||p.status==='failed')
            await this.observe(binding,p.id,p.status,p.error_code??undefined);
          outcome=observed.some(p=>p.status==='refunded')?'mismatch':observed.length?'checked':'unresolved';
        }
      } catch {outcome='error';}
      const minutes=Math.min(360,Math.max(1,2**Math.min(binding.paymentCheckCount??0,8)));
      await this.bindings.updateOne({_id:binding._id,nextPaymentCheck:lease},{$set:{paymentCheckOutcome:outcome,nextPaymentCheck:new Date(Date.now()+minutes*60000)}});
    }
    const jobs=await this.refunds.find({status:{$in:['requested','pending']},nextAttempt:{$lte:now}}).sort({nextAttempt:1}).limit(20).toArray();
    for (const job of jobs) {
      const claim=await this.refunds.updateOne({_id:job._id,nextAttempt:job.nextAttempt,status:job.status},
        {$set:{nextAttempt:new Date(+now+60000)},$inc:{sendAttempts:1}});
      if (!claim.modifiedCount) continue;
      try {
        const order=await this.db.collection<Order>('orders').findOne({_id:job._id});
        if(!order) throw new ApiError(409,'Refund requires payment reconciliation');
        if(!job.providerRefundId && !['cancelled','returned'].includes(order.status)) throw new ApiError(409,'Refund requires payment reconciliation');
        const attempt=await validateRefundEligibility(this.db,order,job.paymentId,job.amount);
        if(order.paymentReference!==job.paymentId && !(job.providerRefundId && attempt.status==='reconciliation' && ['expired','cancelled'].includes(order.status)))
          throw new ApiError(409,'Refund requires payment reconciliation');
        const r=job.providerRefundId ? await this.gateway.fetchRefund(job.providerRefundId) :
          await this.gateway.refund(job._id,job.paymentId,job.amount);
        await this.applyRefund(job,r.id,r.payment_id,r.amount, job.providerRefundId ? r.status : 'pending');
      } catch {
        await this.refunds.updateOne({_id:job._id,status:{$in:['requested','pending']}},{$set:{lastFailureAt:new Date()}});
        console.warn('Razorpay refund reconciliation deferred');
      }
    }
    for (const p of await this.attempts.find({status:'processing',providerStatus:'captured'}).sort({updatedAt:1}).limit(20).toArray())
      await this.settle(p);
    const waiting = await this.attempts.find({providerStatus:'authorized',status:'processing',
      updatedAt:{$lt:new Date(+now-30000)}}).sort({updatedAt:1}).limit(20).toArray();
    for (const attempt of waiting) {
      await this.attempts.updateOne({_id:attempt._id,providerStatus:'authorized'},{$set:{updatedAt:now}});
      try {
        const p=await this.gateway.fetchPayment(attempt._id);
        const row=await this.bindings.findOne({_id:attempt.shopOrderId,providerOrderId:p.order_id});
        if (p.id===attempt._id && row && p.amount===row.amountMinor && p.currency===row.currency && p.status!=='refunded')
          await this.observe(row,p.id,p.status,p.error_code??undefined);
      } catch { console.warn('Razorpay payment lookup deferred'); }
    }
    for (const event of await this.receipts.find({status:{$ne:'done'}}).sort({updatedAt:1}).limit(20).toArray()) {
      try { await this.process(event); } catch { console.warn('Razorpay event reconciliation deferred'); }
    }
  }
  async summary(id:string,admin:boolean) {
    if (!admin) return customerPaymentSummary(this.db,id,true);
    const [binding,attempts,refund]=await Promise.all([this.bindings.findOne({_id:id}),
      this.attempts.find({shopOrderId:id}).sort({updatedAt:-1}).limit(20).toArray(),this.refunds.findOne({_id:id})]);
    const capture=attempts.find(p=>p.providerStatus==='captured');
    const status=(capture ?? attempts[0])?.status ?? 'pending';
    return {provider:'razorpay-test',binding,attempts,refund,status,refundStatus:refund?.status};
  }
}
