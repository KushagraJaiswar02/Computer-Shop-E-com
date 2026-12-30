import { ObjectId, type Db, type Document } from 'mongodb';
import { ApiError } from '../auth/service.js';
import { businessRange } from '../dates.js';

type ListQuery = { page:number; limit:number; q?:string; status?:string; from?:string; to?:string; sort:'date-desc'|'date-asc'|'amount-desc'|'amount-asc' };
const safePattern = (value:string) => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i');
const dates = (query:ListQuery) => businessRange(query.from,query.to)!;
const pages = (query:ListQuery) => [{ $skip:(query.page-1)*query.limit }, { $limit:query.limit }];
const lookupOrder:Document[] = [
  {$lookup:{from:'orders',localField:'shopOrderId',foreignField:'_id',as:'order'}},
  {$set:{order:{$first:'$order'}}},
  {$lookup:{from:'users',let:{customer:{$convert:{input:{$ifNull:['$order.customerId','$customerId']},to:'objectId',onError:null,onNull:null}}},
    pipeline:[{$match:{$expr:{$eq:['$_id','$$customer']}}},{$project:{email:1}}],as:'customer'}},
  {$set:{customer:{$first:'$customer'}}},
];
const orderFields = { id:'$order._id',status:'$order.status',paymentStatus:'$order.paymentStatus',
  customerName:'$order.shippingAddress.fullName',customerId:{$ifNull:['$order.customerId','$customerId']},customerEmail:'$customer.email' };
const bindingFields = { orderId:'$_id',provider:'$provider',providerOrderId:'$providerOrderId',amountMinor:'$amountMinor',currency:'$currency',
  createdAt:'$createdAt',updatedAt:'$updatedAt' };
const attemptFields = {id:'$attempt._id',internalPaymentId:'$attempt.internalPaymentId',status:'$attempt.status',
  providerStatus:'$attempt.providerStatus',amountMinor:'$attempt.amountMinor',currency:'$attempt.currency',
  createdAt:'$attempt.createdAt',updatedAt:'$attempt.updatedAt',verifiedAt:'$attempt.verifiedAt',failureCode:'$attempt.failureCode'};
const refundFields = {orderId:'$refund._id',paymentId:'$refund.paymentId',amount:'$refund.amount',status:'$refund.status',
  providerRefundId:'$refund.providerRefundId',createdAt:'$refund.createdAt',updatedAt:'$refund.updatedAt',lastFailureAt:'$refund.lastFailureAt'};
const retryFields = {sendAttempts:1,nextAttempt:1,lastError:1,needsAttentionAt:1,stoppedAt:1};

/** Administrative reads only. This service never contacts the payment provider. */
export class AdminPaymentReads {
  constructor(private readonly db:Db) {}
  async payments(query:ListQuery) {
    const pipeline:Document[] = [
      {$lookup:{from:'razorpayPayments',localField:'_id',foreignField:'shopOrderId',as:'attempt'}},
      {$unwind:{path:'$attempt',preserveNullAndEmptyArrays:true}},
      {$set:{shopOrderId:'$_id',sortDate:{$ifNull:['$attempt.createdAt','$createdAt']},sortAmount:{$ifNull:['$attempt.amountMinor','$amountMinor']},paymentState:{$ifNull:['$attempt.status','pending']}}},
    ];
    const match:Document={};
    if(query.q) {const pattern=safePattern(query.q);match.$or=[{_id:pattern},{providerOrderId:pattern},{'attempt._id':pattern},{'attempt.internalPaymentId':pattern}];}
    if(query.status)match.paymentState=query.status;
    if(query.from || query.to)match.sortDate=dates(query);
    pipeline.push({$match:match});
    const sort:Document=query.sort==='date-asc'?{sortDate:1,_id:1,'attempt._id':1}:query.sort==='amount-asc'?{sortAmount:1,_id:1,'attempt._id':1}:
      query.sort==='amount-desc'?{sortAmount:-1,_id:-1,'attempt._id':-1}:{sortDate:-1,_id:-1,'attempt._id':-1};
    pipeline.push({$sort:sort},{$facet:{items:[...pages(query),...lookupOrder,
      {$lookup:{from:'razorpayRefunds',localField:'_id',foreignField:'_id',as:'refund'}},{$set:{refund:{$first:'$refund'}}},
      {$project:{_id:0,binding:bindingFields,attempt:attemptFields,order:orderFields,refund:refundFields,paymentState:1,sortDate:1}}],
      count:[{$count:'value'}]}});
    const [result]=await this.db.collection('razorpayOrders').aggregate(pipeline,{maxTimeMS:5000}).toArray();
    return {payments:result.items,total:result.count[0]?.value ?? 0,page:query.page,limit:query.limit};
  }
  async detail(orderId:string) {
    const binding=await this.db.collection('razorpayOrders').findOne({_id:orderId} as never,
      {projection:{_id:1,provider:1,providerOrderId:1,customerId:1,amountMinor:1,currency:1,createdAt:1,updatedAt:1}});
    if(!binding) throw new ApiError(404,'Payment order not found');
    const [attempts,refund,order]=await Promise.all([
      this.db.collection('razorpayPayments').find({shopOrderId:orderId},{projection:{_id:1,internalPaymentId:1,shopOrderId:1,providerOrderId:1,amountMinor:1,currency:1,providerStatus:1,status:1,failureCode:1,createdAt:1,updatedAt:1,verifiedAt:1},maxTimeMS:3000}).sort({createdAt:-1,_id:-1}).limit(100).toArray(),
      this.db.collection('razorpayRefunds').findOne({_id:orderId} as never,{projection:{_id:1,paymentId:1,amount:1,status:1,providerRefundId:1,createdAt:1,updatedAt:1,lastFailureAt:1,...retryFields}}),
      this.db.collection('orders').findOne({_id:orderId} as never,{projection:{_id:1,status:1,paymentStatus:1,customerId:1,'shippingAddress.fullName':1}}),
    ]);
    const paymentIds=attempts.map(a=>a._id);
    const conditions:Document[]=[{'event.providerPaymentId':{$in:paymentIds}}];
    if(binding.providerOrderId) conditions.push({'event.providerOrderId':binding.providerOrderId});
    const events=await this.db.collection('razorpayEvents').find({$or:conditions},{projection:{_id:1,status:1,createdAt:1,updatedAt:1,tries:1,
      'event.status':1,'event.providerPaymentId':1,'event.providerOrderId':1,'event.refundId':1,'event.occurredAtSeconds':1},maxTimeMS:3000}).sort({createdAt:-1,_id:-1}).limit(100).toArray();
    const customer=order && ObjectId.isValid(order.customerId) ? await this.db.collection('users').findOne({_id:new ObjectId(order.customerId)}, {projection:{email:1}}) : null;
    const externalRefunds=await this.db.collection('razorpayExternalRefunds').find({orderId},
      {projection:{_id:1,amount:1,status:1,createdAt:1,updatedAt:1,releasedAt:1,releaseReason:1},maxTimeMS:3000}).sort({createdAt:-1}).limit(100).toArray();
    return {binding,attempts,refund,externalRefunds,events,order:order ? {id:order._id,status:order.status,paymentStatus:order.paymentStatus,
      customerId:order.customerId,customerName:order.shippingAddress?.fullName,customerEmail:customer?.email ?? null} : null};
  }
  async refunds(query:ListQuery) {
    const match:Document={};
    if(query.q) {const pattern=safePattern(query.q);match.$or=[{_id:pattern},{paymentId:pattern},{providerRefundId:pattern}];}
    if(query.status)match.status=query.status;
    if(query.from || query.to)match.createdAt=dates(query);
    const sort:Document=query.sort==='date-asc'?{createdAt:1,_id:1}:query.sort==='amount-asc'?{amount:1,_id:1}:
      query.sort==='amount-desc'?{amount:-1,_id:-1}:{createdAt:-1,_id:-1};
    const pipeline:Document[]=[{$match:match},{$sort:sort},{$facet:{items:[...pages(query),{$set:{shopOrderId:'$_id'}},...lookupOrder,
      {$lookup:{from:'orderHistory',let:{orderId:'$_id'},pipeline:[{$match:{$expr:{$and:[{$eq:['$orderId','$$orderId']},{$in:['$action',['cancelled','returned']]}]}}},
        {$sort:{at:-1}},{$limit:1},{$project:{reason:1}}],as:'reasonEvent'}},
      {$project:{_id:0,orderId:'$_id',paymentId:1,amount:1,status:1,providerRefundId:1,createdAt:1,updatedAt:1,lastFailureAt:1,...retryFields,
        reason:{$first:'$reasonEvent.reason'},order:orderFields}}],count:[{$count:'value'}]}}];
    const [result]=await this.db.collection('razorpayRefunds').aggregate(pipeline,{maxTimeMS:5000}).toArray();
    return {refunds:result.items,total:result.count[0]?.value ?? 0,page:query.page,limit:query.limit};
  }
  async exceptions(page:number,limit:number) {
    // A capture whose refund has been processed needs nothing more from staff.
    const returned={$and:[{$eq:['$refund.status','processed']},{$eq:['$refund.paymentId','$_id']}]};
    // The page links to an order only when it is really there.
    const orderFound={$ne:[{$ifNull:['$order',null]},null]};
    const pipeline:Document[]=[{$lookup:{from:'orders',localField:'shopOrderId',foreignField:'_id',as:'order'}},{$set:{order:{$first:'$order'}}},
      {$lookup:{from:'razorpayOrders',localField:'shopOrderId',foreignField:'_id',as:'binding'}},{$set:{binding:{$first:'$binding'}}},
      {$lookup:{from:'razorpayRefunds',localField:'shopOrderId',foreignField:'_id',as:'refund'}},{$set:{refund:{$first:'$refund'}}},
      {$set:{issues:{$filter:{input:[
        {$cond:[{$eq:[{$ifNull:['$order',null]},null]},'missing_order',null]},
        {$cond:[{$eq:[{$ifNull:['$binding',null]},null]},'missing_binding',null]},
        {$cond:[{$and:[{$ne:[{$ifNull:['$order',null]},null]},{$or:[{$ne:['$amountMinor','$order.totalMinor']},{$ne:['$currency','$order.currency']}]}]},'amount_or_currency_mismatch',null]},
        {$cond:[{$and:[{$ne:[{$ifNull:['$binding',null]},null]},{$ne:['$providerOrderId','$binding.providerOrderId']}]},'provider_order_mismatch',null]},
        {$cond:[{$and:[{$eq:['$status','reconciliation']},{$not:[returned]}]},'reconciliation_required',null]},
        {$cond:[{$eq:['$status','processing']},'outcome_pending_investigation',null]},
        {$cond:[{$and:[{$eq:['$providerStatus','captured']},{$ne:[{$ifNull:['$order',null]},null]},{$in:['$order.status',['awaiting_payment','expired']]},{$not:[returned]}]},'capture_order_needs_investigation',null]},
        {$cond:[{$and:[{$eq:['$status','paid']},{$ne:[{$ifNull:['$order',null]},null]},{$ne:['$order.paymentStatus','paid']}]},'payment_order_status_mismatch',null]},
      ],as:'issue',cond:{$ne:['$$issue',null]}}}}},{$match:{'issues.0':{$exists:true}}},
      {$project:{_id:0,kind:{$literal:'payment'},paymentId:'$_id',orderId:'$shopOrderId',orderFound,amountMinor:1,providerOrderId:1,status:1,providerStatus:1,updatedAt:1,issues:1,orderStatus:'$order.status',orderPaymentStatus:'$order.paymentStatus',refundStatus:'$refund.status'}},
      {$unionWith:{coll:'razorpayRefunds',pipeline:[{$lookup:{from:'razorpayPayments',localField:'paymentId',foreignField:'_id',as:'attempt'}},
        {$lookup:{from:'razorpayExternalRefunds',localField:'_id',foreignField:'orderId',as:'external'}},
        {$set:{attempt:{$first:'$attempt'},externalMinor:{$sum:{$map:{input:{$filter:{input:'$external',as:'row',cond:{$ne:['$$row.status','failed']}}},as:'row',in:'$$row.amount'}}}}},{$set:{issues:{$filter:{input:[
          {$cond:[{$eq:[{$ifNull:['$attempt',null]},null]},'refund_missing_payment',null]},
          {$cond:[{$and:[{$ne:[{$ifNull:['$attempt',null]},null]},{$or:[{$ne:['$attempt.shopOrderId','$_id']},{$ne:['$attempt.amountMinor',{$add:['$amount','$externalMinor']}]}]}]},'refund_payment_mismatch',null]},
          {$cond:[{$in:['$status',['requested','pending','failed']]},'refund_needs_followup',null]},
        ],as:'issue',cond:{$ne:['$$issue',null]}}}}},{$match:{'issues.0':{$exists:true}}},
        {$lookup:{from:'orders',localField:'_id',foreignField:'_id',as:'order'}},{$set:{order:{$first:'$order'}}},
        {$project:{_id:0,kind:{$literal:'refund'},paymentId:1,orderId:'$_id',orderFound,amountMinor:'$amount',refundId:'$providerRefundId',orderStatus:'$order.status',orderPaymentStatus:'$order.paymentStatus',status:1,refundStatus:'$status',updatedAt:1,issues:1,lastError:'$lastError.message',stoppedAt:1,needsAttentionAt:1}}]}},
      {$unionWith:{coll:'razorpayExternalRefunds',pipeline:[{$match:{status:{$ne:'failed'},releasedAt:{$exists:false}}},
        {$lookup:{from:'orders',localField:'orderId',foreignField:'_id',as:'order'}},{$set:{order:{$first:'$order'}}},
        {$match:{'order.status':{$nin:['cancelled','returned','expired','delivered']}}},
        {$project:{_id:0,kind:{$literal:'external_refund'},refundId:'$_id',paymentId:1,orderId:1,orderFound,amountMinor:'$amount',status:1,refundStatus:'$status',updatedAt:1,
          issues:{$literal:['external_refund_needs_review']},orderStatus:'$order.status',orderPaymentStatus:'$order.paymentStatus'}}]}},
      {$unionWith:{coll:'razorpayEvents',pipeline:[{$match:{status:'retry',tries:{$gte:3}}},
        // Razorpay sends several notifications for one payment. Staff have one thing to look into.
        {$group:{_id:{payment:{$ifNull:['$event.providerPaymentId','']},order:{$ifNull:['$event.providerOrderId','']},refund:{$ifNull:['$event.refundId','']}},
          notices:{$sum:1},createdAt:{$min:'$createdAt'},updatedAt:{$max:'$updatedAt'},amountMinor:{$max:'$event.amountMinor'}}},
        {$lookup:{from:'razorpayOrders',localField:'_id.order',foreignField:'providerOrderId',as:'binding'}},
        {$lookup:{from:'razorpayPayments',localField:'_id.payment',foreignField:'_id',as:'attempt'}},
        {$set:{shopOrderId:{$ifNull:[{$first:'$binding._id'},{$first:'$attempt.shopOrderId'},'']}}},
        {$lookup:{from:'orders',localField:'shopOrderId',foreignField:'_id',as:'order'}},{$set:{order:{$first:'$order'}}},
        {$project:{_id:0,kind:{$literal:'event'},orderId:{$cond:[{$eq:['$shopOrderId','']},'$$REMOVE','$shopOrderId']},orderFound,notices:1,createdAt:1,amountMinor:1,
          paymentId:{$cond:[{$eq:['$_id.payment','']},'$$REMOVE','$_id.payment']},providerOrderId:{$cond:[{$eq:['$_id.order','']},'$$REMOVE','$_id.order']},
          refundId:{$cond:[{$eq:['$_id.refund','']},'$$REMOVE','$_id.refund']},status:{$literal:'retry'},updatedAt:1,orderStatus:'$order.status',orderPaymentStatus:'$order.paymentStatus',
          issues:{$literal:['webhook_event_not_applied']}}}]}},
      {$unionWith:{coll:'razorpayOrders',pipeline:[{$lookup:{from:'orders',localField:'_id',foreignField:'_id',as:'order'}},
        {$lookup:{from:'razorpayPayments',localField:'_id',foreignField:'shopOrderId',as:'attempts'}},
        {$match:{$or:[{'order.0':{$exists:false},'attempts.0':{$exists:false}},{paymentCheckOutcome:{$in:['error','mismatch','unresolved']}}]}},
        {$set:{order:{$first:'$order'}}},
        {$project:{_id:0,kind:{$literal:'binding'},orderId:'$_id',orderFound,orderStatus:'$order.status',orderPaymentStatus:'$order.paymentStatus',amountMinor:1,createdAt:1,providerOrderId:1,status:{$literal:'pending'},updatedAt:1,
          issues:{$cond:[{$in:['$paymentCheckOutcome',['error','mismatch','unresolved']]},[{$concat:['provider_check_', '$paymentCheckOutcome']}],['missing_order']]}}}]}},
      {$sort:{updatedAt:-1,orderId:-1,paymentId:-1}},
      {$facet:{items:[{$skip:(page-1)*limit},{$limit:limit}],count:[{$count:'value'}]}}];
    const [result]=await this.db.collection('razorpayPayments').aggregate(pipeline,{maxTimeMS:5000}).toArray();
    return {exceptions:result.items,total:result.count[0]?.value ?? 0,page,limit};
  }
}
